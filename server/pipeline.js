const path = require('path');
const fs = require('fs');
const { validateFiles } = require('./validate');
const { readMetadata } = require('./metadata');
const { pickUploadTime } = require('./scheduler');
const youtubeAdapter = require('./adapters/youtube');
const instagramAdapter = require('./adapters/instagram');
const { upsertVideo, setStatus, addLog, getVideo } = require('./db');

const FOLDERS = {
  processing: path.join(__dirname, '..', 'Processing'),
  completed: path.join(__dirname, '..', 'Completed'),
  failed: path.join(__dirname, '..', 'Failed'),
};

// Runs the full pipeline for one dropped folder. Each step is isolated:
// a failure in one step is logged and, where we agreed on a fallback,
// falls back instead of aborting the whole run. Only truly fatal errors
// (bad files, upload failure) move the video to Failed/.
async function runPipeline(videoId, folderPath) {
  try {
    const files = fs.readdirSync(folderPath);

    // 1. Validate
    setStatus(videoId, 'validating');
    const { ok, errors, videoFile, thumbFile } = validateFiles(folderPath, files);
    if (!ok) {
      setStatus(videoId, 'failed', { error_message: errors.join('; ') });
      moveFolder(folderPath, FOLDERS.failed, videoId);
      return;
    }
    const videoPath = path.join(folderPath, videoFile);
    const thumbPath = path.join(folderPath, thumbFile);

    // Read config.json for topic + account (falls back to sensible defaults)
    let config = {};
    const configPath = path.join(folderPath, 'config.json');
    if (fs.existsSync(configPath)) {
      try {
        config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      } catch {
        addLog(videoId, 'validating', 'config.json present but invalid JSON — using defaults', 'warn');
      }
    }
    // Topic is the only required field. Everything else is optional —
    // if you don't provide it, it's simply left blank/empty. No AI calls,
    // no API cost, ever. This is the "fully free" mode.
    const topic = config.topic;
    const accountId = config.account || 'default';
    const platform = config.platform === 'instagram' ? 'instagram' : 'youtube'; // defaults to youtube for backward compatibility
    const postType = config.postType === 'feed' ? 'feed' : 'reel'; // instagram only — reel or feed post
    if (!topic || !topic.trim()) {
      setStatus(videoId, 'failed', { error_message: 'config.json is missing a topic — topic is required, everything else is optional.' });
      moveFolder(folderPath, FOLDERS.failed, videoId);
      return;
    }

    const title = (config.title && config.title.trim()) || topic; // falls back to topic if no title given
    const description = config.description || '';
    const tags = Array.isArray(config.tags) ? config.tags : [];
    const hashtags = Array.isArray(config.hashtags) ? config.hashtags : [];
    const fullDescription = hashtags.length ? `${description}\n\n${hashtags.join(' ')}`.trim() : description;

    upsertVideo({
      id: videoId,
      folder_path: folderPath,
      video_file: videoFile,
      thumbnail_file: thumbFile,
      account_id: accountId,
      platform,
      post_type: platform === 'instagram' ? postType : null,
      topic_input: topic,
      topic_final: topic,
      title,
      description: fullDescription,
      tags: JSON.stringify(tags),
      hashtags: JSON.stringify(hashtags),
    });
    addLog(videoId, 'metadata', `Using topic as title: "${title}"${tags.length ? `, ${tags.length} tags` : ', no tags'}${hashtags.length ? `, ${hashtags.length} hashtags` : ', no hashtags'}`);

    // 2. Read metadata
    setStatus(videoId, 'reading_metadata');
    const meta = await readMetadata(videoPath);
    addLog(videoId, 'reading_metadata', `Duration ${meta.duration}s, ${meta.width}x${meta.height}, ${meta.orientation}`);

    // 3. Basic SEO check on what YOU provided — no AI, just sanity limits
    setStatus(videoId, 'seo_check');
    const seoErrors = [];
    if (title.length > 100) seoErrors.push('Title too long (100 char max)');
    if (tags.length === 0) addLog(videoId, 'seo_check', 'No tags provided — uploading anyway. Add tags to config.json to help SEO.', 'warn');
    if (seoErrors.length > 0) {
      setStatus(videoId, 'failed', { error_message: seoErrors.join('; ') });
      moveFolder(folderPath, FOLDERS.failed, videoId);
      return;
    }

    // 6. Pick upload time
    setStatus(videoId, 'scheduling');
    const scheduledTime = pickUploadTime();
    upsertVideo({ id: videoId, scheduled_time: scheduledTime });
    addLog(videoId, 'scheduling', `Scheduled for ${scheduledTime}`);

    // 7. Upload — pick the adapter for whichever platform this video targets.
    // Same shape for both, so the pipeline itself doesn't need to branch
    // beyond this one line — this is exactly what the adapter pattern was
    // built for back when we only had YouTube.
    setStatus(videoId, 'uploading');
    const adapter = platform === 'instagram' ? instagramAdapter : youtubeAdapter;
    const result = await adapter.upload({
      videoPath,
      thumbnailPath: thumbPath,
      title,
      description: fullDescription,
      tags,
      hashtags,
      accountId,
      scheduledTime,
      postType,
    });

    if (result.deferred) {
      // Instagram-only path: the container is ready, but the scheduled time
      // hasn't arrived yet, and Instagram has no native future-publish.
      // publishScheduler.js checks every minute and finishes this later.
      setStatus(videoId, 'awaiting_publish_time', { container_id: result.containerId });
      addLog(videoId, 'awaiting_publish_time', `Ready to publish — will go live automatically at ${scheduledTime} (requires this app to be running at that time)`);
      moveFolder(folderPath, FOLDERS.completed, videoId);
      return;
    }

    setStatus(videoId, 'completed', { youtube_video_id: result.videoId });
    addLog(videoId, 'completed', `Uploaded: ${result.url}`);
    moveFolder(folderPath, FOLDERS.completed, videoId);
  } catch (err) {
    const detailedMessage = err.response?.data?.error?.message || err.errors?.[0]?.message || err.message;
    console.error(`Pipeline failed for ${videoId}:`, JSON.stringify(err.response?.data || { message: err.message }, null, 2));
    setStatus(videoId, 'failed', { error_message: detailedMessage });
    addLog(videoId, 'failed', detailedMessage, 'error');
    moveFolder(folderPath, FOLDERS.failed, videoId);
  }
}

function moveFolder(folderPath, destRoot, videoId) {
  try {
    const dest = path.join(destRoot, videoId);
    fs.renameSync(folderPath, dest);
  } catch (err) {
    addLog(videoId, 'system', `Could not move folder after processing: ${err.message}`, 'warn');
  }
}

module.exports = { runPipeline };
