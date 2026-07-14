let currentAccounts = [];
let selectedAccountId = null; // drives the top-right switcher (informational — manual uploads pick their own)

const STEPS = [
  { key: 'detected', label: 'Queued' },
  { key: 'validating', label: 'Validate' },
  { key: 'reading_metadata', label: 'Metadata' },
  { key: 'seo_check', label: 'SEO' },
  { key: 'scheduling', label: 'Schedule' },
  { key: 'uploading', label: 'Upload' },
  { key: 'completed', label: 'Live' },
];

function stepIndex(status) {
  const i = STEPS.findIndex((s) => s.key === status);
  return i === -1 ? 0 : i;
}

// Compact stepper used in each table row: a row of dots + connecting lines.
function renderCompactStepper(status) {
  if (status === 'failed') {
    return `<span class="failed-tag">Failed</span>`;
  }
  if (status === 'awaiting_publish_time') {
    return `<span class="scheduled-tag">Scheduled</span>`;
  }
  const current = stepIndex(status);
  let html = '<div class="stepper">';
  STEPS.forEach((step, i) => {
    const done = i < current || status === 'completed';
    const isCurrent = i === current && status !== 'completed';
    html += `<span class="step-dot ${done ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}" title="${step.label}"></span>`;
    if (i < STEPS.length - 1) {
      html += `<span class="step-line ${i < current ? 'is-done' : ''}"></span>`;
    }
  });
  html += '</div>';
  return html;
}

// Larger labeled stepper used in the detail panel.
function renderLargeStepper(status) {
  const current = stepIndex(status);
  return STEPS.map((step, i) => {
    const done = i < current || status === 'completed';
    const isCurrent = i === current && status !== 'completed' && status !== 'failed';
    return `<div class="step-large ${done ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}">
      <span class="dot"></span>
      <span class="label">${step.label}</span>
    </div>`;
  }).join('');
}

// ---- Custom dropdown helper (used for both the header switcher and the upload form) ----
function wireDropdown({ btnId, menuId, swatchId, labelId, onSelect }) {
  const btn = document.getElementById(btnId);
  const menu = document.getElementById(menuId);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.dropdown-menu.is-open').forEach((m) => { if (m !== menu) m.classList.remove('is-open'); });
    menu.classList.toggle('is-open');
  });
  document.addEventListener('click', () => menu.classList.remove('is-open'));

  function render(accounts) {
    menu.innerHTML = accounts
      .map(
        (a) => `<div class="dropdown-item" data-id="${a.id}">
          <span class="account-swatch" style="background:${a.color || '#ccc'}"></span>${a.label}
        </div>`
      )
      .join('') || '<div class="dropdown-item">No accounts connected</div>';

    menu.querySelectorAll('.dropdown-item[data-id]').forEach((item) => {
      item.addEventListener('click', () => {
        const account = accounts.find((a) => a.id === item.dataset.id);
        document.getElementById(swatchId).style.background = account.color || '#ccc';
        document.getElementById(labelId).textContent = account.label;
        menu.classList.remove('is-open');
        onSelect(account);
      });
    });
  }
  return { render };
}

const accountSwitcherDropdown = wireDropdown({
  btnId: 'accountDropdownBtn',
  menuId: 'accountDropdownMenu',
  swatchId: 'accountDropdownSwatch',
  labelId: 'accountDropdownLabel',
  onSelect: (account) => { selectedAccountId = account.id; },
});

const uploadAccountDropdown = wireDropdown({
  btnId: 'uploadAccountBtn',
  menuId: 'uploadAccountMenu',
  swatchId: 'uploadAccountSwatch',
  labelId: 'uploadAccountLabel',
  onSelect: (account) => { document.getElementById('uploadAccountId').value = account.id; },
});

let uploadPlatform = 'youtube';

function renderUploadAccountsForPlatform() {
  const filtered = currentAccounts.filter((a) => a.platform === uploadPlatform);
  uploadAccountDropdown.render(filtered);
  document.getElementById('uploadAccountId').value = filtered[0]?.id || '';
  document.getElementById('uploadAccountSwatch').style.background = filtered[0]?.color || '#ccc';
  document.getElementById('uploadAccountLabel').textContent = filtered[0]?.label || 'No accounts for this platform';
}

// Platform toggle in the upload form
document.querySelectorAll('#uploadForm .platform-btn[data-platform]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#uploadForm .platform-btn[data-platform]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    uploadPlatform = btn.dataset.platform;
    document.getElementById('platformInput').value = uploadPlatform;
    document.getElementById('postTypeField').style.display = uploadPlatform === 'instagram' ? 'flex' : 'none';
    renderUploadAccountsForPlatform();
  });
});

