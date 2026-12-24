// @ts-nocheck
// Page-side halves of the redeem browser and the goal sync. Injected with
// chrome.scripting.executeScript({func}), which serializes the function's
// source: every function here is fully self-contained (no imports, no
// module-scope helpers). Selectors and wording are written against the live
// scan notes (gingerbread-upgrade/live-scan-notes.md), English and Arabic,
// and are the part most likely to need tuning on a real page — each reader
// returns a `dump` (markup slice) when it finds nothing, same contract as
// redeem-read.ts, so the next revision can be written against real markup.
//
// HARD RULE: nothing here ever presses "Redeem now". The readers only click
// value buttons (selection). pressRedeemNow is the one function that presses
// Redeem now, and it is only called after the popup's own confirm.

// Reads every card on the current /redeem page, scrolling until the lazy
// list stops growing. Resolves { cards: [{text, href, disabled}], sections:
// [{href, kind}], dump }. Filtering and parsing of the strings is pure
// (pure/redeem-catalog.ts), so this stays dumb on purpose.
export function readCatalogCards(timeoutMs) {
  return new Promise(resolve => {
    const POLL = 400;
    const deadline = Date.now() + Math.max(2000, Number(timeoutMs) || 15000);
    const textOf = el => (el.textContent || "").replace(/\s+/g, " ").trim();
    const OUT = /out of stock|sold out|غير متوفر|نفد/i;
    // No \b after the unit: textContent glues "pts" to a following "3,433 to go".
    const HAS_PTS = /(pts?|points?|نقطة|نقاط)(?![a-z])/i;

    function collect() {
      const cards = [];
      const seen = new Set();
      for (const a of Array.from(document.querySelectorAll('a[href*="/redeem/"]'))) {
        // innerText keeps the line breaks between the card's parts; textContent
        // is the fallback (a detached/hidden node has no innerText layout).
        const text = (a.innerText ? String(a.innerText) : a.textContent || "").replace(/\s+/g, " ").trim();
        if (!text || !HAS_PTS.test(text)) continue;
        const href = a.getAttribute("href") || "";
        const key = href + "|" + text;
        if (seen.has(key)) continue;
        seen.add(key);
        cards.push({
          text,
          href,
          disabled:
            a.getAttribute("aria-disabled") === "true" ||
            a.hasAttribute("data-disabled") ||
            OUT.test(text)
        });
      }
      return cards;
    }

    function sections() {
      const out = [];
      const seen = new Set();
      for (const a of Array.from(document.querySelectorAll('a[href*="/redeem/"]'))) {
        const href = a.getAttribute("href") || "";
        const m = /\/redeem\/[^/?#]+\/(shop|donate|win)\/?(?:[?#].*)?$/i.exec(href);
        if (!m || seen.has(href)) continue;
        seen.add(href);
        out.push({ href, kind: m[1].toLowerCase() });
      }
      return out;
    }

    let lastCount = -1;
    let stable = 0;
    function step() {
      const cards = collect();
      const done = Date.now() >= deadline;
      // Lazy lists render more cards as the bottom comes into view: scroll,
      // wait a beat, and call it finished after the count holds for 3 polls.
      if (cards.length === lastCount && cards.length > 0) stable++;
      else { stable = 0; lastCount = cards.length; }
      // 5 steady polls (2s): a background tab renders slowly, and 3 ended a read
      // while the lazy list was still filling in.
      if (stable >= 5 || done) {
        const main = document.querySelector("main") || document.body;
        resolve({
          cards,
          hidden: document.visibilityState === "hidden",
          sections: sections(),
          dump: cards.length ? "" : (main ? main.outerHTML.slice(0, 1500) : "")
        });
        return;
      }
      try { window.scrollTo(0, document.documentElement.scrollHeight); } catch (e) {}
      setTimeout(step, POLL);
    }
    setTimeout(step, POLL);
  });
}

// Reads one item page's values by clicking each value button — selection
// only. Resolves { title, values: [{label, points, available, href}], dump }.
// Values are BUTTONS (aria-pressed) under "Select an option:"; selecting one
// changes the URL sku and the price (Amazon.sa: 50 SAR 18,660 / 100 37,325 /
// 200 74,650). The originally selected button is re-selected at the end so
// the tab is left as it was found. A page with no picker is one value: the
// page itself.
export function readSkuValues(timeoutMs) {
  return new Promise(async resolve => {
    const deadline = Date.now() + Math.max(3000, Number(timeoutMs) || 20000);
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const textOf = el => (el.textContent || "").replace(/\s+/g, " ").trim();
    // Wakes on the next page change, or after ms. Background tabs run timers only
    // about once a second, which made a long list of values run out of time.
    const change = ms => new Promise(r => {
      let t = 0;
      const seen = new MutationObserver(() => done());
      const done = () => { seen.disconnect(); clearTimeout(t); r(); };
      seen.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
      t = setTimeout(done, ms);
    });
    const REDEEM_BTN = /redeem|استرد|goal|هدف/i;
    // (?![a-z]), not \b: \b never matches after an Arabic word.
    const PTS = /(\d[\d,.\u066c\u066b]*)\s*(?:pts?|points?|نقطة|نقاط)(?![a-z])/i;
    const ascii = s => String(s)
      .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06f0-\u06f9]/g, d => String(d.charCodeAt(0) - 0x06f0));

    const skuNow = () => ((/\/redeem\/sku\/(\d+)/.exec(location.pathname) || [])[1] || "");
    function pointsNow() {
      const main = document.querySelector("main") || document.body;
      const leaf = Array.from(main.querySelectorAll("p, span, div, h1, h2, h3"))
        .filter(el => !el.children.length)
        .map(el => ascii(textOf(el)))
        .find(t => /^\d[\d,.\u066c\u066b]*\s*(pts?|points?|نقطة|نقاط)$/i.test(t));
      const t = leaf || ((PTS.exec(ascii(main.innerText || "")) || [])[0] || "");
      const m = PTS.exec(t);
      return m ? Number(m[1].replace(/[^\d]/g, "")) : null;
    }
    function noteVisible() {
      return Array.from(document.querySelectorAll("p")).some(p => {
        const cls = typeof p.className === "string" ? p.className : "";
        return cls.includes("statusDangerTint") || /restocking|back soon|out of stock|sold out|نفد/i.test(p.textContent || "");
      });
    }
    function valueButtons() {
      const main = document.querySelector("main") || document.body;
      const all = Array.from(main.querySelectorAll("button[aria-pressed]"))
        .filter(b => !REDEEM_BTN.test(textOf(b)) && textOf(b));
      return all;
    }

    // The page hydrates AFTER the tab reports "complete": the title and the
    // price can show before the "Select an option" picker mounts. Deciding on
    // the first look made every multi-value item read as ONE value (6.12.0 live
    // bug). So wait for the picker; only conclude "no picker" once a price has
    // been on screen a while AND the page does not announce an option list.
    const WANTS_PICKER = /select an option|اختر/i;
    let priceSince = 0;
    while (Date.now() < deadline) {
      if (valueButtons().length) break;
      if (pointsNow()) {
        if (!priceSince) priceSince = Date.now();
        const main = document.querySelector("main") || document.body;
        if (Date.now() - priceSince >= 2500 && !WANTS_PICKER.test((main && main.innerText) || "")) break;
      }
      await sleep(300);
    }
    // Let the option list finish rendering so no sibling value is missed.
    await sleep(300);
    const title = textOf(document.querySelector("h1") || document.createElement("i"));
    const buttons = valueButtons();
    const read = label => ({
      label,
      points: pointsNow(),
      available: !noteVisible(),
      href: skuNow() ? "/redeem/sku/" + skuNow() : location.pathname + location.search
    });
    const values = [];

    if (!buttons.length) {
      // Single-value item: wait for a price, then read the page as it is.
      while (!pointsNow() && Date.now() < deadline) await sleep(400);
      values.push(read(""));
    } else {
      const original = buttons.find(b => b.getAttribute("aria-pressed") === "true") || null;
      for (const label of buttons.map(textOf)) {
        if (Date.now() >= deadline) break;
        const btn = valueButtons().find(b => textOf(b) === label);
        if (!btn) continue;
        const wasPressed = btn.getAttribute("aria-pressed") === "true";
        const beforePts = pointsNow();
        if (!wasPressed) btn.click();
        // Wait for the selection to land (pressed, then a new price); the first,
        // already-selected value has nothing to wait for.
        const until = Date.now() + 3500;
        // Looked up again each time: the page can replace its buttons when one
        // is selected, and the old node then never reports the change.
        const pressed = () => {
          const now = valueButtons().find(b => textOf(b) === label);
          return !!now && now.getAttribute("aria-pressed") === "true";
        };
        while (Date.now() < until && !pressed()) await change(150);
        // The price can land after the URL, so wait for the price itself. Two
        // values that really cost the same just use the full wait.
        if (!wasPressed) {
          while (Date.now() < until && pointsNow() === beforePts) await change(150);
        }
        await sleep(350);
        values.push(read(label));
      }
      if (original) {
        const back = valueButtons().find(b => textOf(b) === textOf(original));
        if (back && back.getAttribute("aria-pressed") !== "true") back.click();
      }
    }

    const main = document.querySelector("main") || document.body;
    resolve({
      title,
      values,
      // How many values the page offered, so the worker can tell a cut-short read.
      expected: buttons.length,
      // For the worker's retry decision: did the page announce an option list we never found,
      // and was it rendered in a hidden (background) tab?
      pickerHinted: !buttons.length && WANTS_PICKER.test((main && main.innerText) || ""),
      hidden: document.visibilityState === "hidden",
      dump: values.some(v => v.points != null) ? "" : (main ? main.outerHTML.slice(0, 1500) : "")
    });
  });
}

