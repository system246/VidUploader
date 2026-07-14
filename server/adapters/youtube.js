const fs = require('fs');
const { google } = require('googleapis');
const { getAuthClientFor } = require('../accounts');

// Uploads a video to YouTube for the given account. This is the "platform
// adapter" — Instagram gets its own file in this same folder later with the
// same shape (upload(videoPath, thumbPath, meta, accountId, scheduledTime)),
// so the core pipeline never needs to change when a new platform is added.
async function upload({ videoPath, thumbnailPath, title, description, tags, accountId, scheduledTime }) {
  const auth = getAuthClientFor(accountId);
  const youtube = google.youtube({ version: 'v3', auth });

  const isFuture = scheduledTime && new Date(scheduledTime) > new Date();

  const insertResponse = await youtube.videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: {
        title,
        description,
        tags,
      },
      status: {
        // If scheduled for the future, upload as private + set publishAt.
        // YouTube auto-publishes at that time. Otherwise publish immediately.
        privacyStatus: isFuture ? 'private' : 'public',
        publishAt: isFuture ? new Date(scheduledTime).toISOString() : undefined,
        selfDeclaredMadeForKids: false,
      },
    },
    media: {
      body: fs.createReadStream(videoPath),
    },
  });

  const videoId = insertResponse.data.id;

  if (thumbnailPath) {
    await youtube.thumbnails.set({
      videoId,
      media: { body: fs.createReadStream(thumbnailPath) },
    });
  }

  return { videoId, url: `https://youtube.com/watch?v=${videoId}` };
}

module.exports = { upload };
