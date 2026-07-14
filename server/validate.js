const fs = require('fs');
const path = require('path');

const ALLOWED_VIDEO_EXT = ['.mp4', '.mov', '.mkv', '.avi', '.webm'];
const ALLOWED_THUMB_EXT = ['.jpg', '.jpeg', '.png'];
const MAX_VIDEO_BYTES = 128 * 1024 * 1024 * 1024; // 128GB (YouTube's own cap)
const MAX_THUMB_BYTES = 2 * 1024 * 1024; // YouTube thumbnail limit is 2MB

// Checks that a video+thumbnail pair dropped in a folder is well formed
// before anything downstream touches it. Returns { ok, errors[] }.
function validateFiles(folderPath, files) {
  const errors = [];

  const videoFile = files.find((f) =>
    ALLOWED_VIDEO_EXT.includes(path.extname(f).toLowerCase())
  );
  const thumbFile = files.find((f) =>
    ALLOWED_THUMB_EXT.includes(path.extname(f).toLowerCase())
  );

  if (!videoFile) errors.push('No video file found (expected .mp4/.mov/.mkv/.avi/.webm)');
  if (!thumbFile) errors.push('No thumbnail file found (expected .jpg/.jpeg/.png)');

  if (videoFile) {
    const stat = fs.statSync(path.join(folderPath, videoFile));
    if (stat.size === 0) errors.push('Video file is empty');
    if (stat.size > MAX_VIDEO_BYTES) errors.push('Video file exceeds max allowed size');
  }

  if (thumbFile) {
    const stat = fs.statSync(path.join(folderPath, thumbFile));
    if (stat.size === 0) errors.push('Thumbnail file is empty');
    if (stat.size > MAX_THUMB_BYTES) errors.push('Thumbnail exceeds 2MB (YouTube limit)');
  }

  return { ok: errors.length === 0, errors, videoFile, thumbFile };
}

module.exports = { validateFiles };
