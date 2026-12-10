// Подставляет переводы из _locales в элементы с data-i18n / data-i18n-html.
const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;
document.documentElement.lang = chrome.i18n.getUILanguage();
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll("[data-i18n-html]")) el.innerHTML = t(el.dataset.i18nHtml);
