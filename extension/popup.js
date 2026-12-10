const $ = id => document.getElementById(id);

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = (() => { try { return new URL(tab.url).hostname; } catch { return ""; } })();
  const s = await chrome.runtime.sendMessage({ type: "getSettings" });

  $("targetLang").value = s.targetLang;
  $("mode").value = s.mode;
  $("siteRule").value = s.siteRules?.[host] || "";
  $("siteRow").hidden = s.mode === "manual";
  $("provider").textContent = { claude: "Claude", openai: "ChatGPT", gemini: "Gemini" }[s.provider] || "Claude";
  const key = s[(s.provider || "claude") + "Key"];

  // Открытие окна расширения даёт временный доступ к вкладке — внедряем скрипт, если его ещё нет.
  // Если инъекция не удалась, скрипт мог уже загрузиться из манифеста — всё равно спрашиваем статус.
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => { window.__heOnDemand = true; } });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  } catch {}

  const send = msg => chrome.tabs.sendMessage(tab.id, msg).catch(() => null);
  const st = await send({ type: "status" });
  $("status").textContent = !key ? t("statusNoKey")
    : !st ? t("statusUnavailable")
    : st.active ? (st.showingOriginal ? t("statusOriginal") : t("statusProgress", [String(st.done), String(st.total)]))
    : st.hasHebrew ? t("statusHebrewFound") : t("statusNoHebrew");
  $("translate").disabled = $("toggle").disabled = !st;

  $("translate").onclick = () => { send({ type: "start" }); window.close(); };
  $("toggle").onclick = () => { send({ type: "toggle" }); window.close(); };
  $("openOptions").onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
  $("targetLang").onchange = e => chrome.storage.local.set({ targetLang: e.target.value });

  // В Safari доступ к сайтам выдаёт пользователь в настройках Safari — здесь только сохраняем режим.
  $("mode").onchange = e => {
    chrome.storage.local.set({ mode: e.target.value });
    $("siteRow").hidden = e.target.value === "manual";
  };

  $("siteRule").onchange = e =>
    chrome.runtime.sendMessage({ type: "setSiteRule", host, rule: e.target.value });
})();
