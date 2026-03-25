// ORBIX Side Panel — UI Logic v1.1

const editor          = document.getElementById('editor');
const charCount       = document.getElementById('char-count');
const langSelect      = document.getElementById('lang-select');
const statusEl        = document.getElementById('status');
const statusText      = document.getElementById('status-text');
const resultEl        = document.getElementById('result');
const serverDot       = document.getElementById('server-dot');
const serverLabel     = document.getElementById('server-label');
const healthBtn       = document.getElementById('health-btn');
const grabBtn         = document.getElementById('grab-btn');
const selectionBanner = document.getElementById('selection-banner');
const selectionPreview= document.getElementById('selection-preview');
const selUseBtn       = document.getElementById('sel-use-btn');
const selDismissBtn   = document.getElementById('sel-dismiss-btn');

let pendingSelection = '';

// ── Tab switching ──────────────────────────────────────────────────────────
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + target).classList.add('active');
  });
});

// ── Character count ────────────────────────────────────────────────────────
editor.addEventListener('input', () => {
  charCount.textContent = editor.value.length.toLocaleString() + ' chars';
});

// ── Tab key in editor ──────────────────────────────────────────────────────
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = editor.selectionStart;
    editor.value = editor.value.substring(0, s) + '  ' + editor.value.substring(editor.selectionEnd);
    editor.selectionStart = editor.selectionEnd = s + 2;
  }
});

// ── Status helpers ─────────────────────────────────────────────────────────
function setStatus(msg, state) {
  statusText.textContent = msg;
  statusEl.className = state || '';
}

function setLoading(on) {
  document.querySelectorAll('.action-btn').forEach(b => (b.disabled = on));
}

// ── Escape HTML ────────────────────────────────────────────────────────────
function escapeHtml(str) {
  return String(str)
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#039;');
}

// ── Selection / grab ───────────────────────────────────────────────────────
function showBanner(text) {
  pendingSelection = text;
  const preview = text.trim().slice(0, 80).replace(/\s+/g, ' ');
  selectionPreview.textContent = preview + (text.length > 80 ? '…' : '');
  selectionBanner.classList.add('visible');
}

function hideBanner() {
  selectionBanner.classList.remove('visible');
  pendingSelection = '';
}

selUseBtn.addEventListener('click', () => {
  if (pendingSelection) {
    editor.value = pendingSelection;
    charCount.textContent = pendingSelection.length.toLocaleString() + ' chars';
    hideBanner();
    setStatus('Code loaded from page ✓', 'ok');
    editor.focus();
  }
});

selDismissBtn.addEventListener('click', hideBanner);

grabBtn.addEventListener('click', async () => {
  grabBtn.textContent = 'Grabbing…';
  grabBtn.disabled = true;

  try {
    const response = await chrome.runtime.sendMessage({ action: 'get_selection' });

    if (response && response.ok && response.text && response.text.trim()) {
      const text = response.text.trim();
      showBanner(text);
      setStatus('Selection captured — click "Use it" to load.', 'ok');
    } else {
      setStatus('No text selected on the page. Highlight some code first.', 'error');
    }
  } catch (err) {
    setStatus('Could not read page selection.', 'error');
  } finally {
    grabBtn.innerHTML = '<div class="grab-pulse"></div> Grab highlighted code from page';
    grabBtn.disabled = false;
  }
});

// ── Render helpers ─────────────────────────────────────────────────────────
const LABEL_COLORS = {
  'Explanation': '#34d399',
  'Intent':      '#a78bfa',
  'Before':      '#f87171',
  'After':       '#34d399',
  'Tests':       '#fbbf24',
  'Why':         '#fb923c',
  'Bugs Found':  '#f87171',
};

