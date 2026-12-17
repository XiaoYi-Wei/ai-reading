import { tr, languageLabel, currentSkill, profileLabel } from "./i18n.ts";
import { App, Notice, setIcon } from "obsidian";
import { createHash } from "node:crypto";
import {
  choices,
  selected,
  btn,
  el,
  type Options,
  type Profile,
  type Task,
} from "./panel.ts";
import { endpoint, complete, listModels } from "./client.ts";
import { prepareLibrary } from "./library.ts";

const presets = (): Record<string, [string, string]> => ({
  deepseek: ["DeepSeek", "https://api.deepseek.com"],
  openai: ["OpenAI", "https://api.openai.com/v1"],
  qwen: [
    tr("Qwen · Beijing", "通义千问 · 北京"),
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
  ],
  local: [tr("Local model", "本地模型"), "http://localhost:11434/v1"],
  custom: [tr("Other compatible provider", "其他兼容服务"), ""],
});
const tabs = () => [
  ["sparkles", tr("Models & API", "模型与 API")],
  ["messages-square", tr("Task models", "模型分工")],
  ["book-open", tr("Reading & notes", "阅读与归档")],
  ["shield-check", tr("Data & privacy", "数据与隐私")],
];
type Host = {
  toggleLanguage: () => void;
  app: App;
  data: { settings: Options };
  refresh: () => void;
  flush: () => Promise<void>;
  view: () => { panel: { abort?: AbortController } } | undefined;
};
const fields = (): [Task, string, string][] => [
  [
    "selection",
    tr("Selection translation", "划线翻译"),
    tr("Sends only the selected text", "仅发送选中的原文"),
  ],
  [
    "translate",
    tr("Full translation", "全文翻译"),
    tr("Translates all extractable text in sections", "按段翻译所有可提取文字"),
  ],
  [
    "chat",
    tr("Discussion", "实时讨论"),
    tr(
      "Uses your question, relevant text and the last four exchanges",
      "结合问题、相关原文与最近四轮对话",
    ),
  ],
  [
    "note",
    tr("Summary", "文献整理"),
    tr(
      "Previews notes based on the readable text and saved items",
      "综合可读原文和本次收录，生成笔记预览",
    ),
  ],
];
export const keyId = (id: string, base: string) =>
  "ai-reading-" +
  createHash("sha256")
    .update(id + "|" + endpoint(base).href)
    .digest("hex")
    .slice(0, 28);
