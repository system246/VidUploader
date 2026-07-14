const fs = require('fs');
const { listAccounts } = require('../db');

const GRAPH_VERSION = 'v21.0';
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

function getCredentials(accountId) {
  const account = listAccounts().find((a) => a.id === accountId);
  if (!account) throw new Error(`Unknown account: ${accountId}`);
  if (!account.credentials) throw new Error(`Account "${accountId}" has not completed Instagram authorization yet.`);
  return JSON.parse(account.credentials);
}

// Instagram's video upload accepts a local file via a "resumable upload
// session" to a different host (rupload.facebook.com) than the rest of the
// Graph API. Unlike YouTube, there's no public video_url needed — the file
// goes straight from your PC, same "runs locally, no hosting" spirit as
// everything else here.
async function uploadVideoFile(containerId, pageAccessToken, videoPath) {
  const fileSize = fs.statSync(videoPath).size;
  const fileBuffer = fs.readFileSync(videoPath);

  const res = await fetch(`https://rupload.facebook.com/ig-api-upload/${GRAPH_VERSION}/${containerId}`, {
    method: 'POST',
    headers: {
      Authorization: `OAuth ${pageAccessToken}`,
      offset: '0',
      file_size: String(fileSize),
      'Content-Type': 'application/octet-stream',
    },
    body: fileBuffer,
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || 'Instagram video upload failed');
  return data;
}

async function createContainer({ igUserId, pageAccessToken, mediaType, caption }) {
  const params = new URLSearchParams({
    media_type: mediaType, // 'REELS' or 'VIDEO' (VIDEO = regular feed video post)
    caption,
    access_token: pageAccessToken,
    upload_type: 'resumable',
  });
  if (mediaType === 'REELS') params.set('share_to_feed', 'true');

  const res = await fetch(`${GRAPH_BASE}/${igUserId}/media?${params.toString()}`, { method: 'POST' });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || 'Failed to create Instagram media container');
  return data.id;
}

async function pollUntilFinished(containerId, pageAccessToken, { intervalMs = 5000, maxAttempts = 24 } = {}) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${GRAPH_BASE}/${containerId}?fields=status_code&access_token=${pageAccessToken}`);
    const data = await res.json();
    if (data.status_code === 'FINISHED') return;
    if (data.status_code === 'ERROR' || data.status_code === 'EXPIRED') {
      throw new Error(`Instagram container failed to process (${data.status_code})`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for Instagram to finish processing the video');
}

async function publishContainer(containerId, igUserId, pageAccessToken) {
  const params = new URLSearchParams({ creation_id: containerId, access_token: pageAccessToken });
  const res = await fetch(`${GRAPH_BASE}/${igUserId}/media_publish?${params.toString()}`, { method: 'POST' });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || 'Instagram publish failed');
  return { mediaId: data.id, url: `https://www.instagram.com/p/${data.id}/` };
}

// Main entry point, matching the same shape as the YouTube adapter so the
// pipeline can call either one without caring which platform it is.
// Returns either { videoId, url } on immediate publish, or
// { deferred: true, containerId } if scheduledTime is in the future —
// the pipeline stores containerId and publishScheduler.js finishes the job
// later, since Instagram has no native "publish at future time" of its own.
async function upload({ videoPath, title, description, tags, hashtags, accountId, scheduledTime, postType }) {
  const { igUserId, pageAccessToken } = getCredentials(accountId);
  const mediaType = postType === 'feed' ? 'VIDEO' : 'REELS';

  // Instagram has no separate "tags" field like YouTube — hashtags live
  // inside the caption text itself, which is also how they aid discovery.
  const caption = [title, description, (hashtags || []).join(' ')].filter(Boolean).join('\n\n').slice(0, 2200);

  const containerId = await createContainer({ igUserId, pageAccessToken, mediaType, caption });
  await uploadVideoFile(containerId, pageAccessToken, videoPath);
  await pollUntilFinished(containerId, pageAccessToken);

  const isFuture = scheduledTime && new Date(scheduledTime) > new Date();
  if (isFuture) {
    return { deferred: true, containerId };
  }

  const result = await publishContainer(containerId, igUserId, pageAccessToken);
  return { videoId: result.mediaId, url: result.url };
}

module.exports = { upload, publishContainer, getCredentials };
