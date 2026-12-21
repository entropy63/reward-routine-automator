// @ts-nocheck
// Serialized into the isolated page world: every helper must remain inside
// this function (executeScript serializes only the function itself).
//
// The page performs ONE instant action per call and owns no pacing timers: the
// worker calls 'open', then 'type' once per piece with its own sleep() between
// pieces, then 'submit' (see routine/search.ts and pure/search-pacing.ts). A
// covered or hidden routine window throttles page timers, which used to stretch
// typing past its lease; the worker's clock is not throttled that way.
//
// Failure reasons the worker acts on: 'missing-input' / 'missing-submit' (the
// results-URL fallback), 'stopped-or-expired' (honour the stop / lease).
//
// Safety kept from the earlier all-in-one version: an attempt marker so a newer
// attempt supersedes an older one on the same page, the lease expiry, and a
// run-state check (same epoch, runId, attemptId, attempt still open) before
// submitting — including again inside the queued click.
export function typeSearchPiece(
  op: 'open' | 'type' | 'submit',
  text: string,
  lease: { runId: number; attemptId: number; stopEpoch: number; expiresAt: number },
): Promise<{ ok: boolean; reason?: string }> {
  return new Promise(resolve => {
    const fail = (reason) => resolve({ ok: false, reason });
    const findInput = () => document.querySelector('#sb_form_q') || document.querySelector('input[name="q"]') ||
      document.querySelector('input[type="search"]');
    const mine = () => !!lease && Date.now() < lease.expiresAt &&
      globalThis.__rraSearchAttempt?.attemptId === lease.attemptId;
    const stillOwned = async () => {
      const { runState } = await chrome.storage.local.get('runState');
      return Date.now() < lease.expiresAt && globalThis.__rraSearchAttempt?.attemptId === lease.attemptId &&
        runState?.stopEpoch === lease.stopEpoch && runState?.batch?.runId === lease.runId &&
        runState.batch.attemptId === lease.attemptId && runState.batch.attemptStartedAt > 0;
    };
    try {
      if (op === 'open') {
        const input = findInput();
        if (!input) { fail('missing-input'); return; }
        const form = document.querySelector('#sb_form') || input.form;
        const button = document.querySelector('#sb_form_go') ||
          (form && form.querySelector('input[type="submit"], button[type="submit"]'));
        if (!button && !form) { fail('missing-submit'); return; }
        globalThis.__rraSearchAttempt = { attemptId: lease.attemptId };
        const nativeValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
        if (nativeValue?.set) nativeValue.set.call(input, ''); else input.value = '';
        input.focus();
        input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward' }));
        resolve({ ok: true });
        return;
      }
      if (!mine()) { fail('stopped-or-expired'); return; }
      const input = findInput();
      if (!input) { fail('missing-input'); return; }
      if (op === 'type') {
        const nativeValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
        const setValue = value => nativeValue?.set ? nativeValue.set.call(input, value) : input.value = value;
        const fireKey = (type, key) => input.dispatchEvent(new KeyboardEvent(type, {
          key, bubbles: true, cancelable: true, composed: true,
        }));
        for (const ch of text) {
          fireKey('keydown', ch);
          fireKey('keypress', ch);
          setValue(input.value + ch);
          input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: ch }));
          fireKey('keyup', ch);
        }
        resolve({ ok: true });
        return;
      }
      // 'submit'. The storage read can hang; the lease bounds it.
      const form = document.querySelector('#sb_form') || input.form;
      const button = document.querySelector('#sb_form_go') ||
        (form && form.querySelector('input[type="submit"], button[type="submit"]'));
      if (!button && !form) { fail('missing-submit'); return; }
      const deadline = setTimeout(() => fail('stopped-or-expired'), Math.max(0, lease.expiresAt - Date.now()));
      stillOwned().then(owned => {
        clearTimeout(deadline);
        if (!owned) { fail('stopped-or-expired'); return; }
        // Reply first, click in the next task, so navigation cannot destroy
        // the executeScript reply. The worker verifies the results URL.
        resolve({ ok: true });
        setTimeout(async () => {
          try {
            if (!(await stillOwned())) return;
            if (button) button.click();
            else if (typeof form.requestSubmit === 'function') form.requestSubmit();
            else form.submit();
          } catch { /* Worker verifies navigation and retries a failed click. */ }
        }, 0);
      }, () => { clearTimeout(deadline); fail('stopped-or-expired'); });
    } catch { fail('typing-failed'); }
  });
}
