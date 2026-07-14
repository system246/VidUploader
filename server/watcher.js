const path = require('path');
const fs = require('fs');
const chokidar = require('chokidar');
const { randomUUID } = require('crypto');
const { runPipeline } = require('./pipeline');
const { addLog } = require('./db');

const INCOMING = path.join(__dirname, '..', 'Incoming');
const SETTLE_MS = 3000; // wait for file writes to finish before treating a drop as "done"

// A video "drop" is a subfolder inside Incoming/ containing a video file,
// a thumbnail, and optionally a config.json. Watching subfolders (not loose
// files at the root) avoids racing on partially-copied files.
function startWatcher() {
  fs.mkdirSync(INCOMING, { recursive: true });

  const seen = new Set();
  const watcher = chokidar.watch(INCOMING, { depth: 1, ignoreInitial: false });

  watcher.on('addDir', (dirPath) => {
    if (dirPath === INCOMING) return;
    if (seen.has(dirPath)) return;
    seen.add(dirPath);

    // Debounce: give the user's file copy time to finish before validating.
    setTimeout(() => {
      if (!fs.existsSync(dirPath)) return; // could've been moved already
      const videoId = randomUUID();
      addLog(videoId, 'detected', `New folder detected: ${path.basename(dirPath)}`);
      runPipeline(videoId, dirPath);
    }, SETTLE_MS);
  });

  console.log(`Watching ${INCOMING} for new video drops...`);
  return watcher;
}

module.exports = { startWatcher };
