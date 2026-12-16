# AI Reading

Read a PDF or Markdown file in Obsidian and keep a local record of every reading session. You can save an excerpt without a model, follow a page link back to the source, or resume a paper from your library. Optional AI tools translate passages, discuss evidence and prepare a note for review.

[中文使用指南](README.zh-CN.md) · [Community listing](https://community.obsidian.md/plugins/ai-reading) · [Releases](https://github.com/XiaoYi-Wei/ai-reading/releases)

The interface and study prompts are in Chinese. Requires Obsidian Desktop 1.11.4 or newer.

## Installation

Search for **AI Reading** in Community plugins once the directory review passes. To install manually, download the three files named `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/XiaoYi-Wei/ai-reading/releases/latest). Put them together in `.obsidian/plugins/ai-reading/` inside your vault. Restart Obsidian and enable AI Reading. Preserve your existing `data.json` when upgrading.

## First session

1. Select the book icon in the ribbon to open the library. You can start with an empty vault and no model or account.
2. Drop a PDF into the library and confirm the copy. Missing folders are created on demand. To try the workflow without a PDF, choose **创建试读示例**. This creates a fictional example in your notes folder.
3. If you already have a collection, choose **使用已有目录** and enter vault-relative paths for notes and PDFs. Only direct children are listed. Changing a folder setting does not move files. Linked documents and previous sessions remain available. Hidden folders and directories named 个人记录 or 日记 are excluded.
4. Select a passage and choose **摘录** to save it. Open **文献记录** to see your record. Reopening the paper through AI Reading appends a new session, even if you ask no questions.

A session can append to an existing linked note or to a Markdown file read inside the notes folder. The plugin keeps edits to earlier entries. For other sources it normally creates a separate note. The default folders are `文献库/笔记` for notes and `文献库/PDF` for PDFs.

## Optional AI tools

Under **模型与 API**, configure a Chat Completions endpoint, select or enter a model ID, and save. Choose separate models for selected text, full translation, discussion and note synthesis under **模型分工**. Use **阅读与归档** to change the language, paths or automatic selection behavior.

The [reading-library skill](skills/reading-library/SKILL.md) ships inside the plugin. The build embeds the folder defaults, sample and task instructions. Local code manages folders and notes. No external skill manager is required.

Use PDFs with a text layer. Scanned pages have no OCR support. Columns and formulas can be extracted out of order. Check quotations, model output and page references before appending a summary.

## Privacy and services

From 0.5.2, requests to `https://api.openai.com` use the Obsidian window's network connection and follow the system proxy. If loading models times out, check connectivity and your proxy before replacing the key. Other providers and local endpoints still use Node.js networking.

- Reading and notes are free and need no account. The plugin reads the external PDF you choose or drop to copy it into your vault. It has no telemetry.
- Optional requests go to the endpoint you configure, such as DeepSeek, OpenAI, Qwen or a compatible local server. Third-party accounts, API keys and charges may apply. Fetching models contacts that service. Testing a connection sends a short prompt.
- With a model enabled, selecting text sends it for translation by default. You can switch to manual translation. Discussion sends your question, excerpts and up to four recent exchanges, even when you switch providers. Full translation and synthesis send all extractable text, sometimes in multiple requests. Synthesis also sends selected items and thoughts.
- API keys use Obsidian secret storage. Reading data, translations and conversations are stored in plugin data. Completed discussions, excerpts and selection translations are also saved as plain text in Markdown, including exchanges you have not selected for synthesis. Notes and plugin data may sync with the vault.

## Development

Use Node.js 24. Run `npm ci`, `npm run build` and `npm test`. Run `npm run test:ui` with Chrome installed to exercise the offline demo. The build regenerates the skill module and writes the release files to `dist/ai-reading/`.

## License

[MIT](LICENSE) © 2026 Xiaoyi
