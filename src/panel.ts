import { tr, profileLabel, currentSkill, type Locale } from "./i18n.ts";
import {
  parseTagResponse,
  tagContext,
  tagPrompt,
  type TagConfig,
} from "./tags.ts";
import {
  discussion,
  translation,
  summarize,
  section,
  label,
  type Part,
  type Session,
  type Turn,
  type Ask,
} from "./core.ts";

export type Role = "chat" | "translate" | "note";
export type Task = Role | "selection";
export type Profile = {
  name: string;
  base: string;
  model: string;
  secret: string;
  provider?: string;
  models?: string[];
};
export type Options = TagConfig & {
  locale?: Locale;
  profiles: Profile[];
  defaults: Record<Role, string>;
  lang: string;
  folder: string;
  pdfs: string;
  extraNotes?: string[];
  enabled?: boolean;
  provider?: string;
  selection?: string;
  autoTranslate?: boolean;
};
export function choices(s: Options): Profile[] {
  return s.profiles.flatMap((p) => [
    p,
    ...(p.models || [])
      .filter((id) => id !== p.model)
      .map((model) => ({ ...p, model, name: p.name + " · " + model })),
  ]);
}
export function selected(s: Options, r: Task) {
  const name =
    r === "selection" ? s.selection || s.defaults.translate : s.defaults[r];
  return choices(s).find((p) => p.name === name) || s.profiles[0];
}
export type Paper = {
  path: string;
  title: string;
  doc: Part[];
  coverage: string;
  session: Session;
  noteStatus?: string;
};
export type Host = {
  settings: Options;
  configure: () => void;
  pick: () => void;
  current: () => void;
  open: (page?: number) => void;
  persist: () => void;
  ask: (p: Profile, signal: AbortSignal) => Ask;
  review: (text: string, turns: Turn[], suggestions?: string[]) => void;
  vocabulary?: () => string[];
  reviewTags?: (tags: string[]) => void;
  note: () => void;
  resume: () => void;
  library: () => void;
  catalog?: () => void;
  checkpoint?: () => void;
  finishReading?: () => void;
};

export function el<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  cls = "",
  text = "",
) {
  const e = parent.ownerDocument.createElement(tag);
  e.className = cls;
  e.textContent = text;
  parent.appendChild(e);
  return e;
}
export function btn(
  parent: HTMLElement,
  text: string,
  click: () => void | Promise<void>,
  cls = "",
) {
  const b = el(parent, "button", cls, text);
  b.type = "button";
  b.onclick = () => {
    const result = click();
    if (result)
      return result.catch((e: unknown) => {
        b.title = fail(e);
        b.textContent = fail(e);
      });
  };
  return b;
}
const roles = (): Record<Role, string> => ({
  chat: tr("Discuss", "讨论"),
  translate: tr("Translate", "翻译"),
  note: tr("Saved", "收录"),
});
const fail = (e: unknown) => (e instanceof Error ? e.message : String(e));
const RECENT_TRANSLATIONS = 2;

function discussionTurns(session: Session) {
  const start = session.translationsClearedBefore ?? 0;
  return session.turns.filter(
    (t, i) => t.kind === "chat" || (t.kind === "translation" && i >= start),
  );
}