// Reads the site-side goal card on the dashboard: the smallest block whose
// text starts at "Your goal". Resolves { text } or { text: "" }. Parsing is
// pure (parseGoalText).
export function readBingGoal(timeoutMs) {
  return new Promise(resolve => {
    const deadline = Date.now() + Math.max(1500, Number(timeoutMs) || 6000);
    const textOf = el => (el.textContent || "").replace(/\s+/g, " ").trim();
    const HEAD = /^your\s+(rewards\s+)?goal\b/i;
    function find() {
      const heads = Array.from(document.querySelectorAll("p, span, h2, h3, h4, div"))
        .filter(el => HEAD.test(textOf(el)) && textOf(el).length <= 200);
      // The innermost block that holds the title and the "N to go".
      let best = "";
      for (const el of heads) {
        const t = textOf(el);
        if (/to go/i.test(t) && (!best || t.length < best.length)) best = t;
      }
      if (best) return best;
      const first = heads.sort((a, b) => textOf(a).length - textOf(b).length)[0];
      if (first) {
        let node = first;
        for (let i = 0; i < 4 && node.parentElement; i++) {
          node = node.parentElement;
          const t = textOf(node);
          if (t.length > 300) break;
          if (/to go/i.test(t)) return t.slice(t.search(HEAD));
        }
        return textOf(first);
      }
      return "";
    }
    function poll() {
      const text = find();
      if (text || Date.now() >= deadline) { resolve({ text }); return; }
      setTimeout(poll, 400);
    }
    poll();
  });
}

