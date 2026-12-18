import {
  tr,
  language,
  initialLocale,
  nextLocale,
  setLocale,
  currentSkill,
} from "./i18n.ts";
import {
  App,
  FileView,
  ItemView,
  MarkdownView,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  WorkspaceLeaf,
  loadPdfJs,
} from "obsidian";
import { createHash } from "node:crypto";
import { complete } from "./client.ts";
import {
  appendOnce,
  folderPath,
  header,
  parts,
  safeTitle,
  type Session,
  type Turn,
} from "./core.ts";
import { Panel, btn, el, toolbar, type Options, type Paper } from "./panel.ts";

import { Models, keyId } from "./settings.ts";
import { Home, type LibraryItem } from "./home.ts";
import { ReadingLog, sourceText } from "./autonote.ts";
import { noteTags, TagIndex, addNoteTags } from "./tags.ts";
import { tagPicker, manageTags } from "./tag-ui.ts";
import {
  allowed,
  ensureFolders,
  libraryPath,
  planFolders,
  prepareLibrary,
} from "./library.ts";

const HOME = "ai-reading-home";
const VIEW = "ai-reading-panel";
const empty = (locale = initialLocale): Options => ({
  locale,
  profiles: [],
  defaults: { chat: "", translate: "", note: "" },
  lang: locale === "zh-CN" ? "简体中文" : "English",
  ...currentSkill(locale).paths,
});
const hash = (data: string | ArrayBuffer) =>
  createHash("sha256")
    .update(typeof data === "string" ? data : new Uint8Array(data))
    .digest("hex");
type RecordData = Session & {
  path: string;
  page?: number;
  pages?: number;
  line?: number;
  updated?: number;
  fingerprint?: string;
};
type Store = {
  settings: Options;
  records: Record<string, RecordData>;
  last?: string;
};
const warn = (e: unknown) => {
  new Notice(e instanceof Error ? e.message : String(e), 6500);
};
const valid = (f: TFile | null | undefined): f is TFile =>
  !!f && allowed(f.path) && /^(pdf|md)$/i.test(f.extension);
const attempt = (fn: () => Promise<unknown>) => {
  void fn().catch(warn);
};

type Entry = { note: TFile; pdfs: TFile[]; online: boolean; search: string };

function scopedFiles(app: App, path: string) {
  if (!allowed(path)) return [];
  const folder = app.vault.getFolderByPath(path);
  const out: TFile[] = [];
  if (folder)
    for (const f of folder.children) {
      if (!f.name.startsWith(".") && f instanceof TFile && valid(f))
        out.push(f);
    }
  return out;
}