export class Panel {
  root: HTMLElement;
  host: Host;
  paper?: Paper;
  role: Role = "chat";
  quote?: Part;
  abort?: AbortController;
  private selectionTimer?: number;
  private translating = false;
  private translated = new WeakMap<Turn, string>();
  private expandedHistory = new WeakSet<Turn>();
  message = "";
  stream = "";
  prompt = "";
  scroll = 0;
  constructor(root: HTMLElement, host: Host) {
    this.root = root;
    this.host = host;
    root.classList.add("air");
    this.draw();
  }
  get busy() {
    return !!this.abort;
  }
  get acceptsSelection() {
    return !this.busy || this.translating;
  }
  cancelPending() {
    window.clearTimeout(this.selectionTimer);
    this.selectionTimer = undefined;
  }
  private supersede() {
    this.cancelPending();
    if (!this.translating) return;
    this.abort?.abort();
    this.abort = undefined;
    this.translating = false;
    this.stream = "";
  }
  queueTranslation(q: Part, valid: () => boolean) {
    if (
      !this.acceptsSelection ||
      !this.paper ||
      this.host.settings.autoTranslate === false
    )
      return;
    this.cancelPending();
    if (
      this.translating &&
      this.quote?.text === q.text &&
      this.quote.page === q.page
    )
      return;
    if (this.translating) {
      this.supersede();
      this.message = "";
      this.draw(true);
    }
    const paper = this.paper;
    this.selectionTimer = window.setTimeout(() => {
      this.selectionTimer = undefined;
      const settings = this.host.settings;
      if (
        !valid() ||
        this.busy ||
        this.paper !== paper ||
        settings.autoTranslate === false
      )
        return;
      const p = this.profile("selection");
      if (!p?.base || !p.model || settings.enabled === false) {
        this.status(
          tr(
            "Offline. Your selection stayed local. Enable a model in settings.",
            "离线中，未发送选中文字。可在设置中启用模型。",
          ),
        );
        return;
      }
      const key = JSON.stringify([p.base, p.model, settings.lang]);
      const turns = discussionTurns(paper.session);
      const hit = turns.find(
        (t) =>
          this.translated.get(t) === key &&
          t.quote?.text === q.text &&
          t.quote.page === q.page,
      );
      if (hit) {
        this.role = "chat";
        this.quote = q;
        this.message = "";
        this.expandedHistory.add(hit);
        this.draw();
        const index = turns.indexOf(hit);
        const entry =
          this.root.querySelectorAll<HTMLElement>(".air-entry")[index];
        entry?.scrollIntoView({ block: "nearest" });
        return;
      }
      this.select(q, "translate");
    }, 220);
  }
  bind(p: Paper) {
    this.supersede();
    this.abort?.abort();
    this.abort = undefined;
    this.paper = p;
    this.expandedHistory = new WeakSet();
    this.role = "chat";
    this.message = "";
    this.quote = undefined;
    this.prompt = p.session.draft || "";
    this.stream = "";
    this.draw(true);
  }
  dispose() {
    this.supersede();
    this.abort?.abort();
    this.abort = undefined;
  }
  get saved() {
    return this.paper?.session.turns.filter((t) => t.keep && !t.saved) || [];
  }
  status(s: string) {
    this.message = s;
    const box = this.root.querySelector(".air-status");
    if (box) box.textContent = s;
  }
  select(q: Part, action: "translate" | "chat" | "clip") {
    this.supersede();
    if (!this.paper || this.busy) return;
    this.message = "";
    if (action === "clip") {
      const s = this.paper.session;
      const old = s.turns.find(
        (t) =>
          t.quote?.text === q.text &&
          t.quote?.page === q.page &&
          t.kind === "clip",
      );
      if (old) old.keep = true;
      else
        s.turns.push({
          kind: "clip",
          question: "",
          answer: "",
          quote: q,
          keep: true,
        });
      this.host.persist();
      this.role = "note";
      this.draw(true);
      return;
    }
    this.quote = q;
    this.role = "chat";
    this.draw(true);
    if (action === "translate") void this.send(true);
    else this.root.querySelector("textarea")?.focus();
  }
  profile(role: Task) {
    return selected(this.host.settings, role);
  }
  async run(
    role: Task,
    task: (ask: Ask, profile: Profile, signal: AbortSignal) => Promise<void>,
  ) {
    if (this.busy || !this.paper) return;
    if (!this.paper.doc.length) {
      this.status(
        tr(
          "No text could be extracted. Notes will still be saved. Run OCR before using AI.",
          "原文没有可提取文字，笔记仍会保存。使用模型前请先做 OCR。",
        ),
      );
      return;
    }
    const p = this.profile(role);
    if (!p?.model || !p?.base || this.host.settings.enabled === false) {
      this.status(
        tr(
          "Offline. Save and enable a model in settings.",
          "离线中，请在设置中保存并启用模型。",
        ),
      );
      this.host.configure();
      return;
    }
    const controller = (this.abort = new AbortController());
    this.translating = role === "selection";
    this.message = profileLabel(p.name) + tr(" · Working…", " · 正在处理…");
    this.stream = "";
    this.draw(true);
    try {
      const request = this.host.ask({ ...p }, controller.signal);
      const ask: Ask = async (m, f) => {
        controller.signal.throwIfAborted();
        const value = await request(
          m,
          f
            ? (s) => {
                if (this.abort === controller && !controller.signal.aborted)
                  f(s);
              }
            : undefined,
        );
        controller.signal.throwIfAborted();
        return value;
      };
      await task(ask, p, controller.signal);
      if (this.abort === controller) this.message = "";
    } catch (e) {
      if (this.abort === controller)
        this.message = controller.signal.aborted
          ? tr(
              "Stopped. Completed work has been saved.",
              "已停止，之前完成的内容已保留。",
            )
          : fail(e);
    } finally {
      if (this.abort === controller) {
        this.translating = false;
        this.abort = undefined;
        this.stream = "";
        this.draw(true);
      }
    }
  }
  delta = (s: string) => {
    this.stream = s;
    const box = this.root.querySelector<HTMLElement>(".air-stream");
    if (box && box.parentElement) {
      const body = box.parentElement,
        end = body.scrollHeight - body.scrollTop - body.clientHeight < 70;
      box.textContent = s;
      if (end) body.scrollTop = body.scrollHeight;
    }
  };
  async send(isTranslation = false) {
    const paper = this.paper,
      q = this.prompt.trim(),
      quote = this.quote;
    if (!paper || (isTranslation ? !quote : !q)) return;
    const s = paper.session;
    await this.run(isTranslation ? "selection" : "chat", async (ask, p) => {
      const language = this.host.settings.lang;
      const messages = isTranslation
        ? translation(quote!.text, this.host.settings.lang)
        : discussion(paper.doc, discussionTurns(s), q, quote);
      const answer = await ask(messages, this.delta);
      const turn: Turn = {
        quote,
        kind: isTranslation ? "translation" : "chat",
        question: isTranslation ? "" : q,
        answer,
        model: p.name,
      };
      s.turns.push(turn);
      if (isTranslation) {
        this.expandedHistory = new WeakSet();
        this.translated.set(turn, JSON.stringify([p.base, p.model, language]));
      } else {
        this.prompt = "";
        s.draft = "";
        this.quote = undefined;
      }
      this.host.persist();
    });
  }
  async full() {
    const paper = this.paper!;
    const s = paper.session,
      lang = this.host.settings.lang;
    await this.run("translate", async (ask, p) => {
      const id = JSON.stringify([p.base, p.model, lang]);
      if (s.translationKey !== id) {
        s.translations = [];
        s.translationKey = id;
      }
      for (let i = s.translations.length; i < paper.doc.length; i++) {
        this.status(
          profileLabel(p.name) +
            tr(" · Translating ", " · 翻译 ") +
            (i + 1) +
            " / " +
            paper.doc.length,
        );
        const result = await ask(
          translation(paper.doc[i].text, lang),
          this.delta,
        );
        s.translations.push(result);
        this.stream = "";
        this.host.persist();
        this.draw(true);
      }
    });
  }
  async suggestOnImport() {
    const paper = this.paper;
    if (
      !paper ||
      !this.host.vocabulary ||
      !this.host.reviewTags ||
      this.host.settings.suggestTags === false
    )
      return;
    await this.run("note", async (ask) => {
      const raw = await ask([
        {
          role: "system",
          content: currentSkill().safety + "\n" + tagPrompt(true),
        },
        {
          role: "user",
          content:
            paper.doc
              .slice(0, 3)
              .map((p) => p.text)
              .join("\n")
              .slice(0, 4000) + tagContext(this.host.vocabulary!()),
        },
      ]);
      if (this.paper === paper)
        this.host.reviewTags!(parseTagResponse(raw).tags);
    });
  }
  async finish() {
    const paper = this.paper!,
      turns = this.saved;
    await this.run("note", async (ask) => {
      const vocabulary =
        this.host.settings.suggestTags === false
          ? undefined
          : this.host.vocabulary?.();
      const raw = await summarize(
        paper.doc,
        turns,
        ask,
        (msg) => this.status(msg),
        vocabulary,
      );
      const result = parseTagResponse(raw);
      if (!result.body)
        throw Error(
          tr(
            "The model returned an empty summary. Please retry.",
            "模型没有返回总结，请重试。",
          ),
        );
      if (this.paper !== paper) return;
      const summary = result.body.replace(
        /(^|\s)#(?=[\p{L}\p{N}_])/gu,
        "$1\\#",
      );
      const text = section(
        paper.path,
        paper.coverage,
        summary,
        turns,
        new Date().toLocaleDateString("sv-SE"),
      );
      this.host.review(text, turns, vocabulary ? result.tags : []);
    });
  }
  entry(body: HTMLElement, t: Turn, foldable: boolean) {
    const entry = el(body, "section", "air-entry");
    if (this.role !== "chat" || t.kind !== "translation")
      return this.entryContent(entry, t);

    entry.classList.add("air-translation");
    if (!foldable) {
      entry.classList.add("is-open");
      return this.entryContent(entry, t);
    }
    entry.classList.add("air-history");
    const page = t.quote?.page;
    const preview =
      (page ? tr("p. ", "第 ") + page + tr(" · ", " 页 · ") : "") +
      (t.quote?.text || t.answer).trim().replace(/\s+/g, " ").slice(0, 120);
    const toggle = btn(
      entry,
      "",
      () => {
        const open = content.hidden;
        if (open) this.expandedHistory.add(t);
        else this.expandedHistory.delete(t);
        show(open);
      },
      "air-fold",
    );
    const content = el(entry, "div");
    const show = (open: boolean) => {
      entry.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.title = open
        ? tr("Collapse translation", "收起译文")
        : tr("Expand translation", "展开译文");
      toggle.setAttribute("aria-label", toggle.title + " · " + preview);
      toggle.replaceChildren();
      if (!open) el(toggle, "span", "air-fold-preview", preview);
      content.hidden = !open;
      if (open && !content.hasChildNodes()) this.entryContent(content, t);
    };
    show(this.expandedHistory.has(t));
  }
  private entryContent(entry: HTMLElement, t: Turn) {
    if (t.quote) {
      const q = btn(
        entry,
        (t.quote.page
          ? tr("p. ", "第 ") + t.quote.page + tr("  ↗  ", " 页  ↗  ")
          : tr("Source  ↗  ", "原文  ↗  ")) + t.quote.text,
        () => this.host.open(t.quote?.page),
        "air-quote",
      );
      q.title = tr("Back to source", "回到原文");
    }
    if (t.question) el(entry, "div", "air-question", t.question);
    if (t.answer) {
      el(
        entry,
        "small",
        "air-by",
        (t.kind === "translation"
          ? tr("Translation", "译文")
          : tr("Answer", "回答")) +
          "  ·  " +
          profileLabel(t.model || "AI"),
      );
      el(entry, "div", "air-answer", t.answer);
    }
    const row = el(entry, "div", "air-row");
    if (t.saved) el(row, "small", "air-by", tr("Added to notes", "已写入文献"));
    else
      btn(
        row,
        t.keep ? tr("✓ Saved", "✓ 已收录") : tr("＋ Save", "＋ 收录"),
        () => {
          t.keep = !t.keep;
          this.host.persist();
          this.draw();
        },
        t.keep ? "air-link" : "",
      );
    if (t.quote)
      btn(row, tr("Ask", "追问"), () => this.select(t.quote!, "chat"));
    if (this.role === "note") {
      const edit = el(entry, "textarea", "air-thought");
      edit.rows = 2;
      edit.placeholder = tr("Add a thought…", "补充我的想法…");
      edit.value = t.thought || "";
      edit.oninput = () => {
        t.thought = edit.value;
        this.host.persist();
      };
    }
  }
  draw(end = false) {
    const root = this.root,
      h = this.host,
      p = this.paper;
    const y = root.querySelector(".air-body")?.scrollTop || 0;
    root.replaceChildren();
    const bar = el(root, "div", "air-row air-top");
    if (h.catalog) btn(bar, tr("Library", "文献库"), h.catalog, "air-link");
    btn(bar, tr("＋ Import", "＋ 导入"), h.pick);
    btn(bar, tr("Current file", "当前文献"), h.current);
    btn(bar, tr("Last read", "最近阅读"), h.library);
    btn(
      bar,
      h.catalog ? tr("Settings", "设置") : tr("Model", "模型"),
      h.configure,
      "air-right",
    );
    if (!p) {
      const blank = el(root, "div", "air-blank");
      el(blank, "h3", "", tr("Start with a paper", "从一篇文献开始"));
      el(
        blank,
        "p",
        "",
        tr(
          "Import a PDF or open a PDF, Markdown file or linked note in the vault.",
          "导入 PDF，或打开库内 PDF、Markdown 或关联的论文笔记。",
        ),
      );
      if (h.catalog)
        btn(
          blank,
          tr("Browse library", "浏览文献库"),
          h.catalog,
          "air-primary",
        );
      else btn(blank, tr("Import PDF", "导入 PDF"), h.pick, "air-primary");
      btn(blank, tr("Resume reading", "继续上次阅读"), h.resume);
      el(root, "div", "air-status", this.message);
      return;
    }
    const s = p.session;
    const file = el(root, "div", "air-file");
    const title = btn(file, p.title, () => h.open(), "air-title");
    title.title = p.path;
    const meta = el(file, "div", "air-row");
    el(meta, "small", "air-by", p.coverage);
    if (s.target && h.reviewTags)
      btn(meta, tr("Tags", "标签"), () => h.reviewTags?.([]), "air-link");
    btn(
      meta,
      s.target ? tr("History ↗", "文献记录 ↗") : tr("Link note", "关联笔记"),
      h.note,
      "air-link air-right",
    );
    if (h.checkpoint) {
      const b = btn(
        file,
        p.noteStatus || tr("Save notes", "保存阅读笔记"),
        h.checkpoint,
        "air-log-status",
      );
      b.title = tr("Save reading notes now", "立即保存阅读笔记");
    }
    const tabs = el(root, "nav", "air-row air-tabs");
    for (const r of ["chat", "translate", "note"] as Role[]) {
      btn(
        tabs,
        roles()[r] + (r === "note" ? " " + this.saved.length : ""),
        () => {
          this.role = r;
          this.message = "";
          this.draw(true);
        },
        r === this.role ? "is-active" : "",
      );
    }
    if (this.role !== "note")
      btn(
        tabs,
        tr("Finish", "结束阅读"),
        () => {
          h.finishReading?.();
          this.role = "note";
          this.message = "";
          this.draw();
        },
        "air-right air-link",
      );
    const body = el(root, "div", "air-body");
    if (this.role === "translate") {
      el(
        body,
        "p",
        "air-muted",
        s.translations.length +
          " / " +
          p.doc.length +
          tr(" sections translated · ", " 段已翻译 · ") +
          h.settings.lang,
      );
      const pro = this.profile("translate");
      if (
        s.translations.length &&
        s.translationKey !==
          JSON.stringify([pro?.base, pro?.model, h.settings.lang])
      )
        el(
          body,
          "p",
          "air-muted",
          tr(
            "Showing the last translation. Translating again will replace it.",
            "当前显示上次的译文。重新翻译会替换该缓存。",
          ),
        );
      s.translations.forEach((text, i) => {
        const part = p.doc[i];
        if (!part) return;
        const entry = el(body, "section", "air-entry");
        btn(entry, label(part, i) + " ↗", () => h.open(part.page), "air-link");
        const orig = el(entry, "details");
        el(orig, "summary", "", tr("Show source", "对照原文"));
        el(orig, "div", "air-muted", part.text);
        el(entry, "div", "air-answer", text);
        btn(entry, tr("Ask about this", "追问这段"), () =>
          this.select(part, "chat"),
        );
      });
    } else {
      const turns = this.role === "chat" ? discussionTurns(s) : this.saved;
      const translations = turns.filter((t) => t.kind === "translation");
      const recent = translations.slice(-RECENT_TRANSLATIONS);
      if (this.role === "chat") {
        if (translations.length > recent.length) {
          const clear = btn(
            tabs,
            tr("Clear older", "清除早期译文"),
            () => {
              s.translationsClearedBefore = s.turns.indexOf(recent[0]);
              this.expandedHistory = new WeakSet();
              h.persist();
              this.draw(true);
            },
            "air-clear-history",
          );
          clear.title = tr(
            "Keep the two latest translations in Discuss. Reading notes and saved items are preserved.",
            "讨论中只保留最近两条译文，阅读笔记和收录不受影响。",
          );
        }
        if (s.translationsClearedBefore) {
          btn(
            translations.length > recent.length ? body : tabs,
            tr("Restore older translations", "恢复早期译文"),
            () => {
              delete s.translationsClearedBefore;
              h.persist();
              this.draw(true);
            },
            "air-link air-restore-history",
          );
        }
      }
      if (!turns.length && !this.busy) {
        const blank = el(body, "div", "air-blank");
        el(
          blank,
          "h3",
          "",
          this.role === "chat"
            ? tr("Where would you like to start?", "想从哪里读起？")
            : tr("Save passages to revisit", "留下值得回看的内容"),
        );
        el(
          blank,
          "p",
          "",
          this.role === "chat"
            ? h.settings.autoTranslate === false
              ? tr(
                  "Select text and choose Translate, Ask or Clip.",
                  "选中原文后点击翻译、追问或摘录。",
                )
              : tr(
                  "Select text to translate automatically, ask a question or save an excerpt.",
                  "选中原文即可自动翻译，也可以追问或摘录。",
                )
            : h.checkpoint
              ? tr(
                  "Reading notes are saved automatically. You can generate a summary even without saved excerpts.",
                  "阅读笔记自动保存。即使没有收录，也可以根据原文生成 AI 总结。",
                )
              : tr(
                  "Choose Clip on a passage or Save below an answer. Summaries use the source and your saved items.",
                  "选中原文点「摘录」，或在回答下点「收录」。整理时只带上你选中的记录和原文。",
                ),
        );
        if (this.role === "chat")
          for (const q of [
            tr(
              "What problem does this paper address?",
              "这篇论文解决了什么问题？",
            ),
            tr(
              "What evidence supports the key findings?",
              "关键结论有哪些实验证据？",
            ),
            tr("Which assumptions deserve scrutiny?", "有哪些值得质疑的假设？"),
          ]) {
            btn(blank, q, () => {
              this.prompt = q;
              s.draft = q;
              this.draw();
              this.root.querySelector("textarea")?.focus();
            });
          }
      }
      for (const t of turns) this.entry(body, t, !recent.includes(t));
    }
    if (this.busy) el(body, "div", "air-stream air-answer", this.stream);
    el(root, "div", "air-status", this.message);
    const foot = el(root, "div", "air-foot");
    if (this.busy) {
      root
        .querySelectorAll("button,textarea")
        .forEach((b) => b.setAttribute("disabled", ""));
      btn(
        foot,
        tr("Stop", "停止生成"),
        () => this.abort?.abort(),
        "air-primary",
      );
      body.scrollTop = body.scrollHeight;
      return;
    }
    if (this.role === "chat") {
      if (this.quote) {
        const q = btn(
          foot,
          "×  " +
            (this.quote.page
              ? tr("p. ", "第 ") + this.quote.page + tr(" · ", " 页 · ")
              : "") +
            this.quote.text,
          () => {
            this.quote = undefined;
            this.draw(true);
          },
          "air-chip",
        );
        q.title = tr("Remove quote", "移除引用");
      }
      const edit = el(foot, "textarea", "air-input");
      edit.rows = 2;
      edit.placeholder = this.quote
        ? tr("Ask about this passage…", "围绕选段追问…")
        : tr("Ask about this paper…", "问这篇文献…");
      edit.value = this.prompt;
      edit.oninput = () => {
        this.prompt = edit.value;
        s.draft = edit.value;
        h.persist();
      };
      edit.onkeydown = (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          void this.send();
        }
      };
    }
    const row = el(foot, "div", "air-row");
    const models = el(row, "select");
    models.title = tr(
      "Choose a model",
      "选择" + (this.role === "note" ? "整理" : roles()[this.role]) + "模型",
    );
    const active = this.profile(this.role);
    for (const pro of choices(h.settings)) {
      const opt = el(models, "option", "", pro.provider ? pro.model : pro.name);
      opt.value = pro.name;
      opt.selected = active?.name === pro.name;
      opt.title = pro.base + " · " + pro.model;
    }
    if (!models.length || h.settings.enabled === false) {
      models.remove();
      btn(
        row,
        h.settings.profiles.length
          ? tr("Offline · Enable", "离线 · 启用")
          : tr("Configure models", "配置模型"),
        h.configure,
        "air-link",
      );
    }
    models.onchange = () => {
      h.settings.defaults[this.role] = models.value;
      h.persist();
      this.draw();
    };
    const primary = "air-primary air-right";
    if (this.role === "chat")
      btn(row, tr("Send ↑", "发送 ↑"), () => void this.send(), primary);
    if (this.role === "note")
      btn(
        row,
        tr("Preview summary", "整理并预览"),
        () => void this.finish(),
        primary,
      );
    if (this.role === "translate") {
      const pro = this.profile("translate");
      const same =
        s.translationKey ===
        JSON.stringify([pro?.base, pro?.model, h.settings.lang]);
      const done = same && s.translations.length === p.doc.length;
      btn(
        row,
        done
          ? tr("Done", "已完成")
          : !s.translations.length
            ? tr("Translate all", "翻译全文")
            : same
              ? tr("Continue", "继续翻译")
              : tr("Retranslate", "重新翻译"),
        () => void this.full(),
        primary,
      ).disabled = done;
    }
    const profile = this.profile(this.role);
    el(
      foot,
      "small",
      "air-by",
      !profile
        ? tr("Offline. You can still clip text.", "未连接模型，可离线摘录")
        : h.settings.enabled === false
          ? tr("Offline · No text sent", "离线中 · 不发送文献内容")
          : (this.role === "chat"
              ? tr("Relevant text and last 4 exchanges", "相关段落与最近 4 轮")
              : this.role === "note"
                ? h.settings.suggestTags === false
                  ? tr("Full text and saved items", "全文和本次收录")
                  : tr(
                      "Full text, saved items and library tags",
                      "全文、收录与文献库标签",
                    )
                : tr("All readable text", "全部可读文字")) +
            " → " +
            profileLabel(profile.name),
    );
    body.scrollTop = end ? body.scrollHeight : y;
  }
}

export function toolbar(
  container: HTMLElement,
  rect: DOMRect,
  run: (a: "translate" | "chat" | "clip") => void,
  model?: string,
  automatic = false,
) {
  const box = el(container, "div", "air-bubble");
  box.onmousedown = (e) => e.preventDefault();
  for (const [key, name] of [
    ["translate", tr("Translate", "翻译")],
    ["chat", tr("Ask", "追问")],
    ["clip", tr("Clip", "摘录")],
  ] as const) {
    if (key === "translate" && automatic) continue;
    const b = btn(box, name, () => {
      box.remove();
      run(key);
    });
    if (key === "translate")
      b.title =
        tr("Send selection to ", "发送选区至 ") +
        (model ? profileLabel(model) : tr("translation model", "翻译模型"));
  }
  box.style.left =
    Math.max(
      6,
      Math.min(
        rect.x + rect.width / 2 - box.offsetWidth / 2,
        container.ownerDocument.documentElement.clientWidth -
          box.offsetWidth -
          8,
      ),
    ) + "px";
  box.style.top =
    (rect.y > 60 ? rect.y - box.offsetHeight - 8 : rect.bottom + 6) + "px";
  return box;
}
