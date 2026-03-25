// ORBIX Content Script — caches the last text selection on the page
// This runs IN the page context, so it captures selection BEFORE
// focus moves to the side panel when the user clicks "Grab".

let lastSelection = '';

function captureSelection() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  // Strategy 1: native toString across all ranges
  const parts = [];
  for (let i = 0; i < sel.rangeCount; i++) {
    parts.push(sel.getRangeAt(i).toString());
  }
  const direct = parts.join('\n').trim();
  if (direct) {
    lastSelection = direct;
    return;
  }

  // Strategy 2: TreeWalker fallback for CodeMirror / Monaco virtual DOM
  try {
    const range = sel.getRangeAt(0);
    const root = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const lines = [];
    let node;
    while ((node = walker.nextNode())) {
      if (range.intersectsNode(node)) {
        lines.push(node.textContent);
      }
    }
    const walked = lines.join('').trim();
    if (walked) lastSelection = walked;
  } catch (_) {}
}

// Capture on mouseup (end of drag-select) and keyup (shift+arrow select)
document.addEventListener('mouseup', captureSelection);
document.addEventListener('keyup', captureSelection);

// Also cache on selectionchange for editors that update asynchronously
document.addEventListener('selectionchange', captureSelection);

// Respond to background's request for the cached selection
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'get_cached_selection') {
    sendResponse({ ok: true, text: lastSelection });
    return true;
  }
});