function line(parent: HTMLElement, title: string, hint: string) {
  const row = el(parent, "div", "ars-line");
  const l = el(row, "div");
  el(l, "strong", "", title);
  el(l, "small", "", hint);
  return row;
}
function option(select: HTMLSelectElement, text: string, value: string) {
  const opt = el(select, "option", "", text);
  opt.value = value;
  return opt;
}
function input(parent: HTMLElement, placeholder: string, v = "") {
  const i = el(parent, "input");
  i.type = "text";
  i.placeholder = placeholder;
  i.value = v;
  i.autocomplete = "off";
  return i;
}
export class Models {
  page = 0;
  id: string;
  s: Options;
  abort?: AbortController;
  dirty = false;
  constructor(
    public owner: Host,
    public contentEl: HTMLElement,
    public back?: () => void,
  ) {
    this.s = owner.data.settings;
    this.id = this.s.provider || this.s.profiles[0]?.provider || "deepseek";
    this.render();
  }
  dispose() {
    this.abort?.abort();
    this.contentEl.replaceChildren();
  }
  render(page = this.page) {
    this.dispose();
    this.page = page;
    this.dirty = false;
    const root = this.contentEl;
    root.classList.add("ars");
    const header = el(root, "header");
    if (this.back) btn(header, tr("‹  Back", "‹  返回阅读"), this.back);
    el(header, "strong", "", tr("AI Reading settings", "AI 精读设置"));
    const online = this.s.profiles.length && this.s.enabled !== false;
    el(
      header,
      "span",
      online ? "ars-status on" : "ars-status",
      online ? tr("Enabled", "已启用") : tr("Offline", "离线"),
    );
    btn(
      header,
      languageLabel(),
      () => this.owner.toggleLanguage(),
      "ars-language",
    );
    const wrap = el(root, "div", "ars-wrap"),
      nav = el(wrap, "nav");
    tabs().forEach(([icon, title], i) => {
      const b = btn(
        nav,
        "",
        () => this.render(i),
        this.page === i ? "current" : "",
      );
      setIcon(el(b, "span"), icon);
      el(b, "span", "", title);
    });
    const main = el(wrap, "section");
    el(main, "h2", "", tabs()[this.page][1]);
    main.oninput = (event) => {
      if (
        (page === 0 || page === 2) &&
        ((event.target as HTMLElement)?.tagName === "INPUT" ||
          (page === 0 && (event.target as HTMLElement)?.tagName === "SELECT"))
      )
        this.dirty = true;
    };
    if (page === 0) this.connection(main);
    if (page === 1) this.tasks(main);
    if (page === 2) this.reading(main);
    if (page === 3) this.privacy(main);
  }
  async save() {
    this.owner.refresh();
    await this.owner.flush();
    this.dirty = false;
  }
  connection(root: HTMLElement) {
    const s = this.s,
      storage = this.owner.app.secretStorage;
    const provider = el(
      el(root, "label", "", tr("Provider", "服务商")),
      "select",
    );
    const all = { ...presets() };
    for (const profile of s.profiles) {
      if (profile.provider && !all[profile.provider])
        all[profile.provider] = [profile.name, profile.base];
    }
    for (const [id, [name]] of Object.entries(all))
      option(
        provider,
        name +
          (s.profiles.some((p) => p.provider === id)
            ? tr("  ·  Saved", "  ·  已保存")
            : ""),
        id,
      );
    if (!all[this.id]) this.id = "deepseek";
    provider.value = this.id;
    provider.onchange = () => {
      this.id = provider.value;
      this.render();
    };
    const saved = s.profiles.find((p) => p.provider === this.id);
    const [label, preset] = all[this.id];
    const name = saved?.name || label;
    const editable = ["local", "custom", "qwen"].includes(this.id);
    const baseLabel = el(root, "label", "", tr("Base URL", "接口地址"));
    const base = input(
      baseLabel,
      "https://example.com/v1",
      saved?.base || preset,
    );
    if (!editable) baseLabel.remove();
    const keyRow = el(root, "div", "ars-label", "API Key");
    const group = el(keyRow, "div", "ars-pair");
    const key = input(
      group,
      saved?.secret
        ? tr(
            "Key saved. Leave blank to keep it or enter a replacement.",
            "已保存，留空沿用，输入新密钥可替换",
          )
        : this.id === "local"
          ? tr(
              "Optional for local services without authentication",
              "本地免密服务可留空",
            )
          : tr("Paste your provider’s API key", "粘贴服务商提供的密钥"),
    );
    key.type = "password";
    key.setAttribute("aria-label", "API Key");
    key.autocomplete = "new-password";
    key.spellcheck = false;
    const fetchButton = btn(
      group,
      saved?.models?.length
        ? tr("Refresh list", "刷新列表")
        : tr("Get models", "获取模型"),
      () => run(true),
      "ars-light",
    );
    const msg = el(root, "small", "ars-msg");
    const modelBox = el(root, "label", "", tr("Model", "可选模型"));
    const select = el(modelBox, "select"),
      manual = input(
        modelBox,
        tr("Enter model ID manually", "手动输入模型 ID"),
        saved?.model || "",
      );
    const host = el(root, "small");
    let models = saved?.models?.slice() || [];
    function fill(current: string) {
      select.replaceChildren();
      for (const id of models) option(select, id, id);
      option(select, tr("Enter model ID manually", "手动输入模型 ID"), "");
      select.value = models.includes(current) ? current : "";
      select.hidden = !models.length;
      manual.hidden = !!select.value;
      manual.value = current;
      msg.textContent = models.length
        ? tr("", "已保留 ") +
          models.length +
          tr(" models available", " 个候选模型，可直接切换。")
        : tr(
            "Get the model list or enter a model ID.",
            "获取模型列表，或直接填写模型 ID。",
          );
    }
    fill(saved?.model || "");
    select.onchange = () => {
      manual.hidden = !!select.value;
      manual.value = select.value;
      if (!manual.hidden) manual.focus();
    };
    const updateHost = () => {
      host.textContent =
        tr("Request URL · ", "请求地址 ") +
        (base.value.trim() || tr("Not set", "待填写")) +
        tr(
          ". Keys are kept in Obsidian’s secret storage.",
          "。密钥由 Obsidian 密钥存储保管。",
        );
    };
    updateHost();
    base.oninput = () => {
      key.value = "";
      key.placeholder = tr(
        "URL changed. Enter the key again.",
        "地址已修改，请重新填写密钥",
      );
      models = [];
      fill("");
      updateHost();
    };
    el(
      root,
      "small",
      "",
      tr(
        "The test sends only “Reply OK”. When enabled, selections go to the translation model by default. Switch to manual in Reading & notes. Provider fees may apply.",
        "测试仅发送「请回复好」。启用后默认选中文字即发送给翻译模型，可在「阅读与归档」改为手动。服务商可能计费。",
      ),
    );
    const status = el(root, "div", "ars-feedback");
    status.setAttribute("role", "status");
    const report = (text: string, bad = false) => {
      status.textContent = text;
      status.classList.toggle("bad", bad);
    };
    const foot = el(root, "footer");
    const test = btn(foot, tr("Test connection", "测试连接"), () => run(false));
    const offline = btn(foot, tr("Go offline", "切到离线"), async () => {
      s.enabled = false;
      this.owner.view()?.panel.abort?.abort();
      await this.save();
      this.render();
    });
    offline.disabled = s.enabled === false || !s.profiles.length;
    const clear = btn(
      foot,
      tr("Clear settings", "清除配置"),
      async () => {
        if (!saved) return;
        if (clear.textContent !== tr("Confirm removal", "确认清除")) {
          clear.textContent = tr("Confirm removal", "确认清除");
          report(
            tr(
              "Click again to remove this provider’s settings and the key saved by this plugin.",
              "再次点击将清除当前服务商的配置和本插件保存的密钥。",
            ),
          );
          return;
        }
        if (saved.secret && saved.secret === keyId(this.id, saved.base))
          storage.setSecret(saved.secret, "");
        s.profiles = s.profiles.filter((p) => p !== saved);
        s.enabled = false;
        this.owner.view()?.panel.abort?.abort();
        await this.save();
        this.render();
      },
      "ars-danger",
    );
    clear.disabled = !saved;
    const current = () => {
      const address = base.value.trim();
      endpoint(address);
      const token =
        key.value.trim() ||
        (saved?.secret &&
        saved.base === address &&
        saved.secret === keyId(this.id, address)
          ? storage.getSecret(saved.secret)
          : "") ||
        "";
      if (!token && (!["custom", "local"].includes(this.id) || saved?.secret))
        throw Error(
          tr(
            "Enter the API key for this provider.",
            "请填写当前服务商的 API Key。",
          ),
        );
      const model = select.value || manual.value.trim();
      if (
        model &&
        (/[\r\n]/.test(model) ||
          model.startsWith("sk-") ||
          (token && model.includes(token)))
      )
        throw Error(tr("Check the model ID.", "请核对模型 ID。"));
      return { address, token, model };
    };
    const run = async (list: boolean) => {
      const controller = (this.abort = new AbortController());
      const controls = [
        provider,
        base,
        key,
        fetchButton,
        test,
        manual,
        select,
        save,
        clear,
      ];
      const prior = controls.map((i) => i.disabled);
      controls.forEach((i) => (i.disabled = true));
      report(
        list
          ? tr("Getting models…", "正在获取模型…")
          : tr("Testing connection…", "正在测试连接…"),
      );
      try {
        const { address, token, model } = current();
        if (list) {
          models = await listModels(address, token, controller.signal);
          fill(models.includes(model) ? model : models[0]);
          report(
            tr("Found ", "已获取 ") +
              models.length +
              tr(" models. Select one and save.", " 个模型，请选择后保存。"),
          );
        } else {
          if (!model)
            throw Error(
              tr(
                "Select a model or enter a model ID first.",
                "请先选择模型或手动输入模型 ID。",
              ),
            );
          await complete(
            { ...s, base: address, secret: "", model },
            token,
            [{ role: "user", content: tr("Reply OK", "请回复好") }],
            controller.signal,
          );
          report(tr("Connected · ", "连接成功 · ") + model);
        }
      } catch (e) {
        report(
          e instanceof Error
            ? e.message
            : tr("Request failed. Check settings.", "请求失败，请检查配置。"),
          true,
        );
      } finally {
        controls.forEach((i, n) => (i.disabled = prior[n]));
      }
    };
    const save = btn(
      foot,
      tr("Save and enable", "保存并启用"),
      async () => {
        try {
          const { address, token, model } = current();
          if (!model)
            throw Error(
              tr(
                "Select a model or enter a model ID.",
                "请选择模型或填写模型 ID。",
              ),
            );
          const secret = token ? keyId(this.id, address) : "";
          if (token) storage.setSecret(secret, token);
          if (
            saved?.secret &&
            saved.secret !== secret &&
            saved.secret === keyId(this.id, saved.base)
          )
            storage.setSecret(saved.secret, "");
          const p: Profile = {
            provider: this.id,
            name,
            base: address,
            model,
            secret,
            models: [...new Set([...models, model])],
          };
          if (saved) s.profiles[s.profiles.indexOf(saved)] = p;
          else s.profiles.push(p);
          const previous = s.profiles.find((p) => p.provider === s.provider);
          const names = new Set(choices(s).map((p) => p.name));
          for (const r of ["chat", "translate", "note"] as const) {
            if (!names.has(s.defaults[r]) || s.defaults[r] === previous?.name)
              s.defaults[r] = name;
          }
          if (s.selection && !names.has(s.selection)) s.selection = "";
          s.provider = this.id;
          s.enabled = true;
          await this.save();
          key.value = "";
          this.render();
          new Notice(
            tr("Enabled ", "已启用 ") +
              model +
              tr(
                ". Assign models under Task models.",
                "，可在「模型分工」分别设置任务。",
              ),
          );
        } catch (e) {
          report(
            e instanceof Error ? e.message : tr("Could not save", "保存失败"),
            true,
          );
        }
      },
      "ars-primary",
    );
  }
  tasks(root: HTMLElement) {
    const s = this.s;
    if (!s.profiles.length) {
      el(
        root,
        "p",
        "",
        tr(
          "Save a provider first, then choose models by task.",
          "先保存一个服务商，再为不同任务选择模型。",
        ),
      );
      btn(
        root,
        tr("Configure models", "配置模型"),
        () => this.render(0),
        "ars-primary",
      );
      return;
    }
    for (const [r, title, hint] of fields()) {
      const row = line(root, title, hint);
      const sel = el(row, "select");
      if (r === "selection")
        option(sel, tr("Use full translation model", "跟随全文翻译"), "");
      for (const pro of choices(s))
        option(
          sel,
          pro.provider
            ? profileLabel(pro.name.split(" · " + pro.model)[0]) +
                " · " +
                pro.model
            : pro.name,
          pro.name,
        );
      sel.value =
        r === "selection" && !s.selection ? "" : selected(s, r)?.name || "";
      sel.onchange = () => {
        if (r === "selection") s.selection = sel.value;
        else s.defaults[r] = sel.value;
        this.owner.refresh();
      };
    }
    el(
      root,
      "small",
      "",
      tr(
        "Changes save automatically. You can also switch the active model in the sidebar.",
        "选择后自动保存。阅读侧栏底部也可以切换当前任务的模型。",
      ),
    );
  }
  reading(root: HTMLElement) {
    const s = this.s;
    const mode = el(
      line(
        root,
        tr("Selection translation", "划线翻译"),
        tr(
          "In automatic mode, selecting text sends that passage to the translation model.",
          "自动模式会在选中原文后将选段发送给翻译模型。",
        ),
      ),
      "select",
    );
    option(mode, tr("Translate automatically", "选中自动翻译"), "auto");
    option(mode, tr("Click to translate", "点击翻译"), "manual");
    mode.value = s.autoTranslate === false ? "manual" : "auto";
    mode.onchange = () => {
      s.autoTranslate = mode.value === "auto";
      this.owner.refresh();
    };
    const suggest = el(
      line(
        root,
        tr("AI tag suggestions", "AI 标签推荐"),
        tr(
          "Include up to 100 library tag names in summary requests. Import suggestions require a separate opt-in.",
          "整理时附上最多 100 个文献库标签名。导入时需单独开启推荐。",
        ),
      ),
      "select",
    );
    option(suggest, tr("Suggest on summary", "整理时推荐"), "on");
    option(suggest, tr("Manual only", "仅手动添加"), "off");
    suggest.value = s.suggestTags === false ? "off" : "on";
    suggest.onchange = () => {
      s.suggestTags = suggest.value === "on";
      this.owner.refresh();
    };
    const lang = input(
      line(
        root,
        tr("Target language", "目标语言"),
        tr("Applies to selections and full translations", "划线与全文翻译共用"),
      ),
      tr("English", "简体中文"),
      s.lang,
    );
    const folder = input(
      el(root, "label", "", tr("Notes folder", "文献笔记目录")),
      currentSkill().paths.folder,
      s.folder,
    );
    const pdfs = input(
      el(root, "label", "", tr("PDF import folder", "PDF 导入目录")),
      currentSkill().paths.pdfs,
      s.pdfs,
    );
    el(
      root,
      "small",
      "",
      tr(
        "Use vault-relative paths such as Research/Papers. Saving creates missing folders. Only files directly inside each folder are listed. Existing files stay in place.",
        "输入库内相对路径，如「研究/论文」。保存时创建缺少的目录，只列出目录内第一层文件，不移动已有文件。",
      ),
    );
    btn(
      el(root, "footer"),
      tr("Save and check folders", "保存并检查目录"),
      async () => {
        try {
          const paths = await prepareLibrary(this.owner.app.vault, {
            folder: folder.value,
            pdfs: pdfs.value,
          });
          folder.value = s.folder = paths.folder;
          pdfs.value = s.pdfs = paths.pdfs;
          s.lang = lang.value.trim() || tr("English", "简体中文");
          await this.save();
          new Notice(tr("Reading settings saved.", "已保存阅读设置。"));
        } catch (e) {
          new Notice(String(e));
        }
      },
      "ars-primary",
    );
    const info = el(root, "details", "ars-skill");
    el(
      info,
      "summary",
      "",
      tr("Built-in skill loaded · ", "内置 Skill 已加载 · ") +
        currentSkill().name,
    );
    for (const task of [
      currentSkill().setup,
      currentSkill().record,
      currentSkill().translation.replace("{{language}}", s.lang),
      currentSkill().discussion,
      currentSkill().summary,
      currentSkill().tags,
    ])
      el(info, "small", "", task);
  }
  privacy(root: HTMLElement) {
    for (const [a, b] of [
      [
        tr("Local records", "本地记录"),
        tr(
          "Progress, discussions, saved items and translations are stored in the plugin’s data.json without separate encryption and may sync with the vault.",
          "阅读进度、讨论、收录和译文保存在插件 data.json 中，未单独加密，可能随库同步。",
        ),
      ],
      [
        tr("What gets sent", "发送范围"),
        tr(
          "When AI and automatic translation are enabled, selected text goes directly to the translation model. Full translation and summaries send all readable text. Discussion sends relevant passages and up to four prior exchanges, even after switching providers.",
          "启用模型且开启自动划译时，选段会直接发给翻译模型。全文翻译和整理发送全部可读文字。讨论发送相关原文及最多四轮历史，切换服务商后也会携带。",
        ),
      ],
      [
        tr("Tag suggestions", "标签推荐"),
        tr(
          "Suggestions use up to 100 tag names from your reading library. Optional import suggestions also send up to 4,000 opening characters. Turn suggestions off under Reading & notes.",
          "推荐使用当前文献库最多 100 个标签名。勾选导入推荐还会发送开头最多 4000 字符。可在「阅读与归档」关闭标签推荐。",
        ),
      ],
      [
        tr("Reading notes", "文献笔记"),
        tr(
          "Reading starts a Markdown record of your position, excerpts, completed translations, questions, answers and thoughts. Collapsed text is still plain text. AI summaries are appended only after confirmation.",
          "开始精读即自动写入 Markdown，包括阅读位置、摘录、划译、已完成的问答和个人想法。折叠内容仍为明文。AI 总结在确认后追加。",
        ),
      ],
    ])
      line(root, a, b);
    btn(
      el(root, "footer"),
      tr("Manage models and keys", "管理模型与密钥"),
      () => this.render(0),
      "ars-primary",
    );
  }
}