function field(label, value, isCode) {
  const color = LABEL_COLORS[label] || '#6b7599';
  const valueClass = isCode ? 'field-value code-block' : 'field-value';

  if (isCode) {
    return `
      <div class="field">
        <div class="field-label">
          <span style="width:4px;height:4px;border-radius:50%;background:${color};display:inline-block;"></span>
          ${escapeHtml(label)}
        </div>
        <div class="code-wrap">
          <div class="${valueClass}">${escapeHtml(value)}</div>
          <button class="copy-btn" data-code="${escapeHtml(value)}">Copy</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="field">
      <div class="field-label">
        <span style="width:4px;height:4px;border-radius:50%;background:${color};display:inline-block;"></span>
        ${escapeHtml(label)}
      </div>
      <div class="${valueClass}">${escapeHtml(value)}</div>
    </div>
  `;
}

function renderBugs(bugs) {
  if (!Array.isArray(bugs) || bugs.length === 0) {
    return '<div class="placeholder-text">No bugs found — code looks clean! ✓</div>';
  }

  let html = `<div class="result-title">🐛 ${bugs.length} Issue${bugs.length !== 1 ? 's' : ''} Found</div>`;

  bugs.forEach(bug => {
    const sev = (bug.severity || 'info').toLowerCase();
    const sevClass = sev === 'high' ? 'sev-high' : sev === 'medium' ? 'sev-medium' : sev === 'low' ? 'sev-low' : 'sev-info';
    html += `
      <div class="bug-item">
        <div class="bug-severity ${sevClass}">${escapeHtml((bug.severity || 'INFO').toUpperCase())} · ${escapeHtml(bug.type || 'Issue')}</div>
        <div>${escapeHtml(bug.description || '')}</div>
        ${bug.fix ? `<div style="margin-top:5px;color:#5b8fff;font-size:10.5px;">Fix: ${escapeHtml(bug.fix)}</div>` : ''}
      </div>
    `;
  });

  return html;
}

function renderResult(data, action) {
  if (!data) {
    resultEl.innerHTML = '<div class="error-box"><div class="error-title">No data returned</div><div class="error-msg">The server returned an empty response.</div></div>';
    attachCopyListeners();
    return;
  }

  let html = '';

  if (action === 'find_bugs') {
    html = renderBugs(data.bugs || []);
    if (data.explanation) {
      html += '<div class="field-divider"></div>';
      html += field('Explanation', data.explanation);
    }
  } else {
    if (data.title) {
      html += `<div class="result-title">${escapeHtml(data.title)}</div>`;
    }

    if (data.explanation) html += field('Explanation', data.explanation);
    if (data.intent)      html += field('Intent', data.intent);

    if (action === 'generate_tests' && data.fix_after) {
      html += '<div class="field-divider"></div>';
      html += field('Tests', data.fix_after, true);
    } else {
      if (data.fix_before) {
        html += '<div class="field-divider"></div>';
        html += field('Before', data.fix_before, true);
      }
      if (data.fix_after) {
        html += field('After', data.fix_after, true);
      }
    }

    if (data.why) {
      html += '<div class="field-divider"></div>';
      html += field('Why', data.why);
    }
  }

  resultEl.innerHTML = html || '<div class="placeholder-text">Empty response from server.</div>';
  attachCopyListeners();
}

function renderError(errorText) {
  resultEl.innerHTML = `
    <div class="error-box">
      <div class="error-title">⚠ Request Failed</div>
      <div class="error-msg">${escapeHtml(errorText || 'Unknown error occurred.')}</div>
    </div>
  `;
}

function attachCopyListeners() {
  resultEl.querySelectorAll('.copy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.code || '';
      navigator.clipboard.writeText(code).then(() => {
        btn.textContent = 'Copied!';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copy';
          btn.classList.remove('copied');
        }, 2000);
      });
    });
  });
}

// ── Analyze ────────────────────────────────────────────────────────────────
async function analyze(action) {
  const code = editor.value.trim();
  if (!code) {
    setStatus('No code — paste some or grab from the page.', 'error');
    return;
  }

  const language = langSelect.value;
  setLoading(true);
  setStatus('Analyzing…', 'loading');
  resultEl.innerHTML = '<div class="placeholder-text">Working on it…</div>';

  let response;
  try {
    response = await chrome.runtime.sendMessage({ action, code, language });
  } catch (err) {
    renderError('Could not reach the extension background. Try reloading the extension.');
    setStatus('Failed.', 'error');
    setLoading(false);
    return;
  }

  setLoading(false);

  if (!response || !response.ok) {
    renderError(response?.error || 'Unknown error');
    setStatus('Failed.', 'error');
    return;
  }

  renderResult(response.data, action);
  setStatus('Done ✓', 'ok');
}

document.getElementById('btn-explain') .addEventListener('click', () => analyze('explain'));
document.getElementById('btn-refactor').addEventListener('click', () => analyze('refactor'));
document.getElementById('btn-optimize').addEventListener('click', () => analyze('optimize'));
document.getElementById('btn-tests')   .addEventListener('click', () => analyze('generate_tests'));
document.getElementById('btn-bugs')    .addEventListener('click', () => analyze('find_bugs'));

// ── Health check ───────────────────────────────────────────────────────────
async function checkHealth(showInResult) {
  try {
    const response = await chrome.runtime.sendMessage({ action: 'health' });
    if (response && response.ok) {
      serverDot.className   = 'dot online';
      serverLabel.textContent = 'online';
      if (showInResult) {
        resultEl.innerHTML = `
          <div class="field">
            <div class="field-label"><span style="width:4px;height:4px;border-radius:50%;background:#34d399;display:inline-block;"></span>Server Status</div>
            <div class="field-value" style="color:#34d399;">✓ Reachable — ${escapeHtml(response.message || 'Server is running.')}</div>
          </div>`;
        setStatus('Server is online.', 'ok');
      }
    } else {
      serverDot.className   = 'dot offline';
      serverLabel.textContent = 'offline';
      if (showInResult) {
        renderError(response?.error || 'Server is unreachable.');
        setStatus('Server offline.', 'error');
      }
    }
  } catch {
    serverDot.className   = 'dot offline';
    serverLabel.textContent = 'offline';
  }
}

healthBtn.addEventListener('click', () => checkHealth(true));
checkHealth(false);

// ── Settings ───────────────────────────────────────────────────────────────
const setServerUrl = document.getElementById('set-server-url');
const setApiKey    = document.getElementById('set-api-key');
const setModel     = document.getElementById('set-model');
const saveBtn      = document.getElementById('save-settings');
const saveFeedback = document.getElementById('save-feedback');

chrome.storage.local.get(['serverUrl', 'apiKey', 'model'], (data) => {
  if (data.serverUrl) setServerUrl.value = data.serverUrl;
  if (data.apiKey)    setApiKey.value    = data.apiKey;
  if (data.model)     setModel.value     = data.model;
});

saveBtn.addEventListener('click', () => {
  const settings = {
    serverUrl: setServerUrl.value.trim() || 'http://localhost:3000',
    apiKey:    setApiKey.value.trim(),
    model:     setModel.value.trim() || 'openai/gpt-4o-mini',
  };
  chrome.storage.local.set(settings, () => {
    saveFeedback.textContent = '✓ Settings saved';
    setTimeout(() => { saveFeedback.textContent = ''; }, 2500);
  });
});
