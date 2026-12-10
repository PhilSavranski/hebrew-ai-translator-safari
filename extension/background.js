// Service worker: вызовы ИИ-провайдеров + кэш переводов.
const t = (k, subs) => chrome.i18n.getMessage(k, subs) || k;

const DEFAULTS = {
  provider: "claude",
  claudeKey: "",
  claudeModel: "claude-opus-5-5",
  geminiKey: "",
  geminiModel: "gemini-2.5-flash",
  openaiKey: "",
  openaiModel: "gpt-5-mini",
  targetLang: chrome.i18n.getUILanguage().toLowerCase().startsWith("ru") ? "ru" : "en",
  mode: "manual", // "manual" | "ask" | "auto"
  siteRules: {} // host -> "always" | "never"
};

async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

// ---------- Кэш (chrome.storage.local, ключ = язык + хэш текста) ----------
const memCache = new Map();
async function hash(s) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 20);
}
async function cacheGetMany(keys) {
  const out = {}, miss = [];
  for (const k of keys) memCache.has(k) ? (out[k] = memCache.get(k)) : miss.push(k);
  if (miss.length) {
    const got = await chrome.storage.local.get(miss.map(k => "c_" + k));
    for (const k of miss) if (got["c_" + k] != null) { out[k] = got["c_" + k]; memCache.set(k, out[k]); }
  }
  return out;
}
// Safari строже ограничивает хранилище — держим не больше CACHE_MAX записей, удаляя самые старые.
const CACHE_MAX = 4000, CACHE_TRIM = 1000;
async function cacheSetMany(obj) {
  const toStore = {};
  for (const [k, v] of Object.entries(obj)) { memCache.set(k, v); toStore["c_" + k] = v; }
  const { cacheIndex = [] } = await chrome.storage.local.get("cacheIndex");
  cacheIndex.push(...Object.keys(obj));
  let drop = [];
  if (cacheIndex.length > CACHE_MAX) drop = cacheIndex.splice(0, cacheIndex.length - CACHE_MAX + CACHE_TRIM);
  toStore.cacheIndex = cacheIndex;
  await chrome.storage.local.set(toStore);
  if (drop.length) {
    drop.forEach(k => memCache.delete(k));
    await chrome.storage.local.remove(drop.map(k => "c_" + k));
  }
}

// ---------- Промпт ----------
const LANG_NAMES = { ru: "Russian", en: "English" };
function systemPrompt(lang) {
  return `You are a professional Hebrew-to-${LANG_NAMES[lang]} translator for website content.
You receive a JSON array of text fragments from one web page (UI labels, menus, buttons, paragraphs).
Translate every fragment into natural ${LANG_NAMES[lang]}. Rules:
- Return exactly as many items as given, in the same order.
- Keep numbers, URLs, emails, brand names, and leading/trailing spaces and punctuation.
- Fragments that are not Hebrew: return them unchanged.
- Short UI labels: translate concisely, as a UI would.
Return only JSON: {"t": [ ...translations ]}.`;
}

// ---------- Провайдеры ----------
async function translateClaude(texts, s) {
  if (!s.claudeKey) throw new Error(t("errNoKey", ["Claude"]));
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": s.claudeKey,
      "anthropic-version": "2026-10-21",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: s.claudeModel,
      max_tokens: 16000,
      system: systemPrompt(s.targetLang),
      output_config: {
        effort: "low",
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            properties: { t: { type: "array", items: { type: "string" } } },
            required: ["t"],
            additionalProperties: false
          }
        }
      },
      messages: [{ role: "user", content: JSON.stringify(texts) }]
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Claude ${res.status}: ${data?.error?.message || t("errGeneric")}`);
  if (data.stop_reason === "refusal") throw new Error(t("errRefusal", ["Claude"]));
  const text = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("");
  return parseResult(text, texts.length);
}

async function translateGemini(texts, s) {
  if (!s.geminiKey) throw new Error(t("errNoKey", ["Gemini"]));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.geminiModel)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": s.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt(s.targetLang) }] },
      contents: [{ role: "user", parts: [{ text: JSON.stringify(texts) }] }],
      generationConfig: { responseMimeType: "application/json" }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data?.error?.message || t("errGeneric")}`);
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join("") || "";
  return parseResult(text, texts.length);
}

async function translateOpenAI(texts, s) {
  if (!s.openaiKey) throw new Error(t("errNoKey", ["OpenAI"]));
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${s.openaiKey}` },
    body: JSON.stringify({
      model: s.openaiModel,
      messages: [
        { role: "system", content: systemPrompt(s.targetLang) },
        { role: "user", content: JSON.stringify(texts) }
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "translations",
          strict: true,
          schema: {
            type: "object",
            properties: { t: { type: "array", items: { type: "string" } } },
            required: ["t"],
            additionalProperties: false
          }
        }
      }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${data?.error?.message || t("errGeneric")}`);
  const msg = data?.choices?.[0]?.message;
  if (msg?.refusal) throw new Error(t("errRefusal", ["ChatGPT"]));
  return parseResult(msg?.content || "", texts.length);
}

function parseResult(text, n) {
  let obj;
  try { obj = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error(t("errBadResponse"));
    obj = JSON.parse(m[0]);
  }
  const arr = Array.isArray(obj) ? obj : obj.t;
  if (!Array.isArray(arr) || arr.length !== n) throw new Error(t("errCount"));
  return arr.map(String);
}

// ---------- Главная функция ----------
async function translateBatch(texts) {
  const s = await getSettings();
  const keys = await Promise.all(texts.map(t => hash(s.targetLang + "|" + t)));
  const cached = await cacheGetMany(keys);
  const missIdx = keys.map((k, i) => (cached[k] == null ? i : -1)).filter(i => i >= 0);
  if (missIdx.length) {
    const fn = { claude: translateClaude, gemini: translateGemini, openai: translateOpenAI }[s.provider] || translateClaude;
    const out = await fn(missIdx.map(i => texts[i]), s);
    const toCache = {};
    missIdx.forEach((i, j) => { cached[keys[i]] = out[j]; toCache[keys[i]] = out[j]; });
    await cacheSetMany(toCache);
  }
  return keys.map(k => cached[k]);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "translate") {
    translateBatch(msg.texts)
      .then(result => sendResponse({ ok: true, result }))
      .catch(e => sendResponse({ ok: false, error: String(e.message || e) }));
    return true;
  }
  if (msg.type === "getSettings") { getSettings().then(sendResponse); return true; }
  if (msg.type === "setSiteRule") {
    chrome.storage.local.get("siteRules").then(({ siteRules = {} }) => {
      if (msg.rule) siteRules[msg.host] = msg.rule; else delete siteRules[msg.host];
      chrome.storage.local.set({ siteRules });
    });
  }
});

// ---------- Доступ к сайтам ----------
// В Safari доступом к сайтам управляет сам пользователь (Safari → Настройки → Расширения),
// поэтому content.js объявлен в манифесте; здесь нужна только инъекция по клику/горячей клавише.

async function injectInto(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, func: () => { window.__heOnDemand = true; } });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
}

chrome.commands.onCommand.addListener(async cmd => {
  if (cmd !== "toggle-original") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try { await injectInto(tab.id); } catch { return; } // горячая клавиша даёт activeTab
  chrome.tabs.sendMessage(tab.id, { type: "toggle" }).catch(() => {});
});