// Post-type toggle (reel vs feed post), Instagram only
document.querySelectorAll('#postTypeField .platform-btn[data-posttype]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#postTypeField .platform-btn[data-posttype]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    document.getElementById('postTypeInput').value = btn.dataset.posttype;
  });
});

async function loadAccounts() {
  const res = await fetch('/api/accounts');
  currentAccounts = await res.json();

  accountSwitcherDropdown.render(currentAccounts);
  renderUploadAccountsForPlatform();

  if (currentAccounts.length > 0 && !selectedAccountId) {
    selectedAccountId = currentAccounts[0].id;
    document.getElementById('accountDropdownSwatch').style.background = currentAccounts[0].color || '#ccc';
    document.getElementById('accountDropdownLabel').textContent = currentAccounts[0].label;
  }

  const list = document.getElementById('accountsList');
  list.innerHTML = currentAccounts
    .map(
      (a) => `<div class="account-row">
        <span><span class="account-swatch" style="background:${a.color || '#ccc'}"></span>${a.label}<span class="platform-tag">${a.platform}</span></span>
        <span class="account-meta">
          <code class="account-id" title="Click to copy — use this in config.json">${a.id}</code>
          <span class="conn-status">${a.connected ? 'Connected' : 'Not connected'}</span>
        </span>
      </div>`
    )
    .join('') || '<p>No accounts yet.</p>';

  list.querySelectorAll('.account-id').forEach((el) => {
    el.addEventListener('click', async () => {
      await navigator.clipboard.writeText(el.textContent);
      const original = el.textContent;
      el.textContent = 'Copied!';
      setTimeout(() => (el.textContent = original), 1000);
    });
  });
}

async function loadVideos() {
  const res = await fetch('/api/videos');
  const videos = await res.json();
  const body = document.getElementById('videoTableBody');
  const empty = document.getElementById('emptyState');
  const tableWrap = document.getElementById('tableWrap');

  if (videos.length === 0) {
    body.innerHTML = '';
    empty.style.display = 'block';
    tableWrap.style.display = 'none';
    return;
  }
  empty.style.display = 'none';
  tableWrap.style.display = 'block';

  body.innerHTML = videos
    .map((v) => {
      const account = currentAccounts.find((a) => a.id === v.account_id);
      return `<tr onclick="openDetail('${v.id}')">
        <td>${v.video_file || '(pending)'}</td>
        <td>${account ? `<span class="account-swatch" style="background:${account.color || '#ccc'}"></span>${account.label}` : (v.account_id || '-')}</td>
        <td>${renderCompactStepper(v.status)}</td>
        <td>${v.title || '-'}</td>
        <td>${v.scheduled_time ? new Date(v.scheduled_time).toLocaleString() : '-'}</td>
      </tr>`;
    })
    .join('');
}

let openDetailId = null;

async function openDetail(id) {
  openDetailId = id;
  const [videos, logs] = await Promise.all([
    fetch('/api/videos').then((r) => r.json()),
    fetch(`/api/videos/${id}/logs`).then((r) => r.json()),
  ]);
  const v = videos.find((x) => x.id === id);
  if (!v) return;
  document.getElementById('detailTitle').textContent = v.title || v.video_file || 'Video';
  document.getElementById('detailStepper').innerHTML =
    v.status === 'failed'
      ? `<span class="failed-tag">Pipeline failed</span>`
      : v.status === 'awaiting_publish_time'
      ? `<span class="scheduled-tag">Ready — will publish automatically at the scheduled time (app must stay running)</span>`
      : renderLargeStepper(v.status);
  document.getElementById('detailBody').innerHTML = `
    <p><strong>Status:</strong> ${v.status}</p>
    <p><strong>Topic:</strong> ${v.topic_final || v.topic_input || '-'}</p>
    <p><strong>Description:</strong> ${v.description || '-'}</p>
    <p><strong>Error:</strong> ${v.error_message || 'none'}</p>
  `;
  document.getElementById('detailLogs').innerHTML = logs
    .map((l) => `<li><strong>${l.step}</strong> — ${l.message} <span>(${l.created_at})</span></li>`)
    .join('');
  document.getElementById('detailOverlay').style.display = 'flex';
}
function closeDetail() {
  openDetailId = null;
  document.getElementById('detailOverlay').style.display = 'none';
}
document.getElementById('closeDetail').onclick = closeDetail;

