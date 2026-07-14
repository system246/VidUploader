require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const express = require('express');
const multer = require('multer');
const { startWatcher } = require('./watcher');
const { runPipeline } = require('./pipeline');
const { startPublishScheduler } = require('./publishScheduler');
const { listVideos, listLogs, getVideo, listAccounts, upsertAccount } = require('./db');
const { makeOAuthClient, saveAccountTokens } = require('./accounts');
const metaAuth = require('./metaAuth');
const { google } = require('googleapis');

// Fail loudly and immediately if required env vars are missing, instead of
// letting Google return a confusing "missing redirect_uri" error later.
const required = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`\nMissing required .env values: ${missing.join(', ')}`);
  console.error('Check that a file named exactly ".env" (not .env.example) exists in the project root and is filled in.');
  console.error('If you just edited .env, restart the server — env vars only load at startup.\n');
  process.exit(1);
}

// Meta/Instagram credentials are optional — only warn, don't block startup,
// since plenty of people will only ever use the YouTube side.
const metaRequired = ['META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI'];
const metaMissing = metaRequired.filter((key) => !process.env[key]);
if (metaMissing.length > 0) {
  console.warn(`Instagram not configured yet (missing ${metaMissing.join(', ')} in .env) — YouTube still works fine without it.`);
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

const upload = multer({ dest: path.join(__dirname, '..', 'data', 'tmp-uploads') });

// ---- Dashboard data ----

app.get('/api/videos', (req, res) => {
  res.json(listVideos());
});

app.get('/api/videos/:id/logs', (req, res) => {
  res.json(listLogs(req.params.id));
});

app.get('/api/accounts', (req, res) => {
  // Never send tokens/credentials to the frontend.
  const accounts = listAccounts().map(({ refresh_token, credentials, ...safe }) => ({
    ...safe,
    connected: Boolean(refresh_token || credentials),
  }));
  res.json(accounts);
});

// ---- Manual upload from the UI ----
// Accepts a video + thumbnail + topic + accountId, drops them into a fresh
// Incoming/ subfolder with a config.json, and lets the same pipeline the
// folder watcher uses pick it up — one code path for both entry points.

app.post(
  '/api/manual-upload',
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]),
  (req, res) => {
    try {
      const { topic, title, description, tags, hashtags, accountId, platform, postType } = req.body;
      const videoFile = req.files.video?.[0];
      const thumbFile = req.files.thumbnail?.[0];
      if (!videoFile || !thumbFile) {
        return res.status(400).json({ error: 'Both video and thumbnail files are required' });
      }
      if (!topic || !topic.trim()) {
        return res.status(400).json({ error: 'Topic is required — everything else is optional' });
      }

      const dropId = randomUUID();
      const dropFolder = path.join(__dirname, '..', 'Incoming', dropId);
      fs.mkdirSync(dropFolder, { recursive: true });

      const videoDest = path.join(dropFolder, 'video' + path.extname(videoFile.originalname));
      const thumbDest = path.join(dropFolder, 'thumbnail' + path.extname(thumbFile.originalname));
      fs.renameSync(videoFile.path, videoDest);
      fs.renameSync(thumbFile.path, thumbDest);

      const toList = (str) => (str || '').split(',').map((s) => s.trim()).filter(Boolean);
      const config = {
        topic,
        title: title || undefined,
        description: description || undefined,
        tags: toList(tags),
        hashtags: toList(hashtags),
        account: accountId,
        platform: platform === 'instagram' ? 'instagram' : 'youtube',
        postType: postType === 'feed' ? 'feed' : 'reel',
      };
      fs.writeFileSync(path.join(dropFolder, 'config.json'), JSON.stringify(config, null, 2));

      // The folder watcher will pick this up automatically. We don't need to
      // call runPipeline directly — dropping it in Incoming/ is enough, and
      // it keeps manual + automatic uploads on the exact same code path.
      res.json({ ok: true, message: 'Upload queued — the pipeline will pick it up shortly.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// ---- Google OAuth: connect a YouTube account ----

app.get('/auth/google/start', (req, res) => {
  const { accountId, label, color } = req.query;
  const oauth2Client = makeOAuthClient();
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent', // forces a refresh_token every time, needed for re-connects
    scope: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'],
    state: JSON.stringify({ accountId, label, color }),
  });
  res.redirect(url);
});

app.get('/auth/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const { accountId, label, color } = JSON.parse(state);
    const oauth2Client = makeOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
    const channelRes = await youtube.channels.list({ part: ['id'], mine: true });
    const channelId = channelRes.data.items?.[0]?.id;

    saveAccountTokens(accountId, label, color, tokens, channelId);
    res.send('<script>window.close ? window.close() : window.location.href="/"</script>Account connected — you can close this tab.');
  } catch (err) {
    res.status(500).send(`OAuth failed: ${err.message}`);
  }
});

// ---- Meta OAuth: connect an Instagram account (via its linked Facebook Page) ----

app.get('/auth/meta/start', (req, res) => {
  const { accountId, label, color } = req.query;
  const url = metaAuth.buildAuthUrl(JSON.stringify({ accountId, label, color }));
  res.redirect(url);
});

app.get('/auth/meta/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const { accountId, label, color } = JSON.parse(state);

    const shortToken = await metaAuth.exchangeCodeForShortToken(code);
    const { accessToken } = await metaAuth.exchangeForLongLivedToken(shortToken);
    const linkedAccounts = await metaAuth.findLinkedInstagramAccounts(accessToken);

    if (linkedAccounts.length === 0) {
      return res.status(400).send(
        'No Instagram Business/Creator account found linked to any of your Facebook Pages. ' +
        'Double-check the Instagram account is connected to a Page in Instagram\'s settings, then try again.'
      );
    }

    // If more than one Page/IG account is linked, use the first one for now —
    // most solo creators only have one. (Multiple Instagram accounts under
    // one Facebook login would need a picker here in a future version.)
    const chosen = linkedAccounts[0];

    upsertAccount({
      id: accountId,
      label,
      color,
      platform: 'instagram',
      credentials: JSON.stringify({
        igUserId: chosen.igUserId,
        pageAccessToken: chosen.pageAccessToken,
        pageId: chosen.pageId,
        pageName: chosen.pageName,
      }),
    });

    res.send('<script>window.close ? window.close() : window.location.href="/"</script>Instagram account connected — you can close this tab.');
  } catch (err) {
    res.status(500).send(`Instagram OAuth failed: ${err.message}`);
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Dashboard running at http://localhost:${PORT}`);
  startWatcher();
  startPublishScheduler();
});
