# Contributing

Thanks for your interest in Hebrew AI Translator for Safari! Issues and pull requests in English or Russian are welcome.

## Reporting bugs
Open an [issue](https://github.com/PhilSavranski/hebrew-ai-translator-safari/issues/new/choose) using the **Bug report** template. Please include:
- macOS and Safari versions;
- AI provider and model;
- a link to the page (if public) and what went wrong.

**Never paste your API key** into issues, screenshots or logs.

## Suggesting features
Use the **Feature request** template and describe the problem you want to solve.

## Development
The extension is plain JavaScript (Manifest V3) inside an Xcode project; Xcode is required.
1. Fork and clone the repository.
2. Open `Hebrew AI Translator/Hebrew AI Translator.xcodeproj`, choose your team in **Signing & Capabilities** and click **Run**.
3. In Safari enable **Develop → Allow Unsigned Extensions**, then turn the extension on in **Safari → Settings → Extensions**.
4. After changing files in `extension/`, run the app again from Xcode and reload the page.

Code layout:
- `extension/background.js` — AI provider calls and translation cache
- `extension/content.js` — finding Hebrew text on the page, replacing and restoring it
- `extension/popup.*`, `extension/options.*` — UI
- `extension/_locales/en`, `extension/_locales/ru` — UI strings (add any new string to **both** files)

## Pull requests
- Keep each PR focused on one change.
- Test on at least one Hebrew website with the provider you changed.
- Do not request new browser permissions unless they are essential — explain why in the PR.
- By contributing you agree that your code is released under the [MIT License](LICENSE).
