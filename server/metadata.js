const ffmpeg = require('fluent-ffmpeg');

// Reads duration, resolution, fps, codec from a video file.
// Requires ffmpeg/ffprobe installed on the system (not bundled).
function readMetadata(videoPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, data) => {
      if (err) return reject(err);
      const stream = data.streams.find((s) => s.codec_type === 'video');
      if (!stream) return reject(new Error('No video stream found'));
      resolve({
        duration: Math.round(data.format.duration),
        width: stream.width,
        height: stream.height,
        orientation: stream.height > stream.width ? 'vertical' : 'horizontal',
        fps: eval(stream.r_frame_rate) || null, // eslint-disable-line no-eval
        codec: stream.codec_name,
        hasAudio: data.streams.some((s) => s.codec_type === 'audio'),
      });
    });
  });
}

module.exports = { readMetadata };
