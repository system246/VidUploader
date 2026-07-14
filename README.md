# Auto uploader

Drop a video + thumbnail in a folder → it schedules and uploads to YouTube
automatically, using the title/description/tags you provide. Runs on your
own PC as a background process; a local dashboard shows what's happening.

**Fully free to run.** No paid API calls anywhere — only the topic is
required, everything else (title, description, tags, hashtags) is optional
and typed in by you. If you leave them blank, the title just falls back to
the topic and the rest stays empty.

## What you need before you start

1. **Node.js** v18+ installed (nodejs.org)
2. **ffmpeg** installed and on your PATH (needed to read video duration/resolution)
   - Windows: `winget install ffmpeg` or download from ffmpeg.org
   - Mac: `brew install ffmpeg`
3. A **Google Cloud project** with the YouTube Data API v3 enabled, and an OAuth
   2.0 Client ID (Web app type) — this lets the tool upload on your behalf, and
   is free to set up
   - Go to console.cloud.google.com → APIs & Services → enable "YouTube Data API v3"
   - Create OAuth credentials → set the redirect URI to `http://localhost:4000/auth/google/callback`
   - Note: your app will need to pass Google's verification to upload publicly
     once you're outside of testing mode with more than a few test users —
     for personal/solo use, "Testing" mode with yourself as a test user is enough.

## Setup

```
npm install
cp .env.example .env
```

