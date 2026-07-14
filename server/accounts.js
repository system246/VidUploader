const { google } = require('googleapis');
const { listAccounts, upsertAccount } = require('./db');

function makeOAuthClient() {
  return new google.auth.OAuth2({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_REDIRECT_URI,
  });
}

// Returns an authenticated OAuth2 client for a given account id, using its
// stored refresh token. Call this right before any YouTube API request —
// googleapis handles refreshing the short-lived access token automatically.
function getAuthClientFor(accountId) {
  const accounts = listAccounts();
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`Unknown account: ${accountId}`);
  if (!account.refresh_token) {
    throw new Error(`Account "${accountId}" has not completed OAuth yet — connect it from the dashboard first.`);
  }
  const client = makeOAuthClient();
  client.setCredentials({ refresh_token: account.refresh_token });
  return client;
}

function saveAccountTokens(accountId, label, color, tokens, channelId) {
  upsertAccount({
    id: accountId,
    label,
    color,
    platform: 'youtube',
    youtube_channel_id: channelId || null,
    refresh_token: tokens.refresh_token,
  });
}

module.exports = { makeOAuthClient, getAuthClientFor, saveAccountTokens, listAccounts };
