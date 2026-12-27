const text = (id) => chrome.i18n.getMessage(id);
// Sends the open page, or what is marked on it, to backsAIde Home on this computer. Nowhere else, and only after the click.
const say = (words, title = '', bad = false) => {
  const m = document.getElementById('m');
  m.textContent = words;
  m.className = bad ? 'bad' : '';
  document.getElementById('t').textContent = title;
};

/** Runs inside the page. */
function page() {
  const s = getSelection();
  if (!s || s.isCollapsed || !s.toString().trim()) return { url: location.href, html: document.documentElement.outerHTML };
  const box = document.createElement('article');
  for (let i = 0; i < s.rangeCount; i++) box.append(s.getRangeAt(i).cloneContents());
  const head = document.createElement('title');
  head.textContent = document.title;
  return { url: location.href, html: `<!doctype html><html><head>${head.outerHTML}</head><body>${box.outerHTML}</body></html>` };
}

void (async () => {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  say(text('busy'));
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let got;
  try {
    [got] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: page });
  } catch {
    return say(text('closed'), '', true);
  }
  let r;
  try {
    r = await fetch('http://127.0.0.1:27615/sammeln', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(got.result) });
  } catch {
    return say(text('away'), '', true);
  }
  const a = await r.json().catch(() => ({}));
  if (r.ok) say(text('done'), a.title);
  else say(a.message || text('failed'), '', true);
})();
