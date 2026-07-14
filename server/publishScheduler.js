const cron = require('node-cron');
const { listDuePublishes, setStatus, addLog } = require('./db');
const instagramAdapter = require('./adapters/instagram');

// Instagram has no built-in "publish at future time" the way YouTube does —
// so for any Instagram video whose scheduled time has arrived, this checks
// once a minute and fires the actual publish call. This only works while
// the app is running at the scheduled moment (see README for why).
function startPublishScheduler() {
  cron.schedule('* * * * *', async () => {
    const due = listDuePublishes();
    for (const video of due) {
      try {
        const { igUserId, pageAccessToken } = instagramAdapter.getCredentials(video.account_id);
        const result = await instagramAdapter.publishContainer(video.container_id, igUserId, pageAccessToken);
        setStatus(video.id, 'completed', { youtube_video_id: result.mediaId });
        addLog(video.id, 'completed', `Published to Instagram: ${result.url}`);
      } catch (err) {
        setStatus(video.id, 'failed', { error_message: err.message });
        addLog(video.id, 'failed', `Scheduled Instagram publish failed: ${err.message}`, 'error');
      }
    }
  });
  console.log('Instagram publish scheduler running (checks every minute for due posts)...');
}

module.exports = { startPublishScheduler };
