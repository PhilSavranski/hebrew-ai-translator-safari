const $ = id => document.getElementById(id);
const FIELDS = ["provider", "claudeKey", "claudeModel", "geminiKey", "geminiModel", "openaiKey", "openaiModel"];

function showBoxes() {
  $("claudeBox").hidden = $("provider").value !== "claude";
  $("geminiBox").hidden = $("provider").value !== "gemini";
  $("openaiBox").hidden = $("provider").value !== "openai";
}

(async () => {
  const s = await chrome.runtime.sendMessage({ type: "getSettings" });
  for (const f of FIELDS) $(f).value = s[f] ?? "";
  showBoxes();
  for (const f of FIELDS) $(f).addEventListener("change", () => {
    chrome.storage.local.set({ [f]: $(f).value.trim() });
    showBoxes();
    $("msg").textContent = t("msgSaved");
  });

  $("test").onclick = async () => {
    for (const f of FIELDS) await chrome.storage.local.set({ [f]: $(f).value.trim() });
    $("msg").textContent = t("msgTesting");
    const probe = "שלום עולם " + Date.now() % 1000; // уникально, чтобы не попасть в кэш
    const r = await chrome.runtime.sendMessage({ type: "translate", texts: [probe] });
    $("msg").textContent = r.ok ? t("msgWorks", [probe, r.result[0]]) : `✗ ${r.error}`;
  };

  $("clearCache").onclick = async () => {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter(k => k.startsWith("c_") || k === "cacheIndex"));
    $("msg").textContent = t("msgCacheCleared");
  };
})();
