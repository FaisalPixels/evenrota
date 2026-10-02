// Plan 203 option B: test helpers injected at document start (never part of the
// web app). They drive the real UI the way the web e2e does, and report every
// resource the page loads and every policy violation to Swift.
(() => {
  const post = (m) => { try { window.webkit.messageHandlers.spike.postMessage(m); } catch (e) {} };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__spike = {
    sleep,
    async waitFor(fn, timeout = 60000, label = '') {
      const t0 = performance.now();
      for (;;) {
        let v;
        try { v = fn(); } catch (e) {}
        if (v) return v;
        if (performance.now() - t0 > timeout) throw new Error('timeout: ' + (label || String(fn)));
        await sleep(100);
      }
    },
    testId: (id) => document.querySelector(`[data-testid="${id}"]`),
    button: (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text),
    byLabel(text) {
      const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(text));
      return l ? (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input,select,textarea')) : null;
    },
    fill(el, value) {
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    },
    bodyText: () => document.body.innerText,
  };
  document.addEventListener('securitypolicyviolation', (e) => post({ type: 'csp', uri: e.blockedURI, directive: e.violatedDirective }));
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) post({ type: 'resource', uri: e.name }); }).observe({ type: 'resource', buffered: true });
  } catch (e) {}
  addEventListener('error', (e) => post({ type: 'page-error', message: String(e.message) }));
})();