function entry(app: App, note: TFile): Entry {
  const fm = app.metadataCache.getFileCache(note)?.frontmatter || {};
  const items: unknown[] = Array.isArray(fm.PDF) ? fm.PDF : [fm.PDF];
  const pdfs: TFile[] = [];
  let online = false;
  for (const value of items) {
    if (typeof value !== "string") continue;
    if (/https?:\/\//i.test(value)) {
      online = true;
      continue;
    }
    const path = value
      .trim()
      .replace(/^\[\[/, "")
      .split(/[#|\]]/)[0]
      .trim();
    if (!allowed(path) || !path.toLowerCase().endsWith(".pdf")) continue;
    const f =
      app.vault.getFileByPath(path) ||
      app.metadataCache.getFirstLinkpathDest(path, note.path);
    if (valid(f) && f.extension.toLowerCase() === "pdf" && !pdfs.includes(f))
      pdfs.push(f);
  }
  const search = [
    note.basename,
    fm.Year ?? fm.year,
    fm.DOI ?? fm.doi,
    fm.arXiv,
    ...pdfs.map((f) => f.basename),
  ]
    .join(" ")
    .toLowerCase();
  return { note, pdfs, online, search };
}

function catalog(app: App, settings: Options) {
  const notes = scopedFiles(app, settings.folder);
  for (const path of settings.extraNotes || []) {
    if (!allowed(path)) continue;
    const f = app.vault.getFileByPath(path);
    if (valid(f) && !notes.includes(f)) notes.push(f);
  }
  return notes
    .filter(
      (f) =>
        f.extension === "md" &&
        f.basename !== "论文" &&
        !["主页", "配套笔记"].includes(
          String(app.metadataCache.getFileCache(f)?.frontmatter?.类型 ?? ""),
        ),
    )
    .map((f) => entry(app, f))
    .sort((a, b) => a.note.basename.localeCompare(b.note.basename, language()));
}

function tagsOf(app: App, note: TFile | null) {
  return note
    ? noteTags(app.metadataCache.getFileCache(note)?.frontmatter || {})
    : [];
}

function tagLibrary(
  app: App,
  settings: Options,
  items = catalog(app, settings),
) {
  const rows = items.map((item) => tagsOf(app, item.note));
  return { rows, index: new TagIndex(rows, settings.tagRules) };
}

class Dialog extends Modal {
  constructor(app: App, title: string) {
    super(app);
    this.setTitle(title);
    this.modalEl.addClass("air-modal");
  }
  action(name: string, fn: () => Promise<unknown>) {
    const row = el(this.contentEl, "div", "air-row");
    btn(row, tr("Cancel", "取消"), () => this.close());
    const b = btn(
      row,
      name,
      () =>
        attempt(async () => {
          b.disabled = true;
          try {
            await fn();
            this.close();
          } finally {
            b.disabled = false;
          }
        }),
      "mod-cta air-right",
    );
  }
}

class LibraryView extends ItemView {
  home?: Home;
  constructor(
    leaf: WorkspaceLeaf,
    public owner: Reader,
  ) {
    super(leaf);
  }
  getViewType() {
    return HOME;
  }
  getDisplayText() {
    return tr("AI Reading · Library", "AI 精读 · 文献库");
  }
  getIcon() {
    return "library";
  }
  async onOpen() {
    const w = this.app.workspace;
    this.home = new Home(this.contentEl, {
      toggleLanguage: () => this.owner.toggleLanguage(),
      tags: () => this.owner.manageTags(),
      rules: () => this.owner.data.settings.tagRules || [],
      settings: () => this.owner.configure(),
      directories: () => this.owner.configure(2),
      prepare: async () => {
        await prepareLibrary(this.app.vault, this.owner.data.settings);
        this.refresh();
      },
      sample: async () => this.sample(),
      refresh: () => this.refresh(),
      note: (path) => attempt(() => this.note(path)),
      read: (item, resume) => attempt(() => this.openEntry(item, resume)),
      pick: () => this.pick(),
      drop: (f) => this.importFile(f),
    });
    this.registerEvent(
      w.on("active-leaf-change", (leaf) => {
        if (leaf === this.leaf) this.refresh();
      }),
    );
    this.registerEvent(
      this.app.metadataCache.on("resolved", () => {
        if (this.home && this.contentEl.isShown()) this.refresh();
      }),
    );
    this.refresh();
  }
  localize() {
    const old = this.home;
    if (!old) return;
    const home = (this.home = new Home(this.contentEl, old.actions));
    home.search.value = home.query = old.query;
    home.scope = old.scope;
    home.topic = old.topic;
    home.progress = old.progress;
    home.sort = old.sort;
    this.refresh();
  }
  async sample() {
    const { vault } = this.app,
      s = this.owner.data.settings;
    const { folder } = await prepareLibrary(vault, s);
    const path = folder + tr("/AI Reading sample.md", "/AI 精读试读示例.md");
    if (vault.getAbstractFileByPath(path))
      throw Error(
        tr(
          "The sample already exists. Open it from your library.",
          "示例已存在，请从文献库打开。",
        ),
      );
    const file = await vault.create(path, currentSkill().sample + "\n");
    this.refresh();
    await (await this.owner.show()).read(file, true);
  }
  async onClose() {
    this.contentEl.ondrop =
      this.contentEl.ondragover =
      this.contentEl.ondragleave =
      this.contentEl.onkeydown =
        null;
    this.home = undefined;
  }
  pick() {
    const input = el(this.contentEl, "input");
    input.hidden = true;
    input.type = "file";
    input.accept = ".pdf";
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (file) this.importFile(file);
    };
    input.oncancel = () => input.remove();
    input.click();
  }
  importFile(f: File) {
    attempt(async () => {
      const reader = await this.owner.show();
      await reader.importPdf(f);
      this.refresh();
    });
  }
  async note(path: string) {
    const file = this.app.vault.getFileByPath(path);
    if (!valid(file))
      throw Error(
        tr(
          "This paper has moved. Refresh the library.",
          "文献已移动，请刷新列表。",
        ),
      );
    const existing = this.owner.sourceView(path);
    if (existing) await this.app.workspace.revealLeaf(existing.leaf);
    else await this.app.workspace.getLeaf("tab").openFile(file);
  }
  async openEntry(item: LibraryItem, resume: boolean) {
    const path =
      resume && item.recent
        ? item.recent.path
        : item.pdfs.length > 1
          ? item.path
          : item.pdfs[0] || item.path;
    const source = this.app.vault.getFileByPath(path);
    if (!valid(source))
      throw Error(
        tr(
          "The source has moved. Refresh the library.",
          "原文已移动，请刷新列表。",
        ),
      );
    const r = await this.owner.show();
    if (r.panel.paper?.path === path && source.extension === "pdf") {
      if (r.panel.busy || r.loading) {
        new Notice(
          tr(
            "Finish or stop the current task first.",
            "请先完成或停止当前处理。",
          ),
        );
        return;
      }
      await r.beginLog(r.panel.paper);
      await r.openSource(undefined, true);
      return;
    }
    await r.read(
      source,
      true,
      source.extension === "pdf" ? item.note : undefined,
    );
  }
  refresh() {
    if (!this.home) return;
    const { settings, records } = this.owner.data,
      app = this.app;
    const all = catalog(app, settings);
    const { index } = tagLibrary(app, settings, all);
    const entries: LibraryItem[] = all.map((item) => {
      const f = item.note,
        fm = app.metadataCache.getFileCache(f)?.frontmatter || {};
      const topics = index.resolve(noteTags(fm));
      return {
        title: f.basename,
        path: f.path,
        note: f.path,
        pdfs: item.pdfs.map((p) => p.path),
        online: item.online,
        year: String(fm.Year ?? fm.year ?? "").match(/\d{4}/)?.[0] || "",
        topics,
        search: item.search + " " + topics.join(" ").toLowerCase(),
        edited: f.stat.mtime,
      };
    });
    const byPath = new Map<string, LibraryItem>();
    for (const e of entries)
      for (const p of [e.path, ...e.pdfs]) byPath.set(p, e);
    function add(file: TFile) {
      const pdf = file.extension.toLowerCase() === "pdf";
      const e: LibraryItem = {
        path: file.path,
        title: file.basename,
        note: pdf ? undefined : file.path,
        pdfs: pdf ? [file.path] : [],
        online: false,
        year: "",
        topics: [],
        search: file.basename.toLowerCase(),
        edited: file.stat.mtime,
      };
      entries.push(e);
      byPath.set(file.path, e);
      return e;
    }
    for (const r of Object.values(records)) {
      if (!allowed(r.path)) continue;
      const f = app.vault.getFileByPath(r.path);
      if (!valid(f)) continue;
      const e =
        (r.target && byPath.get(r.target)) || byPath.get(r.path) || add(f);
      if (f.extension === "pdf" && !e.pdfs.includes(f.path)) {
        e.pdfs.push(f.path);
        byPath.set(f.path, e);
      }
      if (!e.recent || e.recent.updated < (r.updated || 0))
        e.recent = {
          path: f.path,
          updated: r.updated || 0,
          page: r.page,
          pages: r.pages,
          pending: r.turns.filter((t) => t.keep && !t.saved).length,
          stage:
            r.stage ?? (r.turns.some((t) => t.saved) ? "organized" : "reading"),
        };
    }
    for (const f of scopedFiles(app, settings.pdfs))
      if (f.extension.toLowerCase() === "pdf" && !byPath.has(f.path)) add(f);
    let error = "",
      missing = false;
    try {
      missing =
        planFolders(app.vault, [settings.folder, settings.pdfs]).length > 0;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    this.home.guide(
      {
        folder: settings.folder,
        pdfs: settings.pdfs,
        online: !!settings.profiles.length && settings.enabled !== false,
        missing,
        error,
      },
      entries.length === 0,
    );
    this.home.update(entries);
  }
}

const SETTINGS_VIEW = "ai-reading-settings";
class SettingsPage extends ItemView {
  form?: Models;
  constructor(
    leaf: WorkspaceLeaf,
    public owner: Reader,
  ) {
    super(leaf);
  }
  getViewType() {
    return SETTINGS_VIEW;
  }
  getDisplayText() {
    return tr("AI Reading settings", "AI 精读设置");
  }
  getIcon() {
    return "settings-2";
  }
  async onOpen() {
    this.form = new Models(this.owner, this.contentEl, () =>
      this.leaf.detach(),
    );
  }
  async onClose() {
    this.form?.dispose();
  }
}
class Settings extends PluginSettingTab {
  form?: Models;
  constructor(public owner: Reader) {
    super(owner.app, owner);
  }
  display() {
    this.form?.dispose();
    this.form = new Models(this.owner, this.containerEl);
  }
  hide() {
    this.form?.dispose();
    this.form = undefined;
  }
}
type PdfApi = {
  getDocument(opts: { data: Uint8Array; isEvalSupported: boolean }): {
    onPassword?: () => void;
    destroy(): Promise<void>;
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getTextContent(): Promise<{
          items: { str?: string; hasEOL?: boolean }[];
        }>;
        cleanup(): void;
      }>;
    }>;
  };
};
async function extract(bytes: ArrayBuffer) {
  const pdf = (await loadPdfJs()) as PdfApi;
  const task = pdf.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
  });
  task.onPassword = () => {
    void task.destroy();
  };
  try {
    const file = await task.promise,
      pages: string[] = [];
    for (let i = 1; i <= file.numPages; i++) {
      const page = await file.getPage(i);
      const text = await page.getTextContent();
      pages.push(
        text.items
          .map(
            (t: { str?: string; hasEOL?: boolean }) =>
              (t.str || "") + (t.hasEOL ? "\n" : " "),
          )
          .join("")
          .trim(),
      );
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

function readingPaper(
  file: TFile,
  session: RecordData,
  pages: string[],
): Paper {
  const pdf = file.extension.toLowerCase() === "pdf";
  const doc = parts(pages, pdf);
  const readable = pages.filter((p) => p.trim()).length;
  return {
    path: file.path,
    title: file.basename,
    session,
    doc,
    get coverage() {
      return pdf
        ? tr("Readable · ", "可读 ") +
            readable +
            " / " +
            pages.length +
            tr(" pages", " 页")
        : "Markdown · " + doc.length + tr(" sections", " 段");
    },
  };
}

export default class Reader extends Plugin {
  get skill() {
    return currentSkill();
  }
  private ribbon?: HTMLElement;
  private preferences?: Settings;
  firstUse = false;
  data: Store = { settings: empty(), records: {} };
  timer?: number;
  bubble?: HTMLElement;
  writing = Promise.resolve();
  lastFile?: TFile;
  private selectionId = 0;
  async onload() {
    const loaded = (await this.loadData()) as Partial<Store> | null;
    this.firstUse = !loaded;
    if (loaded)
      this.data = {
        ...loaded,
        records: loaded.records ?? {},
        settings: { ...empty(loaded.settings?.locale), ...loaded.settings },
      };
    setLocale(this.data.settings.locale);
    this.registerView(VIEW, (l) => new ReadingView(l, this));
    this.registerView(HOME, (l) => new LibraryView(l, this));
    this.registerView(SETTINGS_VIEW, (l) => new SettingsPage(l, this));
    this.addSettingTab((this.preferences = new Settings(this)));
    this.ribbon = this.addRibbonIcon(
      "book-open-check",
      tr("AI Reading · Library", "AI 精读 · 文献库"),
      () => this.browse(),
    );
    this.registerCommands();
    this.app.workspace.onLayoutReady(() => this.view()?.scheduleRestore());
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () =>
        this.view()?.scheduleRestore(),
      ),
    );
    this.registerEvent(
      this.app.workspace.on("file-open", (f) => {
        const reader = this.view();
        if (reader?.log && f?.path !== reader.log.paper.path)
          void reader.checkpoint();
        const bound = reader?.panel?.paper;
        if (
          f &&
          reader &&
          bound &&
          !reader.loading &&
          !reader.log &&
          f.path === bound.path &&
          reader.contentEl.isShown()
        )
          void reader.beginLog(bound);
        if (valid(f)) this.lastFile = f;
        if (f && !bound) reader?.scheduleRestore();
        this.bubble?.remove();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        const view = this.view();
        view?.scheduleRestore();
        if (view?.log && !view.loading && !this.sourceView(view.log.paper.path))
          void view.endLog();
      }),
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, old) => {
        for (const r of Object.values(this.data.records)) {
          if (r.path === old) r.path = f.path;
          if (r.target === old) r.target = f.path;
        }
        const p = this.view()?.panel.paper;
        if (p && p.path === old) {
          p.path = f.path;
          p.title = f.name;
          this.view()?.panel.draw();
        }
        this.persist();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (m, f) => {
        if (f instanceof TFile && valid(f))
          m.addItem((item) =>
            item
              .setTitle(tr("Read with AI", "用 AI 精读"))
              .setIcon("book-open-check")
              .onClick(() => this.start(f)),
          );
      }),
    );
    const doc = activeDocument;
    this.registerDomEvent(doc, "mousedown", (e) => {
      this.selectionId++;
      this.view()?.panel?.cancelPending();
      if (!this.bubble?.contains(e.target as Node)) this.bubble?.remove();
    });
    this.registerDomEvent(doc, "keydown", (e) => {
      if (e.key === "Escape") {
        this.selectionId++;
        this.bubble?.remove();
        this.view()?.panel?.cancelPending();
      }
    });
    this.registerDomEvent(
      doc,
      "mouseup",
      (e) => {
        if (e.button === 0 && e.target) {
          const target = e.target as Node;
          attempt(() => this.handleSelection(doc, target));
        }
      },
      true,
    );
    this.watchScroll(doc);
  }
  async handleSelection(doc: Document, target: Node) {
    const v = this.view(),
      panel = v?.panel;
    if (!v || !panel?.acceptsSelection || !v.contentEl.isShown()) return;
    const path =
      panel.paper?.path ?? this.data.records[this.data.last || ""]?.path;
    if (!path) return;
    const view = this.sourceView(path, target);
    if (!view || !view.containerEl.isShown()) return;
    const selection = doc.getSelection();
    if (
      !selection?.rangeCount ||
      !selection.anchorNode ||
      !view.containerEl.contains(selection.anchorNode) ||
      !selection.focusNode ||
      !view.containerEl.contains(selection.focusNode)
    )
      return;
    const text = selection.toString().trim();
    if (!text) return;
    const id = ++this.selectionId;
    const current = () => {
      const s = doc.getSelection();
      return (
        id === this.selectionId &&
        this.view() === v &&
        v.contentEl.isShown() &&
        view.containerEl.isShown() &&
        view.file?.path === path &&
        !!s?.anchorNode &&
        !!s.focusNode &&
        view.containerEl.contains(s.anchorNode) &&
        view.containerEl.contains(s.focusNode) &&
        s.toString().trim() === text
      );
    };
    if (!panel.paper) await v.restoreLast();
    const p = panel.paper;
    if (!p || p.path !== path || !panel.acceptsSelection || !current()) return;
    if (text.length > 12000) {
      new Notice(
        tr(
          "Select up to 12,000 characters.",
          "请选取不超过 12000 字符的段落。",
        ),
      );
      return;
    }
    const range = doc.getSelection()!.getRangeAt(0);
    const node = range.startContainer;
    const parent =
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement;
    const page =
      Number(
        parent?.closest("[data-page-number]")?.getAttribute("data-page-number"),
      ) || undefined;
    this.bubble?.remove();
    if (!v.log && !v.loading) attempt(() => v.beginLog(p));
    const automatic = this.data.settings.autoTranslate !== false;
    if (automatic) panel.queueTranslation({ text, page }, current);
    this.bubble = toolbar(
      doc.body,
      range.getBoundingClientRect(),
      (action) => {
        if (panel.paper !== p) return;
        panel.select({ text, page }, action);
      },
      panel.profile("selection")?.name,
      automatic,
    );
  }
  private watchScroll(doc: Document) {
    this.registerDomEvent(
      doc,
      "scroll",
      (e) => {
        const p = this.view()?.panel.paper;
        if (!p) return;
        const view = this.sourceView(p.path, e.target as Node);
        if (!view) return;
        this.bubble?.remove();
        const session = p.session as RecordData;
        if (view instanceof MarkdownView)
          session.line = view.editor.getScrollInfo().top;
        else {
          const root = view.containerEl;
          const viewer = root.querySelector(".pdfViewer")?.parentElement;
          const box = (viewer || root).getBoundingClientRect();
          if (!box.height) return;
          const anchor = box.top + Math.min(100, box.height / 4);
          const page = Array.from(
            root.querySelectorAll<HTMLElement>(".page[data-page-number]"),
          ).find((n) => {
            const bounds = n.getBoundingClientRect();
            return bounds.height > 0 && bounds.bottom > anchor;
          });
          const number =
            Number(page?.dataset.pageNumber) ||
            Number(
              root.querySelector<HTMLInputElement>(".pdf-page-input")?.value,
            );
          if (!number || number === session.page) return;
          session.page = number;
        }
        this.view()?.scheduleNote();
        this.persist();
      },
      true,
    );
  }
  onUserEnable() {
    if (this.firstUse) {
      this.firstUse = false;
      this.browse();
    }
  }
  sourceView(path: string, node?: Node) {
    let result: FileView | undefined;
    this.app.workspace.iterateAllLeaves((l) => {
      const v = l.view;
      if (
        v instanceof FileView &&
        v.file?.path === path &&
        (!node || v.containerEl.contains(node)) &&
        (!result || v.containerEl.isShown())
      )
        result = v;
    });
    return result;
  }
  view() {
    const v = this.app.workspace.getLeavesOfType(VIEW)[0]?.view;
    return v instanceof ReadingView ? v : undefined;
  }
  async show() {
    const w = this.app.workspace;
    let leaf = w.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = w.getRightLeaf(false)!;
      if (!leaf) throw Error(tr("Cannot open the sidebar", "无法打开侧栏"));
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await w.revealLeaf(leaf);
    return leaf.view as ReadingView;
  }
  browse() {
    attempt(async () => {
      const reader = this.view();
      if (reader && !reader.panel.busy) await reader.endLog();
      const w = this.app.workspace;
      let leaf = w.getLeavesOfType(HOME)[0];
      if (!leaf) {
        leaf = w.getLeaf("tab");
        await leaf.setViewState({ type: HOME, active: true });
      }
      await w.revealLeaf(leaf);
      w.setActiveLeaf(leaf, { focus: true });
      if (leaf.view instanceof LibraryView) leaf.view.refresh();
      const v = this.view();
      if (
        v &&
        v.leaf.getRoot() === w.rightSplit &&
        v.contentEl.isShown() &&
        !v.panel.busy
      )
        w.rightSplit.collapse();
    });
  }
  start(file = this.app.workspace.getActiveFile() || this.lastFile) {
    attempt(async () => {
      if (valid(file) && file.path !== this.data.settings.folder + "/论文.md")
        await (await this.show()).read(file);
      else this.browse();
    });
  }
  configure(page?: number) {
    attempt(async () => {
      const w = this.app.workspace;
      let leaf = w.getLeavesOfType(SETTINGS_VIEW)[0];
      if (!leaf) {
        leaf = w.getLeaf("tab");
        await leaf.setViewState({ type: SETTINGS_VIEW, active: true });
      }
      await w.revealLeaf(leaf);
      w.setActiveLeaf(leaf, { focus: true });
      if (page !== undefined && leaf.view instanceof SettingsPage)
        leaf.view.form?.render(page);
    });
  }
  private registerCommands() {
    this.addCommand({
      id: "catalog",
      name: tr("Open library", "打开文献库"),
      callback: () => this.browse(),
    });
    this.addCommand({
      id: "start",
      name: tr("Read current paper", "阅读当前文献"),
      callback: () => this.start(),
    });
    this.addCommand({
      id: "import",
      name: tr("Import and read PDF", "导入 PDF 并阅读"),
      callback: () =>
        attempt(async () => {
          (await this.show()).pick();
        }),
    });
    this.addCommand({
      id: "resume",
      name: tr("Resume reading", "继续上次阅读"),
      callback: () =>
        attempt(async () => {
          (await this.show()).resume();
        }),
    });
    this.addCommand({
      id: "configure",
      name: tr("Configure models", "配置模型"),
      callback: () => this.configure(),
    });
  }
  toggleLanguage() {
    const ws = this.app.workspace,
      panel = this.view()?.panel;
    const forms = [
      this.preferences?.form,
      ...ws
        .getLeavesOfType(SETTINGS_VIEW)
        .map((l) => (l.view instanceof SettingsPage ? l.view.form : undefined)),
    ].filter((f): f is Models => !!f && f.contentEl.isConnected);
    if (panel?.busy || forms.some((f) => f.dirty)) {
      new Notice(
        tr(
          "Save pending settings and finish active tasks before switching languages.",
          "请先保存设置并完成当前任务，再切换语言。",
        ),
      );
      return;
    }
    setLocale((this.data.settings.locale = nextLocale()));
    this.ribbon?.setAttribute(
      "aria-label",
      tr("AI Reading · Library", "AI 精读 · 文献库"),
    );
    for (const id of ["catalog", "start", "import", "resume", "configure"])
      this.removeCommand(id);
    this.registerCommands();
    this.bubble?.remove();
    if (panel) {
      panel.message = "";
      if (panel.paper) panel.paper.noteStatus = undefined;
      panel.draw();
    }
    for (const leaf of ws.getLeavesOfType(HOME))
      if (leaf.view instanceof LibraryView) leaf.view.localize();
    for (const form of forms) form.render();
    attempt(() => this.flush());
  }
  manageTags() {
    const settings = this.data.settings;
    const { rows } = tagLibrary(this.app, settings);
    const dialog = new Dialog(this.app, tr("Manage tags", "管理标签"));
    const rules = manageTags(dialog.contentEl, rows, settings.tagRules || []);
    dialog.action(tr("Save tags", "保存标签"), async () => {
      settings.tagRules = rules();
      this.refresh();
      await this.flush();
    });
    dialog.open();
  }
  refresh() {
    this.persist();
    for (const leaf of this.app.workspace.getLeavesOfType(HOME))
      if (leaf.view instanceof LibraryView) leaf.view.refresh();
    this.view()?.panel.draw();
  }
  persist() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 350);
  }
  flush() {
    this.writing = this.writing
      .then(() => this.saveData(this.data))
      .catch(warn);
    return this.writing;
  }
  onunload() {
    this.selectionId++;
    this.bubble?.remove();
    void this.view()?.endLog();
    this.view()?.panel.dispose();
    window.clearTimeout(this.timer);
    void this.flush();
  }
}

