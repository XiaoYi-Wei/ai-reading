import { tr, currentSkill } from "./i18n.ts";
import type { Message } from "./client.ts";
import { tagPrompt, tagContext } from "./tags.ts";

export type Part = { text: string; page?: number };
export type Turn = {
  quote?: Part;
  question: string;
  answer: string;
  kind: "chat" | "translation" | "clip";
  keep?: boolean;
  model?: string;
  thought?: string;
  saved?: boolean;
};
export type Session = {
  stage?: "reading" | "read" | "organized";
  turns: Turn[];
  /** Index in the append-only turn log. Earlier translations stay in reading notes. */
  translationsClearedBefore?: number;
  translations: string[];
  translationKey?: string;
  target?: string;
  draft?: string;
};
export type Ask = (
  messages: Message[],
  update?: (text: string) => void,
) => Promise<string>;

export function splitText(source: string, limit = 3400) {
  let rest = source.trim();
  const out: string[] = [];
  while (rest.length > limit) {
    const prefix = rest.slice(0, limit);
    let n = Math.max(
      ...["\n", "。", ". ", " "].map((sep) => prefix.lastIndexOf(sep) + 1),
    );
    if (n < limit * 0.6) n = limit;
    if (/[\uD800-\uDBFF]/.test(rest[n - 1])) n--;
    out.push(rest.slice(0, n));
    rest = rest.slice(n);
  }
  if (rest) out.push(rest);
  return out;
}

export function parts(pages: string[], pdf: boolean): Part[] {
  return pages.flatMap((p, i) =>
    splitText(p).map((text) => ({ text, page: pdf ? i + 1 : undefined })),
  );
}

export function ref(path: string, page?: number) {
  return (
    "[[" +
    path +
    (page
      ? "#page=" + page + tr("|p. ", "|第 ") + page + tr("", " 页")
      : tr("|Source", "|原文")) +
    "]]"
  );
}
export const label = (p: Part, i: number) =>
  p.page
    ? tr("p. ", "第 ") + p.page + tr("", " 页")
    : tr("Section ", "片段 ") + (i + 1);
const system = (task: string): Message => ({
  role: "system",
  content: currentSkill().safety + "\n" + task,
});
const user = (content: string): Message => ({ role: "user", content });

export function translation(text: string, lang: string) {
  return [
    system(currentSkill().translation.replace("{{language}}", () => lang)),
    user(text),
  ];
}

function tokens(s: string) {
  return new Set(
    s
      .toLowerCase()
      .match(
        /[a-z0-9-]{3,}|[\u3400-\u9fff](?=[\u3400-\u9fff])[\u3400-\u9fff]/g,
      ) || [],
  );
}
export function discussion(
  doc: Part[],
  turns: Turn[],
  question: string,
  quote?: Part,
) {
  const words = tokens(question + " " + (quote?.text || ""));
  const ranked = doc
    .map((p, i) => {
      const lower = p.text.toLowerCase();
      let score =
        (i === 0 ? 2 : 0) +
        (i === doc.length - 1 ? 1 : 0) +
        (p.page && p.page === quote?.page ? 50 : 0);
      for (const w of words) if (lower.includes(w)) score++;
      return { i, score };
    })
    .sort((a, b) => b.score - a.score);
  let room = 22000;
  const selected = ranked.filter(({ i }) => {
    if (doc[i].text.length > room) return false;
    room -= doc[i].text.length;
    return true;
  });
  const evidence = selected
    .sort((a, b) => a.i - b.i)
    .map(({ i }) => "[" + label(doc[i], i) + "] " + doc[i].text)
    .join("\n");
  const history: Message[] = [];
  for (const t of turns.slice(-4)) {
    history.push(
      user(
        (t.quote
          ? tr("Quote — ", "引文：") + t.quote.text.slice(0, 800) + "\n"
          : "") + t.question,
      ),
      { role: "assistant", content: t.answer.slice(0, 1600) },
    );
  }
  return [
    system(currentSkill().discussion),
    ...history,
    user(
      tr("Source material\n", "原文资料：\n") +
        evidence +
        "\n\n" +
        (quote
          ? tr("Selected passage", "选中原文") +
            (quote.page
              ? tr(" (p. ", "（第 ") + quote.page + tr(")", " 页）")
              : "") +
            tr("\n", "：\n") +
            quote.text +
            "\n"
          : "") +
        tr("Reader’s question — ", "读者问题：") +
        question,
    ),
  ];
}

