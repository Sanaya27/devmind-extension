// ORBIX Background Service Worker
// Handles: LLM calls, side panel setup, message routing, selection capture

const ANALYZE_URL = 'http://localhost:3000/analyze';

// Open side panel when extension icon is clicked
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(() => {});

// ── Selection capture ─────────────────────────────────────────────────────
// We ask content.js for its CACHED last selection.
// content.js stores it on mouseup/keyup/selectionchange — BEFORE the user
// clicks "Grab" in the side panel, which would otherwise clear the selection.
async function getSelectedText(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { action: 'get_cached_selection' });
    return response?.text || '';
  } catch {
    // content script not injected (e.g. chrome:// pages) — live fallback
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => window.getSelection()?.toString() || '',
      });
      return results?.[0]?.result || '';
    } catch { return ''; }
  }
}

// ── Message router ────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) {
    sendResponse({ ok: false, error: 'No action specified.' });
    return false;
  }

  if (message.action === 'health') {
    handleHealth(sendResponse);
    return true;
  }

  if (message.action === 'get_selection') {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (!tabs || !tabs[0]) {
        sendResponse({ ok: false, text: '' });
        return;
      }
      const text = await getSelectedText(tabs[0].id);
      sendResponse({ ok: true, text });
    });
    return true;
  }

  const validActions = ['explain', 'refactor', 'optimize', 'generate_tests', 'find_bugs'];
  if (!validActions.includes(message.action)) {
    sendResponse({ ok: false, error: 'Unknown action: ' + message.action });
    return false;
  }

  if (typeof message.code !== 'string' || message.code.trim() === '') {
    sendResponse({ ok: false, error: 'No code provided.' });
    return false;
  }

  handleAnalyze(message.action, message.code, message.language || '', message.intent || '', sendResponse);
  return true;
});

// ── Health check ──────────────────────────────────────────────────────────
async function handleHealth(sendResponse) {
  try {
    const response = await fetch('http://localhost:3000/', { method: 'GET' });
    const text = await response.text();
    if (response.ok) {
      sendResponse({ ok: true, message: text || 'Server is running.' });
    } else {
      sendResponse({ ok: false, error: `Server responded with status ${response.status}.` });
    }
  } catch (err) {
    sendResponse({ ok: false, error: 'Cannot connect to local server. Make sure it is running on port 3000.' });
  }
}

// ── Analyze ───────────────────────────────────────────────────────────────
async function handleAnalyze(action, code, language, intent, sendResponse) {
  const finalIntent = intent || actionToIntent(action, language);

  try {
    const response = await fetch(ANALYZE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, intent: finalIntent, language, action }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      sendResponse({
        ok: false,
        error: data.explanation || `Server error: ${response.status}`,
        data,
      });
      return;
    }

    sendResponse({ ok: true, data });
  } catch (err) {
    sendResponse({
      ok: false,
      error: 'Local server not running. Start server with: node server.js',
      data: null,
    });
  }
}

// ── Action → intent ───────────────────────────────────────────────────────
function actionToIntent(action, language) {
  const lang = language ? ` (${language})` : '';
  switch (action) {
    case 'explain':
      return `Explain this code${lang} clearly. Cover what it does, how it works, and any important patterns.`;
    case 'refactor':
      return `Refactor this code${lang} for readability, maintainability, and best practices.`;
    case 'optimize':
      return `Optimize this code${lang} for performance and efficiency while preserving behavior.`;
    case 'generate_tests':
      return `Generate comprehensive unit tests for this code${lang}. Include edge cases, error cases, and happy paths.`;
    case 'find_bugs':
      return `Find bugs, security issues, and logical errors in this code${lang}. Be thorough and specific.`;
    default:
      return 'General code quality improvement.';
  }
}
