// Runs in the Time Tracker app's page (manifest.json lists where) and passes its questions to
// background.js. The page posts { to: 'time-tracker-extension', id, method, params } and gets back
// { from: 'time-tracker-extension', id, result } or { from: 'time-tracker-extension', id, error }.
//
// Firefox can't match ports in manifest.json, so the dev and preview servers' ports are checked here.
if (location.hostname !== 'localhost' || ['5173', '4173'].includes(location.port)) {
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (event.source !== window || msg?.to !== 'time-tracker-extension') return;
    const reply = (/** @type {{ result?: unknown, error?: string }} */ body) =>
      window.postMessage({ from: 'time-tracker-extension', id: msg.id, ...body }, location.origin);
    chrome.runtime.sendMessage({ method: msg.method, params: msg.params }).then(
      (answer) => reply(answer ?? { error: 'No answer' }),
      // The extension was reloaded or updated since this page opened. Reloading the page fixes it.
      (err) => reply({ error: err instanceof Error ? err.message : String(err) }),
    );
  });
}