class ReadingView extends ItemView {
  panel!: Panel;
  loading = false;
  private restoring?: Promise<void>;
  private restoreTimer?: number;
  private closed = false;
  scheduleRestore() {
    if (this.closed || this.loading || this.panel?.paper) return;
    window.clearTimeout(this.restoreTimer);
    // The sidebar may mount before its source tab is visible.
    this.restoreTimer = window.setTimeout(() => void this.restoreLast(), 160);
  }
  // Obsidian restores the source tab and the sidebar separately. Never switch
  // an already-bound sidebar, open another file or write notes during restore.
  async restoreLast() {
    if (this.restoring) return this.restoring;
    const o = this.owner,
      d = o.data,
      id = d.last;
    const record = id && d.records[id];
    if (
      !id ||
      !record ||
      !this.panel ||
      this.panel.paper ||
      this.closed ||
      this.loading ||
      !this.contentEl.isShown()
    )
      return;
    const file = this.app.workspace.getActiveFile();
    if (!valid(file) || file.path !== record.path) return;
    const path = file.path,
      panel = this.panel;
    const ready = () =>
      !this.closed &&
      o.view() === this &&
      this.panel === panel &&
      !panel.paper &&
      !this.loading &&
      this.contentEl.isShown() &&
      this.app.workspace.getActiveFile() === file &&
      file.path === path &&
      d.last === id &&
      d.records[id] === record &&
      !!o.sourceView(path)?.containerEl.isShown();
    if (!ready()) return;
    this.restoring = (async () => {
      const pdf = file.extension.toLowerCase() === "pdf";
      const data = pdf
        ? await this.app.vault.readBinary(file)
        : sourceText(await this.app.vault.read(file));
      if (!ready()) return;
      if (hash(data) !== (pdf ? id : record.fingerprint)) {
        panel.status(
          tr(
            "The source changed. Choose Current file to read it again.",
            "原文已变更，请点击「当前文献」重新读取。",
          ),
        );
        return;
      }
      const pages = typeof data === "string" ? [data] : await extract(data);
      if (ready()) panel.bind(readingPaper(file, record, pages));
    })()
      .catch(() => {
        if (ready())
          panel.status(
            tr(
              "Could not restore the paper. Choose Current file to retry.",
              "未能恢复阅读，请点击「当前文献」重试。",
            ),
          );
      })
      .finally(() => {
        this.restoring = undefined;
      });
    return this.restoring;
  }
  log?: ReadingLog;
  noteTimer?: number;
  async beginLog(p: Paper) {
    if (this.log) await this.endLog();
    const v = this.app.vault,
      folder = this.owner.data.settings.folder;
    const source = v.getFileByPath(p.path);
    if (!source || !valid(source)) return;
    if (source.extension.toLowerCase() === "pdf") {
      const input = this.owner
        .sourceView(p.path)
        ?.containerEl.querySelector<HTMLInputElement>(".pdf-page-input");
      if (input && Number(input.value) > 0)
        (p.session as RecordData).page = Number(input.value);
    }
    const trustedNote =
      p.path.startsWith(folder + "/") ||
      this.owner.data.settings.extraNotes?.includes(p.path);
    if (
      trustedNote &&
      source.extension.toLowerCase() === "md" &&
      !p.session.target
    )
      p.session.target = p.path;
    const store = {
      exists: (path: string) => !!v.getAbstractFileByPath(path),
      create: async (path: string, body: string) => {
        if (!allowed(path))
          throw Error(tr("Check your library folder.", "请检查文献目录。"));
        await this.ensure(folderPath(folder));
        await v.create(path, body);
      },
      update: async (path: string, change: (text: string) => string) => {
        const f = v.getFileByPath(path);
        if (
          !valid(f) ||
          f.extension.toLowerCase() !== "md" ||
          f.name.startsWith(".") ||
          f.basename === "论文" ||
          (path === p.path && !trustedNote)
        )
          throw Error(tr("Check the linked note.", "请检查关联笔记。"));
        await v.process(f, change);
      },
    };
    (p.session as RecordData).updated = Date.now();
    this.owner.persist();
    this.log = new ReadingLog(p, store, folder);
    await this.checkpoint();
  }
  scheduleNote() {
    const p = this.panel?.paper;
    if (!p) return;
    if (!this.log) {
      if (!this.loading && this.owner.sourceView(p.path)?.containerEl.isShown())
        void this.beginLog(p);
      return;
    }
    p.noteStatus = tr("Saving reading notes…", "正在保存阅读笔记…");
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => void this.checkpoint(), 450);
  }
  async checkpoint() {
    window.clearTimeout(this.noteTimer);
    const log = this.log;
    if (!log) return;
    const p = log.paper as Paper;
    const show = (message: string) => {
      p.noteStatus = message;
      const box = this.contentEl.querySelector(".air-log-status");
      if (this.panel?.paper === p && box) box.textContent = message;
    };
    try {
      const old = p.session.target;
      await log.save();
      if (!old && p.session.target) {
        await this.owner.flush();
        if (this.panel?.paper === p) this.panel.draw();
      }
      show(tr("✓ Reading notes saved", "✓ 阅读笔记已自动保存"));
    } catch (e) {
      show(tr("Save failed · Retry", "保存失败 · 点击重试"));
      warn(
        tr("Could not save reading notes. ", "阅读笔记未保存：") +
          (e instanceof Error ? e.message : String(e)),
      );
    }
  }
  async endLog() {
    const current = this.log;
    if (!current) return;
    await this.checkpoint();
    if (current === this.log) this.log = undefined;
  }
  constructor(
    leaf: WorkspaceLeaf,
    public owner: Reader,
  ) {
    super(leaf);
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return tr("AI Reading", "AI 精读");
  }
  getIcon() {
    return "book-open-check";
  }
  async onOpen() {
    const o = this.owner;
    this.closed = false;
    this.panel = new Panel(this.contentEl, {
      settings: o.data.settings,
      configure: () => o.configure(),
      pick: () => this.pick(),
      resume: () => this.resume(),
      library: () => this.library(),
      catalog: () => o.browse(),
      current: () => o.start(),
      persist: () => {
        o.persist();
        this.scheduleNote();
      },
      checkpoint: () => {
        if (this.log) void this.checkpoint();
        else if (this.panel.paper) void this.beginLog(this.panel.paper);
      },
      finishReading: () => {
        const s = this.panel.paper?.session;
        if (s && s.stage !== "organized") {
          s.stage = "read";
          o.persist();
        }
        if (this.log) void this.checkpoint();
        else if (this.panel.paper) void this.beginLog(this.panel.paper);
      },
      open: (page) => attempt(() => this.openSource(page)),
      note: () =>
        attempt(async () => {
          const p = this.panel.paper!,
            f = this.app.vault.getFileByPath(p.session.target || "");
          if (f) await this.openNote(f);
          else this.review("", []);
        }),
      ask: (p, signal) => {
        if (p.provider && p.secret && p.secret !== keyId(p.provider, p.base))
          throw Error(
            tr(
              "The API URL changed. Enter your key again.",
              "接口地址已改变，请重新配置密钥。",
            ),
          );
        const key = p.secret ? this.app.secretStorage.getSecret(p.secret) : "";
        if (p.secret && !key)
          throw Error(
            tr(
              "Key not found. Select it again in settings.",
              "找不到模型密钥，请在设置中重新选择。",
            ),
          );
        return (m, f) =>
          complete(
            {
              ...p,
              ...{ lang: o.data.settings.lang, folder: o.data.settings.folder },
            },
            key || "",
            m,
            signal,
            f,
          );
      },
      vocabulary: () => {
        const paper = this.panel.paper!;
        const { index } = tagLibrary(this.app, o.data.settings);
        const current = tagsOf(
          this.app,
          this.app.vault.getFileByPath(paper.session.target || ""),
        );
        return index.vocabulary(
          current,
          paper.doc
            .slice(0, 4)
            .map((p) => p.text)
            .join(" "),
        );
      },
      reviewTags: (tags) => this.review("", [], tags, true),
      review: (text, turns, tags) => this.review(text, turns, tags),
    });
    this.scheduleRestore();
  }
  async onClose() {
    this.closed = true;
    window.clearTimeout(this.restoreTimer);
    this.panel?.dispose();
    await this.endLog();
    this.owner.bubble?.remove();
    this.owner.persist();
  }
  catalog() {
    return catalog(this.app, this.owner.data.settings);
  }
  async openNote(file: TFile) {
    const leaf = this.owner.sourceView(file.path)?.leaf;
    if (leaf) await this.app.workspace.revealLeaf(leaf);
    else await this.app.workspace.getLeaf("tab").openFile(file);
  }
  library() {
    const dialog = new Dialog(this.app, tr("Last read", "最近阅读")),
      box = dialog.contentEl;
    const records = Object.values(this.owner.data.records).sort(
      (a, b) => (b.updated || 0) - (a.updated || 0),
    );
    if (!records.length)
      el(
        box,
        "p",
        "air-muted",
        tr(
          "No history yet. Import a paper or open a source file in this vault.",
          "还没有阅读记录，导入文献或打开库内原文即可开始。",
        ),
      );
    for (const r of records) {
      const f = this.app.vault.getFileByPath(r.path);
      const count = r.turns.filter((t) => t.keep && !t.saved).length;
      const status = [
        r.page ? tr("p. ", "第 ") + r.page + tr("", " 页") : "",
        count ? count + tr(" to review", " 条待整理") : "",
        r.target ? tr("Note linked", "已关联笔记") : tr("Reading", "阅读中"),
      ]
        .filter(Boolean)
        .join(" · ");
      new Setting(box)
        .setName(f?.basename || r.path)
        .setDesc(status)
        .addButton((b) =>
          b
            .setButtonText(
              f ? tr("Resume", "继续") : tr("Source missing", "原文缺失"),
            )
            .setDisabled(!f)
            .onClick(() => {
              if (f) {
                dialog.close();
                attempt(() => this.read(f, true));
              }
            }),
        );
    }
    dialog.open();
  }
  resume() {
    const d = this.owner.data,
      f = this.app.vault.getFileByPath(d.records[d.last || ""]?.path || "");
    if (f) attempt(() => this.read(f, true));
    else new Notice(tr("No papers to resume.", "没有可恢复的文献。"));
  }
  async openSource(page?: number, resume = false) {
    const p = this.panel.paper!,
      v = this.owner.sourceView(p.path),
      w = this.app.workspace;
    const source = this.app.vault.getFileByPath(p.path);
    if (!source)
      throw Error(tr("The source was moved or deleted.", "原文已移动或删除。"));
    const session = p.session as RecordData;
    const at = page || (resume ? session.page : undefined),
      top = resume ? session.line : undefined;
    const leaf = v?.leaf || w.getLeaf("tab");
    if (!v) await leaf.openFile(source);
    await w.revealLeaf(leaf);
    w.setActiveLeaf(leaf, { focus: true });
    if (at) {
      leaf.setEphemeralState({ subpath: "#page=" + at });
      session.page = at;
      this.owner.persist();
    }
    if (top !== undefined && leaf.view instanceof MarkdownView)
      leaf.view.editor.scrollTo(null, top);
  }
  async ensure(path: string) {
    await ensureFolders(this.app.vault, [path]);
  }
  pick() {
    const input = el(this.contentEl, "input");
    input.hidden = true;
    input.type = "file";
    input.accept = ".pdf";
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (file) attempt(() => this.importPdf(file));
    };
    input.oncancel = () => input.remove();
    input.click();
  }
  async importPdf(file: File) {
    const vault = this.app.vault,
      bytes = await file.arrayBuffer(),
      id = hash(bytes);
    if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes("%PDF-"))
      throw Error(tr("Choose a valid PDF.", "请选择有效 PDF。"));
    const sources = new Set([
      ...scopedFiles(this.app, this.owner.data.settings.pdfs),
      ...this.catalog().flatMap((item) => item.pdfs),
    ]);
    for (const f of sources) {
      if (f.extension.toLowerCase() !== "pdf" || f.stat.size !== file.size)
        continue;
      if (hash(await vault.readBinary(f)) === id) {
        new Notice(
          tr(
            "This PDF is already in the vault. Opening the existing file.",
            "库中已有相同 PDF，直接打开。",
          ),
        );
        await this.read(f, true);
        return;
      }
    }
    const dialog = new Dialog(this.app, tr("Import paper", "导入文献")),
      folder = libraryPath(this.owner.data.settings.pdfs),
      notes = libraryPath(this.owner.data.settings.folder);
    el(
      dialog.contentEl,
      "p",
      "",
      folder + " / " + (file.size / 1048576).toFixed(1) + " MB",
    );
    if (file.size > 30000000)
      el(
        dialog.contentEl,
        "p",
        "",
        tr(
          "This file exceeds 30 MB. Consider keeping a stable source link. Continuing copies the full PDF to this vault.",
          "此文件大于 30 MB，建议优先保留稳定来源链接。继续将复制完整 PDF 到当前库。",
        ),
      );
    let name = safeTitle(file.name.replace(/\.pdf$/i, ""));
    new Setting(dialog.contentEl)
      .setName(tr("Source filename", "原文文件名"))
      .addText((t) =>
        t.setValue(name).onChange((v) => {
          name = v;
        }),
      );
    el(
      dialog.contentEl,
      "p",
      "air-muted",
      tr(
        "Copy this file into the vault. Notes will be saved in “",
        "复制一份到库内。笔记保存到「",
      ) +
        notes +
        tr(
          "”. Missing folders are created automatically. No model required.",
          "」。缺少的目录会自动创建，无需配置模型。",
        ),
    );
    let suggest = false;
    const settings = this.owner.data.settings;
    if (
      settings.suggestTags !== false &&
      settings.enabled !== false &&
      this.panel.profile("note")?.model
    ) {
      new Setting(dialog.contentEl)
        .setName(tr("Suggest tags after import", "导入后推荐标签"))
        .setDesc(
          tr(
            "Sends up to 4,000 opening characters and library tag names to the summary model. Review before saving.",
            "将开头最多 4000 字符和文献库标签名发送给整理模型，确认后才保存。",
          ),
        )
        .addToggle((t) =>
          t.setValue(false).onChange((value) => {
            suggest = value;
          }),
        );
    }
    dialog.action(tr("Import and read", "导入并阅读"), async () => {
      const path = folder + "/" + safeTitle(name) + ".pdf";
      if (vault.getAbstractFileByPath(path))
        throw Error(
          tr(
            "A different file has the same name. Check the version and rename it.",
            "已有同名但内容不同的文件，请核对版本并改名。",
          ),
        );
      await prepareLibrary(vault, { folder: notes, pdfs: folder });
      const f = await vault.createBinary(path, bytes);
      await this.read(f, true);
      if (
        suggest &&
        this.panel.paper?.path === path &&
        this.panel.paper.session.target
      )
        void this.panel.suggestOnImport();
    });
    dialog.open();
  }
  async read(file: TFile, resume = false, target?: string) {
    if (!valid(file)) return;
    if (this.loading || this.panel.busy) {
      new Notice(
        tr(
          "Finish or stop the current task first.",
          "请先完成或停止当前处理。",
        ),
      );
      return;
    }
    this.loading = true;
    try {
      const o = this.owner,
        d = o.data,
        v = this.app.vault;
      if (file.extension.toLowerCase() === "md") {
        const { pdfs } = entry(this.app, file);
        const linked =
          file.path.startsWith(d.settings.folder + "/") ||
          d.settings.extraNotes?.includes(file.path) ||
          Object.values(d.records).some((r) => r.target === file.path);
        const noteTarget = linked ? file.path : undefined;
        if (pdfs.length > 1) {
          const dialog = new Dialog(
            this.app,
            tr("Choose source · ", "选择原文 · ") + file.basename,
          );
          for (const f of pdfs)
            new Setting(dialog.contentEl).setName(f.basename).addButton((b) =>
              b.setButtonText(tr("Read", "阅读")).onClick(() => {
                dialog.close();
                attempt(() => this.read(f, true, noteTarget));
              }),
            );
          dialog.open();
          return;
        }
        const src =
          pdfs[0]?.path ||
          Object.values(d.records).find((r) => r.target === file.path)?.path;
        const original = src && v.getFileByPath(src);
        if (original && valid(original) && original !== file) {
          target = noteTarget;
          file = original;
          resume = true;
        }
      }
      this.panel.status(tr("Reading locally · ", "正在本地读取 ") + file.name);
      const pdf = file.extension.toLowerCase() === "pdf";
      const data = pdf
        ? await v.readBinary(file)
        : sourceText(await v.read(file));
      const previous =
        !pdf && Object.entries(d.records).find(([, r]) => r.path === file.path);
      const id = pdf
        ? hash(data)
        : previous
          ? previous[0]
          : hash("md:" + file.path + ":" + Date.now());
      const pages = typeof data === "string" ? [data] : await extract(data);
      await this.endLog();
      const session = (d.records[id] ??= {
        path: file.path,
        turns: [],
        translations: [],
      });
      if (!pdf) {
        const fingerprint = hash(data);
        if (session.fingerprint !== fingerprint) {
          session.translations = [];
          session.translationKey = undefined;
        }
        session.fingerprint = fingerprint;
      }
      if (!target && !session.target && pdf) {
        const candidates = this.catalog().filter((item) =>
          item.pdfs.some((p) => p.path === file.path),
        );
        if (candidates.length === 1) target = candidates[0].note.path;
        if (candidates.length > 1) {
          const dialog = new Dialog(
            this.app,
            tr("Choose a note to save to", "选择要保存的文献笔记"),
          );
          for (const item of candidates)
            new Setting(dialog.contentEl)
              .setName(item.note.basename)
              .addButton((b) =>
                b
                  .setButtonText(tr("Save to this note", "保存到此笔记"))
                  .onClick(() => {
                    dialog.close();
                    attempt(() => this.read(file, true, item.note.path));
                  }),
              );
          dialog.open();
          return;
        }
      }
      if (target) session.target = target;
      session.stage ??= session.turns.some((t) => t.saved)
        ? "organized"
        : "reading";
      session.path = file.path;
      if (pdf) session.pages = pages.length;
      session.updated = Date.now();
      d.last = id;
      o.persist();
      const paper = readingPaper(file, session, pages);
      this.panel.bind(paper);
      await this.beginLog(paper);
      const source = o.sourceView(file.path);
      if (resume || !source) await this.openSource(undefined, true);
      else await this.app.workspace.revealLeaf(source.leaf);
    } catch (e) {
      this.panel.status(tr("Could not read the file", "读取失败"));
      throw e;
    } finally {
      this.loading = false;
    }
  }
  review(
    text: string,
    turns: Turn[],
    suggestions: string[] = [],
    tagsOnly = false,
  ) {
    const p = this.panel.paper!,
      s = p.session,
      v = this.app.vault,
      folder = folderPath(this.owner.data.settings.folder);
    const dialog = new Dialog(
        this.app,
        tagsOnly
          ? tr("Review tags", "确认文献标签")
          : text
            ? tr("Review before saving", "整理文献 · 确认写入")
            : tr("Link a reading note", "关联文献记录"),
      ),
      box = dialog.contentEl;
    el(box, "p", "air-muted", p.path + " · " + p.coverage);
    let existing = s.target && v.getFileByPath(s.target) ? s.target : "";
    const catalogItems = this.catalog();
    const settings = this.owner.data.settings;
    const { index } = tagLibrary(this.app, settings, catalogItems);
    const list = catalogItems
      .map((item) => item.note)
      .filter((f) => f.path !== p.path || f.path === existing);
    const linked = existing && v.getFileByPath(existing);
    if (linked && !list.includes(linked)) list.unshift(linked);
    const select = el(box, "select", "air-wide");
    el(
      select,
      "option",
      "",
      tr("＋ New reading note", "＋ 新建文献笔记"),
    ).value = "";
    for (const f of list) el(select, "option", "", f.path).value = f.path;
    select.value = existing;
    const title = el(box, "input", "air-wide");
    title.value = p.title;
    title.hidden = !!existing;
    const info = el(box, "p", "air-muted");
    const picker = el(box, "div");
    let selectedTags = (): string[] => [];
    if (tagsOnly) {
      select.disabled = true;
      info.hidden = true;
    }
    const sync = () => {
      existing = select.value;
      title.hidden = !!existing;
      info.textContent =
        existing && !text
          ? tr("Check that the sources match.", "请确认原文一致。")
          : existing
            ? tr(
                "The summary is appended. Checked tags are added to the note’s topic property.",
                "总结追加在笔记末尾，勾选的标签加入笔记的领域属性。",
              )
            : tr("Save in ", "写入 ") +
              folder +
              tr(
                ". Check for an existing note for this paper first.",
                "，请先核对是否已有同篇笔记。",
              );
      if (text || tagsOnly)
        selectedTags = tagPicker(
          picker,
          index,
          settings.tagRules || [],
          tagsOf(this.app, v.getFileByPath(existing)),
          suggestions,
        );
    };
    select.onchange = sync;
    sync();
    const body = el(box, "textarea", "air-review");
    body.value = text;
    body.hidden = !text;
    dialog.action(
      tagsOnly
        ? tr("Save tags", "保存标签")
        : text
          ? tr("Confirm and save", "确认写入")
          : tr("Link note", "建立关联"),
      async () => {
        const name = existing ? "" : safeTitle(title.value);
        const path = existing || folder + "/" + name + ".md";
        const tags = selectedTags();
        if (tagsOnly && (!existing || !tags.length)) return;
        if (
          (path === p.path && s.target !== p.path) ||
          !v.getFileByPath(p.path)
        )
          throw Error(
            tr(
              "Check the source and destination path.",
              "请核对原文及目标路径。",
            ),
          );
        if (text && !body.value.trim())
          throw Error(tr("The note is empty.", "笔记为空。"));
        const id = hash(p.path + body.value);
        const append = (old: string) =>
          text ? appendOnce(old, id, body.value) : old;
        if (existing) {
          const f = v.getFileByPath(existing);
          if (!f)
            throw Error(
              tr("The destination file has moved.", "目标文件已移动。"),
            );
          if (!valid(f) || f.extension !== "md")
            throw Error(
              tr(
                "Choose a valid Markdown note.",
                "请选择有效的 Markdown 笔记。",
              ),
            );
          if (tags.length)
            await this.app.fileManager.processFrontMatter(
              f,
              (fm: Record<string, unknown>) =>
                addNoteTags(fm, tags, index, tr("topics", "领域")),
            );
          if (text) await v.process(f, append);
        } else {
          if (v.getAbstractFileByPath(path))
            throw Error(
              tr(
                "A note with this name exists. Check it and select it from the list.",
                "同名笔记已存在，请核对后从列表中选择。",
              ),
            );
          await this.ensure(folder);
          await v.create(path, append(header(name, p.path, tags)));
        }
        s.target = path;
        if (text) s.stage = "organized";
        for (const t of turns) t.saved = true;
        await this.owner.flush();
        this.owner.refresh();
        new Notice(
          (tagsOnly
            ? tr("Tags saved · ", "标签已保存 · ")
            : tr("Linked · ", "已关联 ")) + path,
        );
      },
    );
    dialog.open();
  }
}
