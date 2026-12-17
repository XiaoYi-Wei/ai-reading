import { tr, currentSkill, language, languageLabel } from "./i18n.ts";
import { setIcon } from "obsidian";
import { el, btn } from "./panel.ts";

import { tagColor, type TagRule } from "./tags.ts";
export type LibraryItem = {
  title: string;
  path: string;
  note?: string;
  pdfs: string[];
  online: boolean;
  year: string;
  topics: string[];
  search: string;
  edited: number;
  recent?: {
    path: string;
    page?: number;
    pages?: number;
    updated: number;
    pending: number;
    stage?: "reading" | "read" | "organized";
  };
};
export type LibraryActions = {
  tags?: () => void;
  rules?: () => TagRule[];
  toggleLanguage?: () => void;
  read: (item: LibraryItem, resume: boolean) => void;
  note: (path: string) => void;
  settings: () => void;
  directories: () => void;
  prepare: () => Promise<void>;
  sample: () => Promise<void>;
  pick: () => void;
  drop: (file: File) => void;
  refresh: () => void;
};
const kind = (e: LibraryItem) =>
  e.pdfs.length ? "pdf" : e.online ? "link" : "note";
const stage = (e: LibraryItem) =>
  e.recent?.stage ?? (e.recent ? "reading" : "unread");
const stages = () => ({
  unread: tr("Unread", "未读"),
  reading: tr("Reading", "在读"),
  read: tr("Read", "已读"),
  organized: tr("Summarized", "已整理"),
});
const compare = (a: LibraryItem, b: LibraryItem) =>
  a.title.localeCompare(b.title, language(), { numeric: true });