// Presses "Set as your Rewards goal" on an item page, once. Selects the value
// first when a label is given (selection only). Bing's own warning dialog
// ("your points will transfer") and anything after it stay with the user.
// Resolves { clicked, reason }. NEVER touches a Redeem control.
export function pressBingGoalButton(label, timeoutMs) {
  return new Promise(resolve => {
    const deadline = Date.now() + Math.max(2000, Number(timeoutMs) || 12000);
    const textOf = el => (el.textContent || "").replace(/\s+/g, " ").trim();
    const GOAL = /set as your rewards goal|set as (?:your )?goal|اجعل.*هدف/i;
    const wanted = String(label || "").trim().toLowerCase();
    let selectedOnce = false;

    function select() {
      if (!wanted) return true;
      const btn = Array.from(document.querySelectorAll("button[aria-pressed]"))
        .find(b => textOf(b).toLowerCase() === wanted);
      if (!btn) return true; // no picker: the sku page already is the value
      if (btn.getAttribute("aria-pressed") === "true") return true;
      if (!selectedOnce) { selectedOnce = true; btn.click(); }
      return false;
    }
    function poll() {
      if (Date.now() >= deadline) { resolve({ clicked: false, reason: "no goal button" }); return; }
      if (select()) {
        const btn = Array.from(document.querySelectorAll('button, [role="button"]'))
          .find(b => GOAL.test(textOf(b) || b.getAttribute("aria-label") || ""));
        if (btn && !btn.disabled && btn.getAttribute("aria-disabled") !== "true") {
          btn.click();
          resolve({ clicked: true });
          return;
        }
        if (btn) { resolve({ clicked: false, reason: "goal button disabled" }); return; }
      }
      setTimeout(poll, 400);
    }
    poll();
  });
}

