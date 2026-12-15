# AI Reading · AI 精读

Read PDFs and Markdown beside a discussion panel. Keep a local reading journal with page links, even without an AI model. Desktop only, Chinese interface.

## 第一次使用

首次启用后进入文献库，也可点左侧书本图标。无需先注册、配置模型或准备文件夹。

1. **空库**可以点「创建试读示例」。插件会创建「文献库/PDF」和「文献库/笔记」，并在笔记目录放一篇标有虚构示例的 Markdown。只想建目录可以点「一键创建目录」。只启用插件不会创建这些目录。
2. **已有文献**可以点「使用已有目录」，填写相对当前库根目录的两条路径，点「保存并检查目录」。目录可以相同。只列出第一层文件，不递归扫描。修改路径不会迁移文件或断开原有阅读记录的关联。名为「个人记录」「日记」的目录和隐藏目录会被跳过。
3. **直接阅读**可以拖入一份 PDF，确认复制后会自动补齐目录。选中一句话点「摘录」，打开「文献记录」查看结果。即使直接关闭原文，本次阅读也会留下记录。阅读笔记目录中的 Markdown 或关联笔记会在原文件中追加记录。对其他 Markdown 使用精读通常会生成独立笔记。

内置的 [reading-library Skill](skills/reading-library/SKILL.md) 随插件加载，在「设置 → 阅读与归档」中可查看。目录检查与记录保存由本地代码执行。翻译、讨论和整理使用对应的任务指令。无需安装 Codex 或额外下载 Skill。

## Privacy and services

Local reading and notes are free and need no account. The plugin reads the external PDF you select or drop to copy it into the vault. It has no telemetry. Optional AI requests go to the endpoint you configure, such as DeepSeek, OpenAI, Qwen or a local compatible server. Third-party accounts, API keys and charges may apply. Listing models queries that service. Connection tests send a short test prompt.

With a model enabled, selecting text sends it for translation by default. You can switch to manual translation. Chat includes excerpts and up to four recent turns. Full translation and synthesis send all extractable text. Synthesis also includes selected items and thoughts. Keys use Obsidian secret storage. Reading data, including discussions, may sync as plain text in notes and plugin data. Check permissions for sensitive documents.

## 桌面版

Obsidian 桌面插件，最低版本 1.11.4。每篇文献共享一份阅读记录，可以从文献记录跳回原文，也可以在原文旁整理笔记。

## 从文献库进入

点击左侧书本图标或运行「AI Reading：打开文献库」，在主工作区打开独立的文献库首页。重复打开会回到同一标签页。

- 右上角「导入文献」选择一份 PDF，也可直接拖入。顶部「继续阅读」显示最近三条记录，点击卡片恢复对应的原文，点击「阅读历史」查看其他记录。
- 支持搜索标题、年份、领域和 DOI，筛选来源、阅读历史及待整理内容。搜索框按 Enter 打开首条结果，点右侧笔记图标可单独查看笔记。
- 点击标题打开关联的本地 PDF。支持 PDF 属性中的单个双链及双链列表。系列笔记有多份原文时先选择具体文件，只有在线链接或没有本地原文时打开笔记。
- 列表包含论文目录、extraNotes 指定的额外笔记、尚未建笔记的本地论文 PDF 和已有阅读记录。查重只检查论文附件目录和已关联的 PDF。阅读时点击侧栏「文献库」可返回首页，保留先前筛选条件。

## 先试交互

用浏览器打开 `dist/交互样例.html`。点击黄色句子，等待自动翻译后输入追问，也可以选中其他文字。点击回答下的「收录」，再点「结束阅读」，补充自己的判断。点击「整理并预览」，检查页码、问题和个人想法，确认后查看文献记录。示例的导入、模型、回答和保存使用演示数据，刷新即重置。

## 安装与设置

