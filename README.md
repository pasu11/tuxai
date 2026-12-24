# TuxAI

TuxAI is an open-source AI assistant browser extension for Chrome, Vivaldi, and Firefox.

It provides:

- A sidebar chat interface with streaming responses, Markdown rendering, and collapsible reasoning output
- Local LLM server support (Ollama, kobold.cpp, llama.cpp, or any OpenAI-compatible server)
- Cloud API support (DeepSeek, OpenAI, Anthropic Claude, Google Gemini, Mistral, Cohere, plus custom OpenAI-compatible providers)
- Plain text selection that automatically sends selected text to the sidebar
- A configurable quick-select shortcut that opens a floating popup with tool buttons, and can write a tool's result back over the original selection when that selection was inside an editable field
- Right-click context menu for running tools on selected text
- Reusable tools (system-prompt presets) with built-in defaults and full create/edit/delete support
- Text-to-speech (read assistant replies aloud, in the sidebar or the page popup)
- Opt-in web search with cited sources (globe button, off by default; DuckDuckGo with a Bing fallback, OpenAI can use its built-in search)
- Chat history (previous sessions are saved locally and can be reopened or deleted)
- File and image attachments
- Backup/restore of all settings (including API keys, models, tools, and chat history) as a JSON file
- Bilingual UI (English / 中文)
- Light/dark theme, adjustable text size, interface scale, and context size