// The generalized press behind the Redeem button: selects the value (when
// the item has one), checks the page's own price still matches what the
// confirm showed, and presses ONLY an enabled "Redeem now". Bing's final
// confirm, address and e-mail steps are left to the user. Resolves
// { clicked, reason }; a refusal is a normal outcome, not an error.
export function pressRedeemNow(label, expectPts, timeoutMs) {
  return new Promise(resolve => {
    const deadline = Date.now() + Math.max(2000, Number(timeoutMs) || 12000);
    const textOf = el => (el.textContent || "").replace(/\s+/g, " ").trim();
    const REDEEM = /redeem now|^redeem$|استرد/i;
    const wanted = String(label || "").trim().toLowerCase();
    const expect = Number(expectPts) > 0 ? Number(expectPts) : 0;
    let selectedOnce = false;
    let stalledSince = 0;

    const restocking = () => Array.from(document.querySelectorAll("p")).some(p => {
      const cls = typeof p.className === "string" ? p.className : "";
      return cls.includes("statusDangerTint") || /restocking|back soon|out of stock|sold out|نفد/i.test(p.textContent || "");
    });
    function select() {
      if (!wanted) return true;
      const btn = Array.from(document.querySelectorAll("button[aria-pressed]"))
        .find(b => textOf(b).toLowerCase() === wanted);
      if (!btn) return true;
      if (btn.getAttribute("aria-pressed") === "true") return true;
      if (!selectedOnce) { selectedOnce = true; btn.click(); }
      return false;
    }
    // The shown price must still be the confirmed one: any "<n> pts" on the
    // page equal to it counts. A mismatch refuses instead of pressing.
    function priceOk() {
      if (!expect) return true;
      const main = document.querySelector("main") || document.body;
      const txt = (main.innerText || "")
        .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
        .replace(/[\u06f0-\u06f9]/g, d => String(d.charCodeAt(0) - 0x06f0));
      const re = /(\d[\d,.\u066c\u066b]*)\s*(?:pts?|points?|نقطة|نقاط)(?![a-z])/gi;
      let m;
      while ((m = re.exec(txt))) if (Number(m[1].replace(/[^\d]/g, "")) === expect) return true;
      return false;
    }
    function any() {
      return Array.from(document.querySelectorAll('button, [role="button"], input[type="submit"]'))
        .find(b => REDEEM.test(textOf(b) || b.getAttribute("aria-label") || b.value || "")) || null;
    }
    function poll() {
      if (Date.now() >= deadline) {
        const main = document.querySelector("main") || document.body;
        console.warn("Redeem page markup (report to dev):", main ? main.outerHTML.slice(0, 1500) : "");
        resolve({ clicked: false, reason: "timed out" });
        return;
      }
      if (select()) {
        const btn = any();
        if (btn) {
          const disabled = btn.disabled || btn.getAttribute("aria-disabled") === "true";
          if (!disabled) {
            if (!priceOk()) { resolve({ clicked: false, reason: "price on the page differs from the confirmed price" }); return; }
            btn.click();
            resolve({ clicked: true });
            return;
          }
          if (!stalledSince) stalledSince = Date.now();
          if (Date.now() - stalledSince > 2500) {
            resolve({ clicked: false, reason: restocking() ? "sold out" : "not enough points" });
            return;
          }
        }
      }
      setTimeout(poll, 400);
    }
    poll();
  });
}
