// Content script: поиск текста на иврите, перевод, переключение оригинал/перевод.
(() => {
  if (window.__heTranslator) return;
  window.__heTranslator = true;

  const t = (k, subs) => chrome.i18n.getMessage(k, subs) || k;
  const HE = /[֐-׿]/;
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA", "SVG", "IFRAME", "CANVAS"]);
  const ATTRS = ["placeholder", "title", "alt", "aria-label"];
  const BATCH = 40, PARALLEL = 3;

  // Оригиналы: Text-узел -> исходная строка; элемент -> {attr: исходное значение}
  const origText = new Map();
  const origAttr = new Map();
  const transText = new Map();
  const transAttr = new Map();
  const origDir = new Map();

  let active = false;        // режим перевода включён
  let showingOriginal = false;
  let observer = null;
  let pending = new Set();
  let flushTimer = null;
  let badge = null;

  // ---------- Сбор ----------
  function isSkippable(el) {
    for (let e = el; e; e = e.parentElement) {
      if (SKIP.has(e.tagName) || e.isContentEditable || e.getAttribute?.("translate") === "no") return true;
    }
    return false;
  }

  function collect(root) {
    const items = [];
    const rootEl = root.nodeType === 1 ? root : root.parentElement;
    if (!rootEl || isSkippable(rootEl)) return items;
    if (root.nodeType === 3) {
      if (HE.test(root.nodeValue) && !origText.has(root)) items.push({ node: root });
      return items;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!HE.test(n.nodeValue) || origText.has(n) || transText.get(n) === n.nodeValue) return NodeFilter.FILTER_REJECT;
        return isSkippable(n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) items.push({ node: walker.currentNode });
    const els = [rootEl, ...rootEl.querySelectorAll("[placeholder],[title],[alt],[aria-label]")];
    for (const el of els) for (const a of ATTRS) {
      const v = el.getAttribute?.(a);
      if (v && HE.test(v) && !origAttr.get(el)?.[a]) items.push({ el, attr: a });
    }
    return items;
  }

  function inViewport(item) {
    const el = item.el || item.node.parentElement;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.bottom > -200 && r.top < innerHeight + 400;
  }

  // ---------- Перевод ----------
  function sendTranslate(texts) {
    return new Promise((resolve, reject) =>
      chrome.runtime.sendMessage({ type: "translate", texts }, r => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        r?.ok ? resolve(r.result) : reject(new Error(r?.error || t("errGeneric")));
      })
    );
  }

  function apply(item, translated) {
    if (item.node) {
      if (!origText.has(item.node)) origText.set(item.node, item.node.nodeValue);
      // сохраняем пробелы по краям
      const o = origText.get(item.node);
      const lead = o.match(/^\s*/)[0], trail = o.match(/\s*$/)[0];
      const t = lead + translated.trim() + trail;
      transText.set(item.node, t);
      if (!showingOriginal) item.node.nodeValue = t;
      fixDir(item.node.parentElement);
    } else {
      const o = origAttr.get(item.el) || {};
      if (!o[item.attr]) o[item.attr] = item.el.getAttribute(item.attr);
      origAttr.set(item.el, o);
      const tr = transAttr.get(item.el) || {};
      tr[item.attr] = translated;
      transAttr.set(item.el, tr);
      if (!showingOriginal) item.el.setAttribute(item.attr, translated);
    }
  }

  function fixDir(el) {
    // переводим RTL-блоки в LTR, чтобы русский/английский не "зеркалился"
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e.getAttribute("dir") === "rtl" && !origDir.has(e)) {
        origDir.set(e, "rtl");
        if (!showingOriginal) e.setAttribute("dir", "ltr");
      }
    }
    const html = document.documentElement;
    if (html.getAttribute("dir") === "rtl" && !origDir.has(html)) {
      origDir.set(html, "rtl");
      if (!showingOriginal) html.setAttribute("dir", "ltr");
    }
  }

  function sourceOf(item) {
    return item.node ? item.node.nodeValue.trim() : item.el.getAttribute(item.attr);
  }

  let inFlight = 0, done = 0, total = 0, lastError = null;
  async function translateItems(items) {
    // видимое — первым
    items.sort((a, b) => inViewport(b) - inViewport(a));
    // дедупликация одинаковых строк
    const groups = new Map();
    for (const it of items) {
      const s = sourceOf(it);
      if (!s) continue;
      (groups.get(s) || groups.set(s, []).get(s)).push(it);
    }
    const uniq = [...groups.keys()];
    const batches = [];
    for (let i = 0; i < uniq.length; i += BATCH) batches.push(uniq.slice(i, i + BATCH));
    total += batches.length;
    updateBadge();

    let idx = 0;
    const worker = async () => {
      while (idx < batches.length) {
        const b = batches[idx++];
        inFlight++;
        try {
          const res = await sendTranslate(b);
          observer?.disconnect();
          b.forEach((src, j) => groups.get(src).forEach(it => apply(it, res[j])));
          startObserver();
        } catch (e) {
          lastError = e.message;
          console.warn("[HE translator]", e);
        } finally {
          inFlight--; done++; updateBadge();
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  }

  // ---------- Динамический контент ----------
  function startObserver() {
    if (!active) return;
    observer ||= new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === "characterData") {
          const n = m.target;
          if (transText.get(n) === n.nodeValue) continue;
          origText.delete(n);
          pending.add(n);
        } else if (m.type === "attributes") {
          pending.add(m.target);
        } else m.addedNodes.forEach(n => pending.add(n));
      }
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, 400);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function flush() {
    if (showingOriginal) return;
    const items = [];
    for (const n of pending) if (n.isConnected) items.push(...collect(n));
    pending.clear();
    if (items.length) translateItems(items);
  }

  // ---------- Переключение ----------
  function showOriginal(flag) {
    showingOriginal = flag;
    observer?.disconnect();
    for (const [n, o] of origText) if (n.isConnected) n.nodeValue = flag ? o : transText.get(n) ?? o;
    for (const [el, o] of origAttr) {
      const t = transAttr.get(el) || {};
      for (const a in o) el.setAttribute(a, flag ? o[a] : t[a] ?? o[a]);
    }
    for (const [el, d] of origDir) el.setAttribute("dir", flag ? d : "ltr");
    if (!flag) startObserver();
    updateBadge();
  }

  async function start() {
    hidePrompt();
    if (active) { if (showingOriginal) showOriginal(false); return; }
    active = true;
    showingOriginal = false;
    startObserver();
    await translateItems(collect(document.body));
  }

  // ---------- Плашка статуса ----------
  function updateBadge() {
    if (!active) return;
    if (!badge) {
      badge = document.createElement("div");
      badge.setAttribute("translate", "no");
      badge.style.cssText = "position:fixed;bottom:16px;right:16px;z-index:2147483647;background:#1f2937;color:#fff;font:13px system-ui;padding:8px 12px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer;direction:ltr;user-select:none";
      badge.title = t("badgeTitle");
      badge.onclick = () => showOriginal(!showingOriginal);
      document.documentElement.appendChild(badge);
    }
    const busy = done < total;
    badge.textContent = showingOriginal
      ? "עב " + t("badgeOriginal")
      : busy ? t("badgeProgress", [String(done), String(total)])
      : lastError ? `⚠️ ${lastError.slice(0, 80)}` : t("badgeDone");
  }

  // ---------- Сообщения ----------
  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (msg.type === "start") start();
    else if (msg.type === "toggle") active ? showOriginal(!showingOriginal) : start();
    else if (msg.type === "showOriginal") active && showOriginal(true);
    else if (msg.type === "status") {
      sendResponse({ active, showingOriginal, hasHebrew: hebrewRatio() > 0.05, done, total, lastError });
    }
  });

  function hebrewRatio() {
    const t = (document.body?.innerText || "").slice(0, 5000);
    const letters = t.match(/\p{L}/gu)?.length || 1;
    return (t.match(/[א-ת]/g)?.length || 0) / letters;
  }

  // ---------- Предложение перевести ----------
  let promptBar = null;
  function hidePrompt() { promptBar?.remove(); promptBar = null; }
  function setRule(rule) { chrome.runtime.sendMessage({ type: "setSiteRule", host: location.hostname, rule }); }
  function showPrompt() {
    if (promptBar) return;
    promptBar = document.createElement("div");
    promptBar.setAttribute("translate", "no");
    promptBar.setAttribute("role", "dialog");
    promptBar.style.cssText = "position:fixed;top:12px;right:12px;z-index:2147483647;background:#1f2937;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.35);direction:ltr;text-align:left;display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:480px";
    const text = document.createElement("span");
    text.textContent = t("promptText");
    text.style.cssText = "flex-basis:100%";
    promptBar.append(text);
    const button = (label, primary, fn) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = "all:unset;cursor:pointer;padding:4px 10px;border-radius:6px;font:13px system-ui,sans-serif;" +
        (primary ? "background:#2563eb;color:#fff" : "background:#374151;color:#e5e7eb");
      b.onclick = () => { hidePrompt(); fn(); };
      promptBar.append(b);
    };
    button(t("promptTranslate"), true, start);
    button(t("promptAlways"), false, () => { setRule("always"); start(); });
    button(t("promptNever"), false, () => setRule("never"));
    button("✕", false, () => {});
    document.documentElement.appendChild(promptBar);
  }

  // ---------- Автоматический режим ----------
  // Срабатывает только когда скрипт зарегистрирован на всех сайтах (пользователь дал доступ),
  // а не когда его внедрили по клику на иконку.
  if (!window.__heOnDemand) {
    chrome.runtime.sendMessage({ type: "getSettings" }, s => {
      if (chrome.runtime.lastError || !s) return;
      const rule = s.siteRules?.[location.hostname];
      if (rule === "never") return;
      if (rule === "always") return start();
      if (s.mode === "manual" || hebrewRatio() <= 0.2) return;
      s.mode === "auto" ? start() : showPrompt();
    });
  }
})();
