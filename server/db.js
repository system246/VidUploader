const path = require('path');
const Database = require('better-sqlite3');

const db = new Database(path.join(__dirname, '..', 'data', 'app.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  folder_path TEXT,
  video_file TEXT,
  thumbnail_file TEXT,
  account_id TEXT,
  platform TEXT DEFAULT 'youtube',
  post_type TEXT,
  topic_input TEXT,
  topic_final TEXT,
  title TEXT,
  description TEXT,
  tags TEXT,
  hashtags TEXT,
  status TEXT DEFAULT 'detected',
  scheduled_time TEXT,
  youtube_video_id TEXT,
  container_id TEXT,
  error_message TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id TEXT,
  step TEXT,
  message TEXT,
  level TEXT DEFAULT 'info',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  label TEXT,
  color TEXT,
  platform TEXT DEFAULT 'youtube',
  youtube_channel_id TEXT,
  refresh_token TEXT,
  credentials TEXT
);
`);

// Safe migration for people who already had this DB before Instagram support
// was added — SQLite has no "ADD COLUMN IF NOT EXISTS", so we just try each
// one and ignore the "duplicate column" error if it's already there.
const migrations = [
  `ALTER TABLE videos ADD COLUMN platform TEXT DEFAULT 'youtube'`,
  `ALTER TABLE videos ADD COLUMN post_type TEXT`,
  `ALTER TABLE videos ADD COLUMN container_id TEXT`,
  `ALTER TABLE accounts ADD COLUMN platform TEXT DEFAULT 'youtube'`,
  `ALTER TABLE accounts ADD COLUMN credentials TEXT`,
];
for (const sql of migrations) {
  try { db.exec(sql); } catch (e) { /* column already exists — fine */ }
}

// Status values a video moves through, in order.
// detected -> validating -> reading_metadata -> seo_check -> scheduling ->
// uploading -> completed | awaiting_publish_time (Instagram only, see below) | failed
//
// "awaiting_publish_time" is Instagram-specific: unlike YouTube, Instagram's
// API has no built-in future-publish — our own background job
// (publishScheduler.js) has to actually call media_publish once the
// scheduled time arrives, which only happens while this app is running.

function upsertVideo(video) {
  const cols = Object.keys(video);
  const placeholders = cols.map((c) => `@${c}`).join(', ');
  const updates = cols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = @${c}`)
    .join(', ');
  db.prepare(
    `INSERT INTO videos (${cols.join(', ')}) VALUES (${placeholders})
     ON CONFLICT(id) DO UPDATE SET ${updates}, updated_at = datetime('now')`
  ).run(video);
}

function setStatus(id, status, extra = {}) {
  const fields = { id, status, ...extra };
  const cols = Object.keys(fields).filter((c) => c !== 'id');
  const setClause = cols.map((c) => `${c} = @${c}`).join(', ');
  db.prepare(
    `UPDATE videos SET ${setClause}, updated_at = datetime('now') WHERE id = @id`
  ).run(fields);
  addLog(id, status, `Status changed to ${status}`);
}

function addLog(videoId, step, message, level = 'info') {
  db.prepare(
    `INSERT INTO logs (video_id, step, message, level) VALUES (?, ?, ?, ?)`
  ).run(videoId, step, message, level);
}

function getVideo(id) {
  return db.prepare(`SELECT * FROM videos WHERE id = ?`).get(id);
}

function listVideos() {
  return db.prepare(`SELECT * FROM videos ORDER BY created_at DESC`).all();
}

function listLogs(videoId, limit = 100) {
  return db
    .prepare(
      `SELECT * FROM logs WHERE video_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .all(videoId, limit);
}

function listAccounts() {
  return db.prepare(`SELECT * FROM accounts`).all();
}

function listAccountsByPlatform(platform) {
  return db.prepare(`SELECT * FROM accounts WHERE platform = ?`).all(platform);
}

function listDuePublishes() {
  return db
    .prepare(`SELECT * FROM videos WHERE status = 'awaiting_publish_time' AND scheduled_time <= datetime('now')`)
    .all();
}

function upsertAccount(account) {
  const cols = Object.keys(account);
  const placeholders = cols.map((c) => `@${c}`).join(', ');
  const updates = cols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = @${c}`)
    .join(', ');
  db.prepare(
    `INSERT INTO accounts (${cols.join(', ')}) VALUES (${placeholders})
     ON CONFLICT(id) DO UPDATE SET ${updates}`
  ).run(account);
}

module.exports = {
  db,
  upsertVideo,
  setStatus,
  addLog,
  getVideo,
  listVideos,
  listLogs,
  listAccounts,
  listAccountsByPlatform,
  listDuePublishes,
  upsertAccount,
};
