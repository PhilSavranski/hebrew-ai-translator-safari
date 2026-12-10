# Hebrew AI Translator for Safari

**English** · [Русский](#русский)

Safari (macOS) version of [Hebrew AI Translator](https://github.com/PhilSavranski/hebrew-ai-translator): translates Hebrew web pages into English or Russian with AI (Claude, ChatGPT, Gemini), with an instant toggle back to the original.

## Structure
- `extension/` — the web extension (shared logic with the Chromium version, adapted for Safari)
- `Hebrew AI Translator/` — Xcode project: a small macOS container app + the Safari Web Extension target

## Differences from the Chromium version
- Site access is controlled by Safari (Settings → Extensions), so there is no in-extension permission prompt.
- Shortcut: `Ctrl+Shift+T` (Option+T types a symbol on macOS).
- Translation cache is capped at 4,000 entries.

## Build and run locally
1. Open `Hebrew AI Translator/Hebrew AI Translator.xcodeproj` in Xcode.
2. Select your team in **Signing & Capabilities** (a free Apple ID works for local use), then **Run**.
3. Unsigned/locally signed builds: in Safari enable **Settings → Advanced → Show features for web developers**, then **Develop → Allow Unsigned Extensions** (resets when Safari restarts).
4. Enable the extension in **Safari → Settings → Extensions** and allow it on websites.

## License
MIT — see [LICENSE](LICENSE). Privacy: [PRIVACY.md](PRIVACY.md).

---

## Русский

Версия [Hebrew AI Translator](https://github.com/PhilSavranski/hebrew-ai-translator) для Safari на macOS: перевод страниц с иврита на русский или английский с помощью ИИ (Claude, ChatGPT, Gemini) и мгновенный возврат к оригиналу.

## Сборка и запуск
1. Открыть `Hebrew AI Translator/Hebrew AI Translator.xcodeproj` в Xcode.
2. В **Signing & Capabilities** выбрать свою команду (для локального запуска подойдёт бесплатный Apple ID), нажать **Run**.
3. Для неподписанных сборок: Safari → Настройки → Дополнения → «Показывать функции для веб-разработчиков», затем Разработка → «Разрешить неподписанные расширения» (сбрасывается при перезапуске Safari).
4. Включить расширение в Safari → Настройки → Расширения и разрешить его на сайтах.

Отличия от версии для Chromium: доступом к сайтам управляет Safari, горячая клавиша — `Ctrl+Shift+T`, кэш ограничен 4000 записями.