![TuxAI sidebar: chat with selected text and Chinese tool buttons, cloud and local server settings, UI display options, built-in text-to-speech and web search, per-tool models, backup/restore, and the quick-select translation popup on a Wikipedia page](https://raw.githubusercontent.com/pasu11/tuxai/main/screenshots/02.jpg)

## Requirements

- Chrome, Chromium, Vivaldi, Edge, or another Chromium browser
- Firefox 140+ (for the Firefox build; required for Firefox's built-in data-collection consent)
- For local-server mode: a running LLM server such as Ollama, kobold.cpp, llama.cpp, or another OpenAI-compatible server
- For cloud mode: an API key for one of the supported providers or another OpenAI-compatible cloud endpoint
- For text-to-speech: an OpenAI-compatible speech endpoint (for example OpenAI with `gpt-4o-mini-tts`)

## Install

### Chrome / Vivaldi / Chromium

#### Option A: Load the built folder

1. Open `dist/chrome` from this project.
2. Open the extension page:
   - Chrome: `chrome://extensions`
   - Vivaldi: `vivaldi://extensions`
3. Enable **Developer mode** (top right).
4. Click **Load unpacked**.
5. Select the `dist/chrome` folder.

#### Option B: Load the source folder directly

The project root itself is also a valid Chrome/Vivaldi MV3 extension:

1. Open the extension page.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the project root folder:
   ```
   /path/to/tuxai
   ```

### Firefox

1. Open `dist/firefox` after building (or use the included build output).
2. In Firefox open:
   ```
   about:debugging#/runtime/this-firefox
   ```
3. Click **Load Temporary Add-on**.
4. Select `dist/firefox/manifest.json`.

To create a permanent installable `.xpi`, you can package the `dist/firefox` folder with `web-ext`:

```bash
cd dist/firefox
web-ext build
```

You can also build an installable `.crx` / `.xpi` in one step from the repo:

```bash
npm run package
```

This writes `dist/tuxai.crx` and `dist/tuxai.xpi`.

#### Live-reload while developing

[`web-ext`](https://extensionworkshop.com/documentation/develop/getting-started-with-web-ext/)
loads the extension as a temporary add-on (no signing needed) and reloads it
whenever the built files change. The repo ships a helper:

```bash
npm run dev:firefox              # opens Firefox, loads dist/firefox
HEADLESS=1 npm run dev:firefox   # no window
URL=https://example.com npm run dev:firefox
```

It prefers Playwright's Firefox when present, otherwise the `firefox` on your
`PATH`. To use a specific binary:

```bash
FIREFOX=/path/to/firefox npm run dev:firefox
```

If `web-ext` is missing:

```bash
npm install -g --prefix "$HOME/.local" web-ext
```

> Note: Playwright's Firefox **cannot** sideload unsigned extensions (its
> signature requirement is compiled in), so `web-ext run` is the reliable way
> to load the real extension. For automated UI checks of the sidebar/popup in
> Firefox you can serve the `*_harness.html` pages and drive them with
> Playwright's Firefox (`playwright install firefox`).

#### Firefox smoke test

The repo includes a Playwright-Firefox smoke test for the sidebar and the page
popup:

```bash
npm run test:firefox
```

It serves the source over HTTP with a stubbed browser API, checks that the
sidebar boots (tabs, i18n, TTS providers/voices) and that the Alt+select popup
appears with a speaker button, and fails on any page JS error. Use
`FIREFOX_PORT=9000` to change the port, or `FIREFOX_HEADED=1` to watch it run
(needs a display).

#### Persistent Playwright Firefox profile

`pwff` (the Firefox variant of `pw`) supports a persistent profile so storage
and logins survive between runs:

```bash
pwff eval "https://example.com" '() => document.cookie' --profile /tmp/ffprof
PW_PROFILE=/tmp/ffprof pwff shot "https://example.com" /tmp/x.png
```

## Build from source

```bash
# Build both Chrome and Firefox packages
node scripts/build.mjs

# Build only Chrome/Vivaldi
node scripts/build.mjs --chrome

# Build only Firefox
node scripts/build.mjs --firefox
```

The generated packages are written to:

```
dist/chrome/
dist/firefox/
```

Or use npm:

```bash
npm run build
npm run build:chrome
npm run build:firefox
```

## Usage

Open the TuxAI sidebar, then click the settings (gear) icon in the header. Settings are organized into six tabs: **Cloud Server**, **Local Server**, **UI**, **Sound**, **Tools**, and **Misc**.

### 1. Choose a connection

#### Local Server mode

1. Open the **Local Server** tab.
2. Choose a backend:
   - **Ollama**
   - **kobold.cpp**
   - **llama.cpp**
   - **Other** (OpenAI-compatible server)
3. Enter the endpoint URL, or use the default shown for the selected backend.
4. Click **Fetch** to load available models, or add a custom model with the **+** button.
5. Enable/disable models in the model manager; the selected model appears in the composer dropdown.

#### Cloud API mode

1. Open the **Cloud Server** tab.
2. Select a provider:
   - **DeepSeek**
   - **OpenAI**
   - **Anthropic Claude**
   - **Google Gemini**
   - **Mistral**
   - **Cohere**
   - Any custom provider you add with the **+** button (name + OpenAI-compatible URL)
3. Enter the API URL and API key.
4. Fetch the model list or add models manually.
5. Pick the model from the composer dropdown.

API keys are stored only in the extension's local browser storage. Each provider keeps its own URL, key, and model selection.

### 2. Chat normally

- Type a message in the sidebar and press **Enter** (or click send). Use **Shift+Enter** for a new line.
- The input box grows to show at least three lines (up to 140px). Drag its top edge to set a height manually (kept across reloads); double-click that edge to go back to the automatic height. The new-tab and send buttons sit beside the input box, and chat pills share the row above it.
- Attach images, text/code files, or documents (DOCX, XLSX, PPTX, ODT, ODS, ODP) with the **attach** (paperclip) button. The file picker offers a **Supported File Types** filter plus the browser's **All Files** option so you can still pick anything; text is extracted in the browser before sending. Supported types are detected by MIME type, extension, or content for unknown text files.
- Responses stream in; Markdown is rendered live, and reasoning output is shown in a collapsible box when the model provides it.
- While a reply streams, the chat auto-scrolls until the top of the reply (model label included) is pinned at the top of the view. It then stops so you can read from the beginning; click the floating **↓** button to jump to the newest text and follow the rest of the stream. Scrolling up pauses auto-scroll.
- Click the copy icon under any message to copy its full text.
- Click the speaker icon under an assistant message to read it aloud (see [Text-to-speech](#8-text-to-speech)).
- Use the **+** button to start a new chat, and the **history** button to toggle the previous-sessions panel (click it again, press **Back**, or press **Esc** to return to the chat). Chat sessions are saved in local browser storage.
- Press **Ctrl+F** (or **Cmd+F** on macOS) — or click the **magnifier** in the header — to open a find bar over the chat. It searches the active chat tab only (other tabs and old sessions are not searched), shows `current/total` matches, highlights every hit, and jumps to a match with the **↑ / ↓** buttons, **Enter / Shift+Enter**, **F3**, or **Ctrl+G**. **Esc** closes the bar and returns focus to the message box. Each jump centres the highlighted words themselves (not the whole message) in the chat area, below the find bar, so a hit inside a long reply is never hidden under it.

### 3. Send selected text to the sidebar

1. Select any text on a webpage normally, without holding a modifier key.
2. The selected text is delivered to the TuxAI sidebar (open the sidebar if it is not already open).
3. The selected text appears in the **"From your selected text"** card.
4. Click one of the tool buttons to run an action on that text, or type a follow-up question.

### 4. Use the floating quick popup

By default, holding **Alt** while selecting text opens a small popup:

1. Select text while holding **Alt** (or another configured shortcut).
2. The TuxAI popup appears.
3. Click a tool, for example **translate** or **summarize**.
4. The result is shown directly in the popup, which opens below the selection (and flips above it when there is not enough room) so it does not cover the text. The popup can be dragged by its title bar, and the result can be selected and copied. When the text was selected inside an editable field (a text box, textarea, or contenteditable area), an extra **replace** icon applies the result over the original selection. For plain text boxes and textareas the same icon then restores the original text; rich-text editors only get the replace action because their internal selection cannot be restored reliably. When the tool output is identical to the selected text (ignoring surrounding whitespace and line endings), the popup shows a blue info notice that nothing needs to change and the replace icon is omitted. Once the source has been replaced the action is spent: for text boxes the icon becomes **restore** (and returns to replace after restoring), while for rich-text editors it greys out and stops responding so the stale source is never applied twice.

You can change the shortcut (Alt, Ctrl, Shift, and combinations) or disable the popup under:

```
Settings → UI → Popup shortcut
```

The same two shortcuts work inside the sidebar chat log: select text in a message (user or assistant) and hold the modifier to open the tool list, or use the **Quick tool shortcut** to run one tool directly. Selections made in the sidebar never fill the **"From your selected text"** card — that card stays reserved for text picked on a webpage.

### 5. Use the right-click menu

1. Select text on a page.
2. Right-click it.
3. Choose **TuxAI**.
4. Select a tool.

The selected text is sent to the sidebar and the tool runs there.

### 6. Manage tools

Open:

```
Settings → Tools
```

- Create new tools with a name and system prompt.
- Pick a **model** for each tool. By default a tool uses the model selected in the chat window; choose another fetched model to always use it for that tool (for example, translate with a different provider than you chat with).
- Edit existing tools.
- Delete tools.
- Reorder tools with the **chevron up / down** icons that appear to the right of the tool list while it is open. The order is applied everywhere the tool buttons appear: the selection panel, the floating quick popup, and the right-click menu. **Reset defaults** clears the custom order too.
- Reset to the default tools:
  - **translate** → `translate to english`
  - **summarize** → `summarize`
  - **fix grammar** → correct grammar, spelling, punctuation, and word usage without rewriting
  - **improve sentences** → improve clarity, flow, and naturalness without changing the meaning

Tools are applied to selected text through the selection panel, the floating quick popup, and the right-click menu.

### 7. Web search

TuxAI can give the model a `web_search` tool. The **globe button next to the model picker** above the chat turns it on or off; it is **off by default** (red icon) and turns blue when enabled, so nothing changes until you enable it. Once on, the model decides on its own when it needs the web (current events, prices, versions, dates, or facts it is unsure about) — you do not have to ask it to search. Searches run entirely in your browser and no API key is required.

Open:

```
Settings → Built-in
```

- **Also read the top result pages...** — when enabled, page content is included in the context for a better answer (default on). With DeepSeek's own search this is returned by the search API in the same request; with the keyless engines the top three result pages are fetched.
- **Use OpenAI's built-in web search...** — for the OpenAI provider only, TuxAI first uses OpenAI's server-side web search (Responses API); if the model or account does not support it, it automatically falls back to the local tool loop.
- **Use DeepSeek's own Search API...** — for the DeepSeek provider only (on by default), TuxAI calls `POST https://api.deepseek.com/v1/tools/search` with your existing DeepSeek API key. The search runs on DeepSeek's in-house engine and returns titles, URLs, snippets and page summaries/content, so the extension does not fetch search pages from the browser. DeepSeek bills this per successful request (US$0.75 per 1,000 searches as of October 2026; failed and empty searches are not billed); turn the option off to use the keyless engines instead.

Search calls the DuckDuckGo HTML endpoint; when DuckDuckGo answers with a bot challenge or is unreachable (which happens on some networks), TuxAI retries automatically with Bing. Bing is queried through both `www.bing.com` and `cn.bing.com` (the Chinese host keeps working where the main one is blocked), using its RSS output first and the HTML page second. If a browser or blocker rejects the extension's own request (Vivaldi's tracker blocker does this for `bing.com`), TuxAI retries once in a temporary background tab and closes that tab as soon as the results are read; **Retry in a background tab…** in the same settings card turns this off. **Test search** in the same card runs a sample query and reports which engine answered, or the exact reason each engine failed. Results used in an answer are listed as clickable **Sources** under the reply and are kept with the chat history.

Web search works with OpenAI, DeepSeek, Mistral, custom OpenAI-compatible endpoints, and local OpenAI-compatible servers. Anthropic, Gemini, and Cohere keep their normal behavior. DeepSeek's `deepseek-reasoner` cannot call tools, so it is skipped automatically.

### 8. Text-to-speech

Open:

```
Settings → Built-in
```

- Choose a **TTS provider**. It is independent of the chat provider, so you can chat with one provider and speak with another. Leave it as **Same as chat provider** to reuse the chat connection, pick a cloud provider (for example OpenAI) to reuse that provider's stored key, choose **Local server** to reuse the Local Server tab URL, or add your own OpenAI-compatible endpoint with the **+** button.
- Switching provider restores that provider's remembered model/voice, re-fills its URL/key, and automatically fetches its **model** and **voice** lists. **Fetch** does the same on demand; **Use** applies the typed model. If a provider has no remembered model yet, the first fetched TTS model is selected automatically.
- Local and custom endpoints accept any model name (for example `kokoro`); their voices are fetched from `/v1/audio/voices` when the server provides it, otherwise you can type a voice. For OpenAI, a model that does not support text-to-speech shows **TTS not supported**.
- The **TTS API URL** and **TTS API key** fields show the effective endpoint for the current provider (local server URL, custom endpoint URL, or the cloud key). Edit them to override; per-provider edits are remembered, and derived values are refreshed every time you switch.
- The line below the voice picker shows the **active TTS model**. Pick a **Voice** and click **Test** to preview it.
- **Reset** clears the model, URL and voice for the current provider (the provider and the API key are kept).
- Click the speaker icon under an assistant message, or the speaker button in the quick popup, to read the text aloud. While it reads, the sidebar and the page popup show which model is speaking; click again to stop.

For example, chat with DeepSeek while speaking with OpenAI: set the TTS provider to **OpenAI**, the TTS model to `gpt-4o-mini-tts`, and choose a voice. To speak through a local OpenAI-compatible server such as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) on `http://localhost:5001`, choose **Local server**, click **Fetch**, and pick one of the fetched voices.

### 9. UI settings

Open:

```
Settings → UI
```

- **Theme**: use the theme button in the top-right corner to switch between light and dark mode.
- **Text size (px)**: default `14px`, range `10–24px`.
- **Context size**: history trimming budget (`4096`, `8192`, `16384`, `32768`).
- **Interface size**: scales the whole sidebar (80%–150%, default 100%).
- **Language**: Auto (follow browser), English, or 中文. Applies to the sidebar and the page popup.
- **Popup shortcut**: the modifier used to open the floating quick popup.

### 10. Backup and restore

Open:

```
Settings → Misc
```

- **Export settings backup** saves all settings — including API keys, models, tools, theme, selected-text preferences, and chat history — to a JSON file.
- **Import settings backup** restores a previously exported file and reloads the sidebar.

## Project structure

```
background.js              # Background service worker / event page
content/quickselect.js     # Page and sidebar selection + quick popup behavior
sidebar/sidebar.html       # Sidebar UI
sidebar/sidebar.css        # Sidebar styles
sidebar/sidebar.js         # Sidebar logic
lib/tools.js               # Shared tool definitions and storage helpers
lib/i18n.js                # English/Chinese UI strings
lib/markdown.js            # Small Markdown renderer
lib/websearch.js           # Keyless web search (DuckDuckGo + Bing fallback)
manifest.json              # Chrome/Vivaldi manifest
manifest.firefox.json      # Firefox manifest template
scripts/build.mjs          # Build script
scripts/package.mjs        # CRX/XPI packaging
scripts/run-firefox.sh     # web-ext live-reload helper
scripts/test-firefox.mjs   # Playwright-Firefox smoke test
Documents/                 # Bilingual developer/user documentation (ODT + Markdown)
dist/chrome                # Generated Chrome/Vivaldi package
dist/firefox               # Generated Firefox package
```

## Privacy

> **Important:** These privacy statements apply when you use TuxAI with **your own local server**. They **do not apply when you use cloud services** such as OpenAI or DeepSeek. If you connect to a cloud provider, your data is sent to that provider and their terms/privacy policy apply.

TuxAI has no central server and does not track, store telemetry, or use analytics.

See the full [PRIVACY.md](PRIVACY.md) for details.

- Local-server requests go directly to the LLM server you configure.
- Cloud requests go directly from your browser to the cloud provider you select.
- Web search is off by default. When you turn it on, it sends the query to DuckDuckGo, or Bing if DuckDuckGo blocks it, and fetches the top result pages directly from your browser. If the browser blocks the extension's own request, the query is retried in a temporary background tab that closes as soon as its results are read. No TuxAI server is involved.
- API keys are stored only in the extension's local browser storage.
- Chat sessions, settings, and attachments are stored in the extension's local browser storage, not in the cloud.

## Credits

This add-on was created with the help of **DeepSeek DeepCode** (AI-assisted development).

TuxAI is an independent open-source project.

## License

TuxAI is released into the public domain under **The Unlicense**.

You can use, modify, distribute, sell, or embed it for any purpose,
commercial or non-commercial, without limitation.

See the [LICENSE](LICENSE) file for details.