export function filterItems(
  items: LibraryItem[],
  query: string,
  scope: string,
  topic: string,
  sort: string,
  progress = "",
) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return items
    .filter(
      (e) =>
        (!scope ||
          scope === kind(e) ||
          (scope === "recent" && e.recent) ||
          (scope === "pending" && e.recent?.pending)) &&
        (!topic || e.topics.includes(topic)) &&
        (!progress || stage(e) === progress) &&
        words.every((w) => e.search.includes(w)),
    )
    .sort((a, b) => {
      if (sort === "title") return compare(a, b);
      if (sort === "year")
        return Number(b.year || 0) - Number(a.year || 0) || compare(a, b);
      if (sort === "read")
        return (
          (b.recent?.updated || 0) - (a.recent?.updated || 0) || compare(a, b)
        );
      return b.edited - a.edited || compare(a, b);
    });
}
function icon(parent: HTMLElement, id: string) {
  const i = el(parent, "span", "arh-icon");
  setIcon(i, id);
  i.setAttribute("aria-hidden", "true");
  return i;
}
function action(
  parent: HTMLElement,
  id: string,
  label: string,
  fn: () => void,
  cls = "",
  only = false,
) {
  const b = btn(parent, "", fn, cls);
  icon(b, id);
  if (!only) el(b, "span", "", label);
  b.setAttribute("aria-label", label);
  b.title = label;
  return b;
}
function options(
  parent: HTMLElement,
  name: string,
  list: [string, string][],
  chosen: string,
  change: (s: string) => void,
) {
  const select = el(parent, "select");
  select.setAttribute("aria-label", name);
  for (const [id, title] of list) el(select, "option", "", title).value = id;
  select.value = chosen;
  select.onchange = () => change(select.value);
  return select;
}
function cover(parent: HTMLElement, index: number) {
  const tile = el(parent, "span", "arh-cover c" + index);
  const svg = tile.ownerDocument.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  svg.setAttribute("viewBox", "0 0 76 96");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 17; i++) {
    const line = svg.ownerDocument.createElementNS(svg.namespaceURI, "path");
    line.setAttribute(
      "d",
      [
        "M -5 " +
          (36 + 3 * i) +
          " Q 16 " +
          (99 - i * 2) +
          " 43 " +
          (47 + 2 * i) +
          " T 90 " +
          (13 + i * 4),
        "M " +
          (i * 5 - 20) +
          " 100 Q " +
          (12 + i * 3) +
          " 44 " +
          (90 - i * 2) +
          " 8",
        "M -5 " +
          (18 + i * 4) +
          " C 29 " +
          (82 + i) +
          " 42 " +
          (-3 + i * 2) +
          " 84 " +
          (48 + i * 4),
      ][index % 3],
    );
    line.setAttribute("stroke", "currentColor");
    line.setAttribute("stroke-width", ".85");
    svg.append(line);
  }
  tile.append(svg);
}
export class Home {
  items: LibraryItem[] = [];
  query = "";
  scope = "";
  topic = "";
  sort = "edited";
  progress = "";
  search: HTMLInputElement;
  recent: HTMLElement;
  list: HTMLElement;
  bar: HTMLElement;
  count: HTMLElement;
  state: HTMLElement;
  tabs: HTMLElement;
  welcome: HTMLElement;
  tools: HTMLElement;
  private lastGuide = "";
  constructor(
    public root: HTMLElement,
    public actions: LibraryActions,
  ) {
    root.replaceChildren();
    root.classList.add("arh");
    const wrap = el(root, "div", "arh-wrap");
    const top = el(wrap, "div", "arh-top");
    const mark = el(top, "div", "arh-mark");
    icon(mark, "book-open");
    el(top, "h1", "", tr("Library", "文献库"));
    this.count = el(top, "span", "arh-count");
    if (actions.tags)
      action(
        top,
        "tags",
        tr("Manage tags", "管理标签"),
        actions.tags,
        "arh-manage",
      );
    if (actions.toggleLanguage)
      action(
        top,
        "languages",
        languageLabel(),
        actions.toggleLanguage,
        "arh-language",
      );
    action(
      top,
      "settings-2",
      tr("Settings", "设置"),
      actions.settings,
      "arh-gear",
      true,
    );
    action(
      top,
      "plus",
      tr("Import paper", "导入文献"),
      actions.pick,
      "arh-primary",
    );
    this.state = el(wrap, "div", "arh-status");
    this.state.setAttribute("role", "status");
    this.welcome = el(wrap, "section", "arh-welcome");
    this.recent = el(wrap, "div", "arh-recent");
    const tools = (this.tools = el(wrap, "div", "arh-tools"));
    const finder = el(tools, "div", "arh-search");
    icon(finder, "search");
    const search = (this.search = el(finder, "input"));
    search.placeholder = tr(
      "Search by title, tag, year or DOI",
      "搜索标题、标签、年份或 DOI",
    );
    search.type = "search";
    search.setAttribute("aria-label", tr("Search library", "搜索文献"));
    search.oninput = () => {
      this.query = search.value;
      this.results();
    };
    search.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        this.list.querySelector<HTMLButtonElement>("button.arh-title")?.click();
      }
      if (e.key === "Escape") {
        search.value = this.query = "";
        this.results();
      }
    };
    this.bar = el(tools, "div", "arh-filters");
    this.tabs = el(wrap, "div", "arh-tabs");
    this.list = el(wrap, "div", "arh-list");
    const accepts = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    root.ondragover = (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      root.addClass("arh-drag");
    };
    root.ondragleave = (e) => {
      if (!root.contains(e.relatedTarget as Node)) root.removeClass("arh-drag");
    };
    root.ondrop = (e) => {
      root.removeClass("arh-drag");
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const files = e.dataTransfer!.files;
      if (files.length !== 1 || !files[0].name.toLowerCase().endsWith(".pdf")) {
        this.state.textContent = tr(
          "Drop one PDF at a time.",
          "请一次拖入一份 PDF。",
        );
        return;
      }
      this.state.textContent = "";
      actions.drop(files[0]);
    };
    root.onkeydown = (e) => {
      if (
        !this.tools.hidden &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        e.stopPropagation();
        search.focus();
        search.select();
      }
    };
  }
  guide(
    info: {
      folder: string;
      pdfs: string;
      online: boolean;
      missing: boolean;
      error: string;
    },
    empty: boolean,
  ) {
    const key = JSON.stringify([info, empty]);
    if (this.lastGuide === key) return;
    this.lastGuide = key;
    const box = this.welcome;
    box.replaceChildren();
    this.tools.hidden = this.tabs.hidden = this.list.hidden = empty;
    box.hidden = !empty && !info.error;
    if (box.hidden) return;
    const intro = el(box, "div", "arh-intro");
    icon(
      intro,
      info.error
        ? "alert-circle"
        : info.missing
          ? "folder-plus"
          : "folder-check",
    );
    el(
      intro,
      "span",
      "",
      info.error
        ? tr("Check your folders", "目录需要调整")
        : info.missing
          ? tr("Quick start", "快速开始")
          : tr("Folders ready", "目录已就绪"),
    );
    el(
      box,
      "h2",
      "",
      info.error || tr("Start with your first paper", "从第一篇文献开始"),
    );
    el(
      box,
      "p",
      "",
      info.error
        ? tr(
            "Choose different folders. Your existing files will stay in place.",
            "请调整目录，原文件会保留。",
          )
        : tr(
            "Drop a PDF here or choose Import paper. Every session saves a note, even if you ask no questions.",
            "拖入 PDF，或点击右上角「导入文献」。每次阅读都会保存一条笔记，即使没有提问。",
          ),
    );
    const paths = el(box, "div", "arh-paths");
    for (const [label, path] of [
      [tr("PDF files", "PDF 原文"), info.pdfs],
      [tr("Reading notes", "阅读笔记"), info.folder],
    ]) {
      const row = el(paths, "div");
      el(row, "span", "", label);
      el(row, "strong", "", path);
    }
    const row = el(box, "div", "arh-start");
    const run = (name: string, fn: () => Promise<void>, primary = false) => {
      const button = btn(
        row,
        name,
        async () => {
          button.disabled = true;
          this.state.textContent = "";
          try {
            await fn();
          } catch (e) {
            this.state.textContent = e instanceof Error ? e.message : String(e);
          } finally {
            button.disabled = false;
          }
        },
        primary ? "arh-primary" : "arh-text",
      );
    };
    if (info.missing && !info.error)
      run(tr("Create folders", "一键创建目录"), this.actions.prepare, true);
    if (!info.error && !info.missing)
      action(
        row,
        "file-plus",
        tr("Import PDF", "导入 PDF"),
        this.actions.pick,
        "arh-primary",
      );
    btn(
      row,
      tr("Use existing folders", "使用已有目录"),
      this.actions.directories,
      "arh-text",
    );
    if (!info.error)
      run(tr("Try a sample", "创建试读示例"), this.actions.sample);
    if (this.actions.tags)
      btn(
        box,
        tr("Optional · Add research interests", "选填 · 添加研究方向"),
        this.actions.tags,
        "arh-text",
      );
    if (!info.error)
      el(
        box,
        "small",
        "",
        info.missing
          ? tr(
              "Importing or trying the sample creates missing folders. The sample adds one Markdown file to your notes folder.",
              "导入或试读时也会自动建目录。试读会在笔记目录新增一篇 Markdown。",
            )
          : tr(
              "The sample adds one Markdown file to your notes folder.",
              "试读会在笔记目录新增一篇 Markdown。",
            ),
      );
    const ai = el(box, "div", "arh-optional");
    icon(ai, info.online ? "sparkles" : "shield-check");
    el(
      ai,
      "span",
      "",
      info.online
        ? tr(
            "AI is enabled. Check confidentiality requirements before translating or discussing a paper.",
            "模型已启用，请按文献保密要求使用翻译与讨论。",
          )
        : tr(
            "Read, clip and save offline. Connect a model for translation or discussion.",
            "离线可阅读、摘录和保存。需要翻译或讨论时再连接模型。",
          ),
    );
    btn(
      ai,
      info.online
        ? tr("Model settings", "模型设置")
        : tr("Configure models", "配置模型"),
      this.actions.settings,
      "arh-text",
    );
    const details = el(box, "details");
    el(
      details,
      "summary",
      "",
      tr(
        "Built-in skill · Library and reading history",
        "内置 Skill · 文献库与阅读记录",
      ),
    );
    for (const text of [currentSkill().setup, currentSkill().record])
      el(details, "p", "", text);
  }
  update(items: LibraryItem[]) {
    const y = this.root.scrollTop;
    this.items = items;
    this.count.textContent = items.length + tr("", " 条");
    const recent = items
      .filter((e) => e.recent)
      .sort((a, b) => b.recent!.updated - a.recent!.updated)
      .slice(0, 3);
    this.recent.replaceChildren();
    if (recent.length) {
      const row = el(this.recent, "div", "arh-section");
      el(row, "h2", "", tr("Continue reading", "继续阅读"));
      btn(
        row,
        tr("Reading history ›", "阅读历史 ›"),
        () => {
          this.scope = "recent";
          this.progress = "";
          this.sort = "read";
          this.topic = "";
          this.search.value = this.query = "";
          this.update(this.items);
          this.search.focus();
        },
        "arh-text",
      );
      const cards = el(this.recent, "div", "arh-cards");
      recent.forEach((item, i) => {
        const r = item.recent!,
          b = btn(cards, "", () => this.actions.read(item, true), "arh-card");
        b.title = tr("Resume · ", "继续阅读 · ") + item.title;
        cover(b, i);
        const body = el(b, "span", "arh-card-body");
        el(body, "strong", "", item.title);
        const meta = el(body, "span", "arh-card-meta");
        el(
          meta,
          "span",
          "",
          r.page
            ? tr("p. ", "第 ") +
                r.page +
                tr("", " 页") +
                (r.pages ? " / " + r.pages + tr("", " 页") : "")
            : tr("Continue reading", "继续阅读"),
        );
        if (r.pending)
          el(
            meta,
            "span",
            "arh-pending",
            r.pending + tr(" to review", " 条待整理"),
          );
        icon(meta, "arrow-up-right");
      });
    }
    const topics = [...new Set(items.flatMap((i) => i.topics))].sort();
    if (!topics.includes(this.topic)) this.topic = "";
    this.bar.replaceChildren();
    options(
      this.bar,
      tr("Filter by tag", "筛选标签"),
      [
        ["", tr("All tags", "全部标签")],
        ...topics.map((t) => [t, t] as [string, string]),
      ],
      this.topic,
      (v) => {
        this.topic = v;
        this.results();
      },
    );
    options(
      this.bar,
      tr("Reading status", "阅读状态"),
      [["", tr("All statuses", "全部状态")], ...Object.entries(stages())],
      this.progress,
      (value) => {
        this.progress = value;
        this.results();
      },
    );
    options(
      this.bar,
      tr("Sort", "排序"),
      [
        ["edited", tr("Last updated", "最近更新")],
        ["read", tr("Last read", "最近阅读")],
        ["title", tr("Title", "标题排序")],
        ["year", tr("Publication year", "发表年份")],
      ],
      this.sort,
      (v) => {
        this.sort = v;
        this.results();
      },
    );
    action(
      this.bar,
      "refresh-cw",
      tr("Refresh library", "刷新文献库"),
      this.actions.refresh,
      "arh-refresh",
      true,
    );
    this.results();
    this.root.scrollTop = y;
  }
  results() {
    const items = filterItems(
      this.items,
      this.query,
      this.scope,
      this.topic,
      this.sort,
      this.progress,
    );
    this.tabs.replaceChildren();
    this.list.replaceChildren();
    for (const [scope, name] of [
      ["", tr("All", "全部")],
      ["pdf", tr("Local PDFs", "本地 PDF")],
      ["link", tr("Online links", "在线链接")],
      ["note", tr("Notes only", "仅笔记")],
      ["recent", tr("Previously read", "读过的")],
      ["pending", tr("To review", "待整理")],
    ]) {
      const b = btn(
        this.tabs,
        name,
        () => {
          this.scope = scope;
          this.results();
        },
        this.scope === scope ? "is-current" : "",
      );
      b.setAttribute("aria-pressed", String(this.scope === scope));
    }
    el(this.tabs, "span", "arh-total", items.length + tr("", " 条"));
    if (!items.length) {
      const box = el(this.list, "div", "arh-empty");
      icon(box, this.items.length ? "search-x" : "library");
      el(
        box,
        "strong",
        "",
        this.items.length
          ? tr("No matching papers", "没有符合条件的文献")
          : tr("Import your first paper", "导入第一篇文献"),
      );
      if (this.items.length)
        btn(
          box,
          tr("Clear filters", "清除筛选"),
          () => {
            this.search.value =
              this.progress =
              this.topic =
              this.scope =
              this.query =
                "";
            this.update(this.items);
          },
          "arh-text",
        );
      else
        btn(
          box,
          tr("Choose a PDF or drop it here", "选择 PDF 或拖入此处"),
          this.actions.pick,
          "arh-text",
        );
      return;
    }
    const header = el(this.list, "div", "arh-row arh-head");
    for (const t of [
      tr("Title", "文献名称"),
      tr("Tags", "标签"),
      tr("Year", "年份"),
      tr("Source", "来源"),
      "",
    ])
      el(header, "span", "", t);
    for (const item of items) {
      const row = el(this.list, "div", "arh-row");
      const title = btn(
        row,
        "",
        () => this.actions.read(item, false),
        "arh-title",
      );
      title.title = item.title;
      icon(
        title,
        item.pdfs.length ? "file-text" : item.online ? "globe" : "notebook-pen",
      );
      const text = el(title, "span", "arh-name");
      el(text, "span", "", item.title);
      el(text, "small", "arh-progress", stages()[stage(item)]);
      if (item.recent?.pending)
        el(
          text,
          "small",
          "arh-pending",
          item.recent.pending + tr(" to review", " 条待整理"),
        );
      const tags = el(row, "div", "arh-tags");
      for (const t of item.topics) {
        const chip = btn(
          tags,
          t,
          () => {
            this.topic = this.topic === t ? "" : t;
            this.update(this.items);
          },
          "art-pill art-c" + tagColor(t, this.actions.rules?.()),
        );
        chip.title = t;
        chip.setAttribute("aria-pressed", String(this.topic === t));
      }
      if (!item.topics.length) tags.textContent = "—";
      el(row, "span", "arh-year", item.year || "—");
      el(
        row,
        "span",
        "arh-type",
        item.pdfs.length
          ? item.pdfs.length === 1
            ? "PDF"
            : item.pdfs.length + tr(" PDFs", " 份 PDF")
          : item.online
            ? tr("Online links", "在线链接")
            : tr("Notes only", "仅笔记"),
      );
      if (item.note)
        action(
          row,
          "notebook-text",
          tr("View note", "查看笔记"),
          () => this.actions.note(item.note!),
          "arh-open",
          true,
        );
      else el(row, "span");
    }
  }
}