Fill in `.env` with your Google OAuth client ID/secret (that's the only thing needed now).

## Setting up Instagram (optional)

Instagram publishing needs a separate app on Meta's side, plus a couple of
prerequisites on your Instagram account:

1. Your Instagram account must already be a **Business or Creator account**,
   linked to a **Facebook Page** (Instagram → Settings → Account type, and
   Settings → Linked accounts)
2. Go to **developers.facebook.com** → create an app → choose "Business" type
3. Add the **Facebook Login for Business** product to the app
4. Under that product's settings, add this exact redirect URI:
   ```
   http://localhost:4000/auth/meta/callback
   ```
5. Find your **App ID** and **App Secret** on the app's main dashboard, and
   put them in `.env`:
   ```
   META_APP_ID=...
   META_APP_SECRET=...
   ```
6. While your app is in development mode, add yourself as a **test user/admin**
   under Roles — similar to how Google required a test user while unverified
7. In the dashboard, click **Manage accounts → Instagram → Connect** — this
   walks you through Facebook login and links whichever Page + Instagram
   account you choose

**Two real limitations, not bugs:**
- Custom thumbnails don't carry over to Instagram — cover images need to be
  hosted at a public URL, which this local-only setup intentionally doesn't
  do, so Instagram will auto-pick a cover frame from the video instead
- Scheduled Instagram posts only publish if **this app is actually running**
  at the scheduled time — unlike YouTube, Instagram has no server-side
  "publish later" of its own, so a small background job here checks every
  minute and fires the real publish call when it's due. If your PC is off or
  the app is closed at that moment, it'll publish as soon as you start it
  back up, but not before.
- Reels published via the API are capped at 90 seconds regardless of what
  Instagram's own app allows natively — that's a current API limitation on
  Meta's side, not something this tool can work around
- For production use beyond a handful of accounts, Meta requires **App
  Review** for the `instagram_content_publish` permission — expect this to
  take a couple of weeks; not needed just to use it yourself as a test user

## Running it

```
npm start
```

This automatically compiles the SCSS to CSS first, then starts the background
server and dashboard at **http://localhost:4000**. Leave this running in a
terminal window — closing it stops the automation.
(Optional next step once you're happy with it: set it to launch automatically
when your PC starts, using Task Scheduler on Windows or a LaunchAgent on Mac.)

## Editing the look

Styles live in `public/scss/main.scss` — colors, fonts, and spacing are all
defined as variables near the top of the file. After editing it, either:
- Run `npm start` again (it rebuilds automatically), or
- Run `npm run watch:css` in a separate terminal to rebuild live as you save

Design tokens used: paper background `#F6F4EF`, ink text `#1C1E24`, signal
blue accent `#2F4EE0`, with amber/green/red for in-progress/done/failed
states. Headings use Space Grotesk, body text uses Inter, and
timestamps/logs use IBM Plex Mono — loaded from Google Fonts in `index.html`.

## First-time setup in the dashboard

1. Open http://localhost:4000
2. Click **Manage accounts** → **Connect with Google** for each YouTube channel
   you want to upload to. This opens Google's consent screen once per account.
3. That's it — accounts are saved locally in `data/app.db`.

## Using it

**Automatic (folder drop):**
Create a subfolder inside `Incoming/`, e.g. `Incoming/my-video-1/`, and put three
files in it:
```
Incoming/my-video-1/
  video.mp4
  thumbnail.jpg
  config.json
```
`config.json` looks like — only `topic` is required, everything else is optional:
```json
{
  "topic": "Build React Admin Dashboard",
  "title": "Build a React Admin Dashboard in 20 Minutes",
  "description": "A full walkthrough of building an admin panel with React and Tailwind.",
  "tags": ["react", "dashboard", "tutorial"],
  "hashtags": ["#react", "#webdev"],
  "account": "<account-id-from-dashboard>",
  "platform": "youtube",
  "postType": "reel"
}
```
`platform` is `"youtube"` (default) or `"instagram"`. `postType` only matters
for Instagram — `"reel"` (default) or `"feed"` for a regular feed video post.
If you skip `title`, the video is titled using `topic` instead. If you skip
`description`, `tags`, or `hashtags`, they're just left empty — nothing breaks.
Within a few seconds the watcher picks it up and the pipeline runs automatically —
no approval step, per your spec. Watch progress on the dashboard.

**Manual (from the dashboard):**
Click **Upload video**, pick the files, type a topic, choose the account from
the dropdown, submit. It runs through the exact same pipeline.

## What happens if something breaks mid-pipeline

- Missing topic in `config.json` → marked "failed" immediately, nothing uploads
  (topic is the only required field — everything else can be blank)
- Files are invalid (missing, wrong format, empty) → video is marked "failed"
  before anything is uploaded, and moved to `Failed/` for you to check
- A successful upload moves the folder to `Completed/`; anything that fails
  at any stage moves to `Failed/` with the error visible in the dashboard's
  detail panel (click any row)

## What's not built yet (by design — see the plan we discussed)

- Instagram support — the code is structured so this becomes a second file
  in `server/adapters/`, without touching the core pipeline
- A learned "best time to post" model — v1 uses a static 7:30pm ET default;
  worth upgrading once you have real upload history
- AI-generated titles/descriptions/tags — intentionally left out to keep this
  fully free; you type these in yourself (only topic is required)

## Project structure

```
server/
  index.js         Express server, API routes, Google + Meta OAuth flows
  watcher.js        Watches Incoming/ for new folders
  publishScheduler.js Checks every minute for Instagram posts whose
                       scheduled time has arrived and publishes them
  pipeline.js        Orchestrates every step: validate, read metadata,
                       apply your title/description/tags/hashtags, schedule,
                       pick the right platform adapter, upload
  validate.js        File checks before anything else runs
  metadata.js        Reads video duration/resolution via ffprobe
  scheduler.js        Picks upload time (static rule for now)
  accounts.js        Loads/refreshes YouTube OAuth credentials
  metaAuth.js        Facebook Login for Business flow for Instagram
  adapters/
    youtube.js       YouTube upload logic
    instagram.js     Instagram container creation, local video upload,
                        immediate or deferred publish
  db.js              SQLite: videos, logs, accounts (now platform-aware)
public/
  index.html/app.js/scss/style.css   The dashboard — platform toggle,
                                       post-type picker, and per-platform
                                       account filtering added
```
