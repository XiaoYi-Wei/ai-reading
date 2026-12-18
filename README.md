# AI Reading

**English** · [简体中文](README.zh-CN.md) &nbsp; | &nbsp; [Install in Obsidian](https://community.obsidian.md/plugins/ai-reading) · [Releases](https://github.com/XiaoYi-Wei/ai-reading/releases) · [Report an issue](https://github.com/XiaoYi-Wei/ai-reading/issues)

Read PDFs and Markdown in Obsidian and pick up where you left off. Each reading session creates a Markdown entry with a link back to the source, even if you never ask a question. Connect a model when you want to translate text, discuss a passage or draft a summary.

**Obsidian Desktop 1.11.4+** · **English by default** · **No account needed for offline reading**

![English library preview with six fictional papers, reading positions, search and filters](assets/library-en.png)

## Try it in an empty vault

1. Open **Settings → Community plugins → Browse**, search for **AI Reading**, then install and enable it.
2. Click the book icon in the ribbon and choose **Try a sample**. The plugin creates any missing folders and adds a short fictional article to your notes folder.
3. Select the last sentence and choose **Clip**. Open **History ↗** to see the saved entry.
4. Return to **Library → Continue reading** to reopen the article. A new entry appears in the same note.

Already have a library? Choose **Use existing folders** or open **Settings → Reading & notes**. Enter paths relative to your vault. The library lists files directly inside each folder and keeps links to previous sessions. It skips hidden folders and folders named `个人记录` or `日记`. Changing a path leaves existing files in place.

## Choose a language

Click **简体中文** at the top of the library or plugin settings to switch to Simplified Chinese. Click **English** to switch back. The choice applies to the interface, built-in example, discussion prompts and new notes. Your saved paths, provider settings and reading history stay in place.

Set the **Target language** for selection and full-text translation separately under **Reading & notes**. For example, you can keep an English interface and translate papers into Spanish.

<details>
<summary>Manual installation and upgrades</summary>

Download one package from the [latest release](https://github.com/XiaoYi-Wei/ai-reading/releases/latest).

| Package | Initial language | Default folders for a new library |
| --- | --- | --- |
| [ai-reading.zip](https://github.com/XiaoYi-Wei/ai-reading/releases/latest/download/ai-reading.zip) | English | `Reading Library/Notes` and `Reading Library/PDF` |
| [ai-reading-zh-CN.zip](https://github.com/XiaoYi-Wei/ai-reading/releases/latest/download/ai-reading-zh-CN.zip) | Simplified Chinese | `文献库/笔记` and `文献库/PDF` |

Extract the archive into `.obsidian/plugins/` inside your vault. Check that `ai-reading/` contains `main.js`, `manifest.json` and `styles.css`. Restart Obsidian and enable AI Reading. Both packages share the same plugin ID. Install only one and keep your existing `data.json` when upgrading. A saved language choice takes precedence over the package default.

</details>

## Organize papers with your own tags

**Manage tags** starts with the `topics`, `领域` and `tags` properties of notes in your configured library. Body hashtags and unrelated vault notes are excluded. An empty library has no preset topics. Add research interests now or let your vocabulary grow as you read.

- **Review suggestions.** Choose **Finish → Preview summary**. The model prioritizes existing names. Matches start checked and can be cleared. New suggestions start unchecked. Check each new tag you want and choose **Confirm and save**. Changing the destination resets the selection.
- **Tag offline.** Choose **Tags** beside the reading history link. Add a library tag or enter one yourself, then choose **Save tags**. Selected tags are added to the existing `领域` or `topics` property. New English notes use `topics`. Existing tags stay intact.
- **Manage your vocabulary.** Choose **Edit** to rename a tag, enter another existing name to merge, or override the automatic color. Hide and restore tags in use, or delete an unused interest. Choose **Save tags** to apply your changes. These rules affect the library and future recommendations without rewriting existing files.
- **Find a paper.** Click a tag to filter the library. Combine it with reading status. Opening a paper marks it **Reading**, **Finish** marks it **Read**, and saving an AI summary marks it **Summarized**. These milestones persist when you revisit the paper.

## Read and take notes

| Task | How it works |
| --- | --- |
| Import a PDF | Drag a PDF into **Library** or choose **Import paper**. Confirm before copying. Matching files are checked by size and content. |
| Find a paper | Search by title, topic, year or DOI. Filter by source, reading history or items to review. Link existing PDFs with a `PDF` property containing an Obsidian link or list of links. |
| Keep a record | The plugin saves progress, excerpts, completed selection translations, discussions and personal thoughts. A Markdown source in the notes folder can receive entries directly. Other sources use a linked or separate note. |
| Translate | Select text for automatic translation when AI is enabled. **Discuss** keeps the two latest translations open. Click an earlier preview to expand it. **Clear older** hides earlier translations for this paper until you restore them. Reading notes and saved items are preserved. For longer papers, choose **Translate → Translate all**. You can stop and resume between sections. |
| Discuss | Choose **Ask** on a passage or type a question in **Discuss**. Use Enter to send and Shift+Enter for a new line. |
| Review a summary | Choose **Save** under answers worth including, then **Finish → Preview summary**. Check the draft and source references before choosing **Confirm and save**. |

## Connect a model

Open **Settings → Models & API**. Choose OpenAI, DeepSeek, Qwen, a local model or a compatible Chat Completions service. Enter the API key if required. Choose **Get models** or enter a model ID manually, then **Test connection** and **Save and enable**.

Use **Task models** to assign separate models to selections, full translations, discussions and summaries. Compatible endpoints must support streaming. Remote endpoints require HTTPS. Local servers can use HTTP on localhost.

**Before enabling AI**, decide whether selections should be sent automatically. For manual control, choose **Reading & notes → Selection translation → Click to translate**. Use **Go offline** to stop model requests and keep your settings.

## Privacy and costs

- Importing, reading and saving notes work locally by default. The plugin has no telemetry. Optional AI requests go to the service you configure. Provider accounts, fees and usage limits may apply.
- Summaries include up to 100 library tag names for suggestions by default. Choose **Reading & notes → AI tag suggestions → Manual only** to omit the vocabulary. **Suggest tags after import** is off by default. Opting in sends the opening text (up to 4,000 characters) and tag names to your summary model in a separate request.
- **Get models** contacts the provider. **Test connection** sends a short test prompt. Automatic translation sends the selected passage while the reading sidebar is active.
- Discussion sends your question, relevant source passages and up to four recent exchanges, including after a provider change. Full translation and summaries can send all extractable text in multiple requests. Summaries also include your saved items and thoughts.
- API keys use Obsidian secret storage. The plugin stores progress, translations and conversations in `data.json`. Markdown entries contain plain text, including completed exchanges you have not selected for a summary. Both files may sync with your vault.

## Troubleshooting

**Selecting text does nothing after a restart.** Keep the AI Reading sidebar visible. It reconnects to the last paper when the active file and its contents still match. For a different or changed paper, choose **Current file**. In automatic mode, the translation appears under **Discuss**. The floating menu shows **Ask** and **Clip**.

**The PDF opens but AI cannot read it.** Scanned pages need OCR before import. The plugin extracts text only. Check columns, formulas and page references against the original.

**The model list times out.** For `https://api.openai.com`, check the system proxy and connectivity in Obsidian. Other providers and local endpoints use Node.js networking. If the provider has no model list, enter the model ID manually. For HTTP 401, check that the key belongs to the selected endpoint.

## Development

Use Node.js 24. Run `npm ci`, `npm run build`, `npm test` and `node scripts/check-release.mjs`. With Chrome installed, run `npm run test:ui` to exercise the offline demo.

The build embeds the [English](skills/reading-library/English.md) and [Chinese](skills/reading-library/SKILL.md) reading instructions, sample text and folder defaults. It writes the community build to `dist/ai-reading/` and both ZIP files to `dist/`.

## License

[MIT](LICENSE) © 2026 Xiaoyi
