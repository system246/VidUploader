// Handles the Facebook Login for Business flow needed for Instagram
// publishing. This is a different OAuth dance from Google's — Meta issues
// a short-lived token first, which we then exchange for a long-lived one
// (~60 days), and we have to separately look up which Instagram professional
// account is linked to which Facebook Page, since Instagram publishing
// always happens "through" a connected Page.

const GRAPH_VERSION = 'v21.0';
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

function buildAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID,
    redirect_uri: process.env.META_REDIRECT_URI,
    state,
    scope: [
      'instagram_basic',
      'instagram_content_publish',
      'pages_show_list',
      'pages_read_engagement',
    ].join(','),
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

async function exchangeCodeForShortToken(code) {
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID,
    client_secret: process.env.META_APP_SECRET,
    redirect_uri: process.env.META_REDIRECT_URI,
    code,
  });
  const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.access_token;
}

// Long-lived tokens last ~60 days. Call this again before expiry to refresh
// (Meta allows re-exchanging a still-valid long-lived token for a fresh one).
async function exchangeForLongLivedToken(shortToken) {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: process.env.META_APP_ID,
    client_secret: process.env.META_APP_SECRET,
    fb_exchange_token: shortToken,
  });
  const res = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return { accessToken: data.access_token, expiresInSeconds: data.expires_in };
}

// Finds Facebook Pages the user manages, and for each one, the Instagram
// professional account linked to it (if any). Publishing needs the IG
// account id, not the Page id — but the Page's own access token is what
// actually authorizes the publish calls.
async function findLinkedInstagramAccounts(userAccessToken) {
  const res = await fetch(
    `${GRAPH_BASE}/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${userAccessToken}`
  );
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return (data.data || [])
    .filter((page) => page.instagram_business_account)
    .map((page) => ({
      pageId: page.id,
      pageName: page.name,
      pageAccessToken: page.access_token, // used for all publishing calls
      igUserId: page.instagram_business_account.id,
    }));
}

module.exports = { buildAuthUrl, exchangeCodeForShortToken, exchangeForLongLivedToken, findLinkedInstagramAccounts, GRAPH_BASE };