function openUploadModal() { document.getElementById('uploadOverlay').style.display = 'flex'; }
document.getElementById('uploadBtn').onclick = openUploadModal;
document.getElementById('emptyUploadBtn').onclick = openUploadModal;
document.getElementById('closeUpload').onclick = () => (document.getElementById('uploadOverlay').style.display = 'none');

document.getElementById('manageAccountsBtn').onclick = () => (document.getElementById('accountsOverlay').style.display = 'flex');
document.getElementById('closeAccounts').onclick = () => (document.getElementById('accountsOverlay').style.display = 'none');

// Close any overlay on Escape, or on clicking the dimmed backdrop (outside the panel).
document.querySelectorAll('.overlay').forEach((overlay) => {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      overlay.style.display = 'none';
      if (overlay.id === 'detailOverlay') openDetailId = null;
    }
  });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.overlay').forEach((overlay) => {
    if (overlay.style.display !== 'none') {
      overlay.style.display = 'none';
      if (overlay.id === 'detailOverlay') openDetailId = null;
    }
  });
});

// Dropzone labels update to show the chosen filename
document.getElementById('videoInput').addEventListener('change', (e) => {
  document.getElementById('videoFileLabel').textContent = e.target.files[0]?.name || 'Video file';
});
document.getElementById('thumbInput').addEventListener('change', (e) => {
  document.getElementById('thumbFileLabel').textContent = e.target.files[0]?.name || 'Thumbnail';
});

// Real drag-and-drop, not just click — these are visually labeled as
// dropzones so they should actually accept a dragged file.
function wireDropzone(labelSelector, inputId, labelId, defaultText) {
  const zone = document.querySelector(labelSelector);
  const input = document.getElementById(inputId);
  const labelEl = document.getElementById(labelId);
  ['dragenter', 'dragover'].forEach((evt) =>
    zone.addEventListener(evt, (e) => { e.preventDefault(); zone.classList.add('is-dragover'); })
  );
  ['dragleave', 'drop'].forEach((evt) =>
    zone.addEventListener(evt, (e) => { e.preventDefault(); zone.classList.remove('is-dragover'); })
  );
  zone.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files[0];
    if (!file) return;
    input.files = e.dataTransfer.files;
    labelEl.textContent = file.name;
  });
}
wireDropzone('label[for="videoInput"]', 'videoInput', 'videoFileLabel', 'Video file');
wireDropzone('label[for="thumbInput"]', 'thumbInput', 'thumbFileLabel', 'Thumbnail');

document.getElementById('uploadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = document.getElementById('uploadStatus');
  const submitBtn = e.target.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Uploading...';
  status.textContent = '';
  const formData = new FormData(e.target);
  try {
    const res = await fetch('/api/manual-upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    status.textContent = data.message;
    setTimeout(() => {
      document.getElementById('uploadOverlay').style.display = 'none';
      e.target.reset();
      document.getElementById('videoFileLabel').textContent = 'Video file';
      document.getElementById('thumbFileLabel').textContent = 'Thumbnail';
      status.textContent = '';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Queue upload';
      loadVideos();
    }, 1200);
  } catch (err) {
    status.textContent = 'Error: ' + err.message;
    submitBtn.disabled = false;
    submitBtn.textContent = 'Queue upload';
  }
});

document.querySelectorAll('#newAccountForm .platform-btn[data-newacct-platform]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#newAccountForm .platform-btn[data-newacct-platform]').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    document.getElementById('newAccountPlatform').value = btn.dataset.newacctPlatform;
    document.getElementById('newAccountSubmit').textContent =
      btn.dataset.newacctPlatform === 'instagram' ? 'Connect with Instagram' : 'Connect with Google';
  });
});

document.getElementById('newAccountForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const formData = new FormData(e.target);
  const accountId = crypto.randomUUID();
  const label = formData.get('label');
  const color = formData.get('color');
  const platform = formData.get('platform');
  const startPath = platform === 'instagram' ? '/auth/meta/start' : '/auth/google/start';
  window.open(`${startPath}?accountId=${accountId}&label=${encodeURIComponent(label)}&color=${encodeURIComponent(color)}`, '_blank');
});

// Poll for updates — simple and reliable for a single-user local tool.
loadAccounts().then(loadVideos);
setInterval(() => {
  loadVideos();
  if (openDetailId) openDetail(openDetailId); // keep the open panel live too
}, 4000);
setInterval(loadAccounts, 10000);