1. 从 [GitHub Releases](https://github.com/XiaoYi-Wei/ai-reading/releases/latest) 下载 `ai-reading.zip`，解压到目标库的 `.obsidian/plugins/`。确认文件结构是 `.obsidian/plugins/ai-reading/main.js`、同级的 `styles.css` 和 `manifest.json`。也可单独下载这三个文件。升级请保留已有的 data.json。
2. 重启 Obsidian，在「设置 → 第三方插件」启用「AI Reading」。点击左侧书本图标，或打开命令面板搜索「AI Reading」。
3. 在侧栏点「设置」，或运行「AI Reading：配置模型」。进入「模型与 API」，选择服务商，输入 API Key，点击「获取模型」或手动填写模型 ID。「测试连接」只发送一句测试文字，可能产生费用。点击「保存并启用」后，密钥保存在 Obsidian 密钥存储中，后续留空即可沿用。「切到离线」保留配置，「清除配置」需再次点击确认，仅清除当前服务商配置并停用模型。
4. 支持 DeepSeek、OpenAI、通义千问、本地模型及其他兼容 Chat Completions 的接口。远程地址须为 HTTPS，本机 localhost 和 127.0.0.1 可用 HTTP。兼容服务需接受 stream=true。服务商若不提供模型列表，可直接输入模型 ID。
5. 「模型分工」可为划线翻译、全文翻译、实时讨论、文献整理分别选择已保存的模型。划线翻译默认跟随全文翻译。侧栏下方的选择器会更改当前任务的默认模型。
6. 「阅读与归档」可设目标语言和目录。升级保留已有路径。发送范围与本地存储说明见「数据与隐私」。离线交互样例只演示阅读流程，服务商设置请在插件中查看。

## 从导入到复读

- **导入**。点击「＋ 导入」选择外部 PDF。插件先在库内按大小和 SHA-256 检查相同文件，命中则直接打开。只有确认后才复制新 PDF，不移动外部原件。不同版本、不同扫描件仍需要自己核实。已有 PDF 或 Markdown 可右键「用 AI 精读」。
- **阅读**。原文留在主窗格。侧栏固定绑定标题所示文献，换标签后点「当前文献」切换。选中原文松开鼠标后自动翻译，可点「追问」或「摘录」。切换选段会停止上一条未完成的翻译。「设置 → 阅读与归档 → 划线翻译」可切换为手动点击。按 Enter 发送，Shift + Enter 换行。译后保留选区用于追问，点引用前的 × 可以移除。全文翻译按段处理，可以停止并从完成处继续，切换模型重新翻译将替换译文缓存。
- **记录**。每次从 AI 精读进入阅读时立即自动保存 Markdown。没有任何互动也会留下阅读时间、原文回链、停留页码和该页可提取的原文节选。首次创建笔记时尝试加入原文摘要节选。翻页、划译、摘录、已完成的讨论和个人想法持续更新在同一条记录中，复读时另起一条。自动保存不触发模型请求。点击笔记图标只查看已有笔记。
- **整理**。点「结束阅读」检查收录项，再点「整理并预览」。模型读取所有可提取文本和本次收录，长文分段概括后汇总。确认目标、内容和引用后点「确认写入」。可在论文目录中选已有笔记，或创建带 YAML 属性的新 Markdown。已有笔记只在末尾追加。再次整理会产生新的摘要，已经写入的原始摘录不再自动收录。
- **复读**。从「最近阅读」、PDF 或已关联的论文笔记进入。插件可识别笔记 PDF 属性中单个库内双链，多个匹配时须手动关联。原文链接使用库内路径和物理页码。PDF 的定位与选区依赖 Obsidian 原生视图，版本及布局变化可能影响定位。

## 数据与局限

- 打开文献本身不请求模型。开启自动翻译并启用模型后，阅读侧栏可见时，选中原文会自动向划线翻译模型发送选中文本，讨论发送引文、问题、相关原文片段和最多四轮历史，全文翻译和整理会分段发送全部可读文本。模型切换后继续提问会把相关历史带到新服务。请按文献的保密要求选择服务。长文可能产生多次计费请求。
- 密钥由 Obsidian 密钥库管理。对话、个人想法、译文、阅读进度及模型配置保存在插件目录的 data.json 中。已完成的问答、划译和摘录即使未收录，也会以折叠的明文写入 Markdown，可能随库同步。未发送的输入草稿、全文译文缓存不会自动写入笔记。删除插件目录前备份数据。
- 目前以可选中文本的 PDF 和 Markdown 为主。不含 OCR、图像理解、公式重排或图表精确翻译。双栏、脚注、扫描页可能出现缺漏或顺序错误。对话基于部分文本，模型生成的事实和页码要核对。正式笔记写入前请检查预览中的外部链接、嵌入和原文出处。
- 文件查重不等同于文献身份核验。未做 DOI 或 arXiv 联网查重、自动匹配不同版本、Zotero 同步或云端账户管理。

## 开发验证

使用 Node.js 24。运行 `npm ci`、`npm run build`、`npm test`，安装有 Chrome 时可运行 `npm run test:ui`。安装包只含 manifest.json、main.js 和 styles.css。test/obsidian.cjs 是供 Obsidian 桌面运行时使用的内存测试，使用临时生成的 PDF 和虚拟文件库。

修改 Skill 后重新构建。构建脚本读取固定章节并生成 src/skill.generated.ts，再随 main.js 打包。新版本同时更新 package.json、manifest.json 和 versions.json，按 manifest 的版本号打标签。发布流程会先构建并运行单元测试，再上传三个插件文件和安装压缩包。

## License

[MIT](LICENSE) © 2026 Xiaoyi