export async function summarize(
  doc: Part[],
  turns: Turn[],
  ask: Ask,
  status: (s: string) => void,
  vocabulary?: string[],
) {
  let evidence = doc
    .map((p, i) => "[" + label(p, i) + "]\n" + p.text)
    .join("\n\n");
  let discussion = turns.map((t) => JSON.stringify(t)).join("\n");
  async function compress(text: string, name: string, limit: number) {
    while (text.length > limit) {
      const chunks = splitText(text, 14000),
        results = [];
      for (const [i, chunk] of chunks.entries()) {
        status(
          tr("Summarize ", "提炼") +
            name +
            " " +
            (i + 1) +
            " / " +
            chunks.length,
        );
        results.push(
          await ask([
            system(currentSkill().compress.replace("{{source}}", name)),
            user(chunk),
          ]),
        );
      }
      const reduced = results.join("\n");
      if (reduced.length > text.length * 0.8)
        throw Error(
          tr(
            "The section summary is too long. Try another model.",
            "分段摘要过长，请换用更擅长摘要的模型。",
          ),
        );
      text = reduced;
    }
    return text;
  }
  evidence = await compress(evidence, tr("Source", "原文"), 20000);
  discussion = await compress(
    discussion,
    tr("Discussion history", "讨论记录"),
    9000,
  );
  status(tr("Create reading notes", "整理文献笔记"));
  return ask([
    system(currentSkill().summary + (vocabulary ? "\n" + tagPrompt() : "")),
    user(
      tr("Source text or section summaries\n", "原文或逐段提要：\n") +
        evidence +
        tr("\n\nReading discussion\n", "\n\n阅读讨论：\n") +
        (discussion || tr("None", "无")) +
        (vocabulary ? tagContext(vocabulary) : ""),
    ),
  ]);
}

export function safeTitle(name: string) {
  const s = Array.from(
    name
      .replace(/[<>:"/\\|?*#^[\]\p{Cc}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim(),
  )
    .slice(0, 110)
    .join("")
    .replace(/[. ]+$/, "");
  if (!s || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))
    throw Error(tr("Enter a valid filename.", "请输入可用的文件名。"));
  return s;
}
export function folderPath(folder: string) {
  const s = folder.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (
    !s ||
    s.split("/").some((p) => !p || p.startsWith(".") || safeTitle(p) !== p)
  )
    throw Error(
      tr(
        "Choose a valid library folder in this vault.",
        "请设置有效的库内文献目录。",
      ),
    );
  return s;
}
export function header(title: string, path: string, tags: string[] = []) {
  return (
    tr("---\ntype: paper\ntopics: ", "---\n类型: 论文\n领域: ") +
    JSON.stringify(tags) +
    "\n" +
    (path.toLowerCase().endsWith(".pdf") ? "PDF" : tr("Source", "原文")) +
    ": " +
    JSON.stringify("[[" + path + "]]") +
    "\n---\n# " +
    title +
    "\n"
  );
}
const quoted = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => "> " + l)
    .join("\n");
export function section(
  path: string,
  coverage: string,
  summary: string,
  turns: Turn[],
  date: string,
) {
  const entries = turns
    .map((t) =>
      [
        t.quote
          ? tr("**Excerpt** ", "**摘录** ") +
            ref(path, t.quote.page) +
            "\n\n" +
            quoted(t.quote.text)
          : "",
        t.kind === "chat"
          ? tr("**My question**\n\n", "**我的问题**\n\n") + quoted(t.question)
          : "",
        t.answer
          ? "**AI " +
            (t.kind === "chat"
              ? tr("Answer", "回答")
              : tr("Translation", "翻译")) +
            "**\n\n" +
            quoted(t.answer)
          : "",
        t.thought
          ? tr("**My thoughts**\n\n", "**我的想法**\n\n") + quoted(t.thought)
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    )
    .join("\n\n---\n\n");
  return (
    tr("## AI Reading · ", "## AI 精读 · ") +
    date +
    "\n\n" +
    ref(path) +
    " · " +
    coverage +
    tr(" · AI draft for review\n\n", " · AI 整理，待核对\n\n") +
    summary.trim() +
    (entries
      ? tr(
          "\n\n### Excerpts and discussion\n\n",
          "\n\n### 本次摘录与讨论\n\n",
        ) + entries
      : "")
  );
}
export function appendOnce(content: string, id: string, body: string) {
  const marker = "<!-- ai-reading:" + id + " -->";
  if (content.includes(marker)) return content;
  return content + "\n\n" + marker + "\n" + body.trim() + "\n";
}
