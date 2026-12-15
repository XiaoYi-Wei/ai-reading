import { randomUUID } from "node:crypto";
import {
  ref,
  header,
  safeTitle,
  folderPath,
  type Part,
  type Turn,
  type Session,
} from "./core.ts";

export type ReadSource = {
  title: string;
  path: string;
  doc: Part[];
  session: Session & { page?: number; pages?: number };
};
type Store = {
  exists: (path: string) => boolean;
  create: (path: string, body: string) => Promise<void>;
  update: (path: string, change: (text: string) => string) => Promise<void>;
};
const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) =>
  d.getFullYear() +
  "-" +
  pad(d.getMonth() + 1) +
  "-" +
  pad(d.getDate()) +
  " " +
  pad(d.getHours()) +
  ":" +
  pad(d.getMinutes());
const normalize = (s: string) => s.replace(/\r\n/g, "\n");
function plain(s: string) {
  // Auto-saved model and document text must not load embeds or execute note plugins.
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\\[\]*_~#|=!$\x60])/g, "\\$1")
    .replace(/\r?\n/g, "\n> ");
}
function detail(t: Turn, path: string) {
  const rows: string[] = [];
  if (t.quote)
    rows.push("原文 " + ref(path, t.quote.page) + " · " + plain(t.quote.text));
  if (t.kind === "chat") rows.push("我的问题 · " + plain(t.question));
  if (t.answer)
    rows.push(
      (t.kind === "translation" ? "AI 翻译" : "AI 回答") +
        " · " +
        plain(t.answer),
    );
  if (t.thought) rows.push("我的想法 · " + plain(t.thought));
  return rows.join("\n>\n> ");
}
export function sourceText(s: string) {
  return s
    .replace(
      /<!-- air-log:[a-f0-9-]+ -->[\s\S]*?<!-- \/air-log:[a-f0-9-]+ -->/g,
      "",
    )
    .trim();
}
export class ReadingLog {
  readonly started: Date;
  private first: number;
  private id = randomUUID();
  private last = "";
  private file = "";
  private chain: Promise<void> = Promise.resolve();
  private initial = new Map<Turn, string>();
  readonly paper: ReadSource;
  private store: Store;
  private folder: string;
  constructor(
    paper: ReadSource,
    store: Store,
    folder: string,
    now = new Date(),
  ) {
    this.paper = paper;
    this.store = store;
    this.folder = folder;
    this.started = now;
    this.first = paper.session.page || 1;
    for (const t of paper.session.turns)
      this.initial.set(t, JSON.stringify([t.thought, t.keep]));
  }
  private body() {
    const { path, session: s, doc } = this.paper;
    const pdf = /\.pdf$/i.test(path);
    const page = pdf ? s.page || 1 : undefined;
    const current = s.turns.filter(
      (t) => this.initial.get(t) !== JSON.stringify([t.thought, t.keep]),
    );
    const checkpoint = page
      ? (this.first !== page ? "起始 " + ref(path, this.first) + " · " : "") +
        "停留在 " +
        ref(path, page) +
        (s.pages ? " / 共 " + s.pages + " 页" : "")
      : s.target === path
        ? "浏览文献笔记"
        : "阅读 " + ref(path);
    const lines = ["### 阅读笔记 · " + stamp(this.started), "", checkpoint];
    const excerpt =
      page &&
      doc
        .find((p) => p.page === page)
        ?.text.replace(/\s+/g, " ")
        .trim();
    if (excerpt && !current.length)
      lines.push(
        "",
        "> [!quote]- 停留页原文节选",
        "> " + plain(excerpt.slice(0, 240)) + (excerpt.length > 240 ? "…" : ""),
      );
    if (current.length) {
      lines.push(
        "",
        "> [!note]- 本次摘录、划译与讨论 · " + current.length + " 条",
        "> " + current.map((t) => detail(t, path)).join("\n>\n> ---\n>\n> "),
      );
    }
    return lines.join("\n");
  }
  save() {
    const work = this.chain.then(() => this.commit());
    this.chain = work.catch(() => {});
    return work;
  }
  private async commit() {
    const p = this.paper,
      s = p.session;
    const folder = folderPath(this.folder);
    const title = safeTitle(p.title);
    const body = this.body();
    let dest = s.target;
    if (!dest) {
      const stem = folder + "/" + title;
      dest = stem + ".md";
      let ordinal = 1;
      while (dest === p.path || this.store.exists(dest)) {
        dest = stem + " (文献 " + ++ordinal + ").md";
        if (ordinal > 999) throw Error("找不到可用的笔记文件名。");
      }
    }
    if (dest === this.file && body === this.last && this.store.exists(dest))
      return;
    const wrap = (text: string) =>
      "<!-- air-log:" +
      this.id +
      " -->\n" +
      text +
      "\n<!-- /air-log:" +
      this.id +
      " -->";
    const change = (old: string) => {
      const nl = old.includes("\r\n") ? "\r\n" : "\n";
      const format = (s: string) => normalize(s).replace(/\n/g, nl);
      if (this.last && this.file === dest) {
        const previous = format(wrap(this.last));
        const at = old.indexOf(previous);
        if (at !== -1)
          return (
            old.slice(0, at) +
            format(wrap(body)) +
            old.slice(at + previous.length)
          );
        // The user edited the block. Preserve the edit and start a new block.
        this.id = randomUUID();
      }
      return old + nl + nl + format(wrap(body)) + nl;
    };
    if (s.target) {
      if (!this.store.exists(dest))
        throw Error("已关联的笔记找不到，请重新关联。");
      await this.store.update(dest, change);
    } else {
      let initial = header(title, p.path);
      const abstract = p.doc
        .slice(0, 3)
        .filter((part) => part.page === p.doc[0]?.page)
        .map((d) => d.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .match(
          /(?:\babstract\b|摘\s*要)\s*[:—.-]?\s*(.{1,}?)(?=\s*(?:\bkey\s*words\b|\b(?:1|I)\.?\s+(?:introduction|motivation|background|overview|related work)\b|\bindex terms\b|关键词|1\.?\s*(?:引言|背景|绪论))|$)/i,
        )?.[1];
      if (abstract && abstract.trim().length >= 30)
        initial +=
          "\n## 原文摘要节选\n\n> " +
          plain(abstract.slice(0, 600)) +
          (abstract.length > 600 ? "…" : "") +
          "\n";
      await this.store.create(dest, change(initial));
      s.target = dest;
    }
    this.file = dest;
    this.last = body;
  }
}
