import type { Message } from "./client.ts";
import { readingSkill as skill } from "./skill.generated.ts";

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
  turns: Turn[];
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
    (page ? "#page=" + page + "|第 " + page + " 页" : "|原文") +
    "]]"
  );
}
export const label = (p: Part, i: number) =>
  p.page ? "第 " + p.page + " 页" : "片段 " + (i + 1);
const system = (task: string): Message => ({
  role: "system",
  content: skill.safety + "\n" + task,
});
const user = (content: string): Message => ({ role: "user", content });

export function translation(text: string, lang: string) {
  return [
    system(skill.translation.replace("{{language}}", () => lang)),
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
        (t.quote ? "引文：" + t.quote.text.slice(0, 800) + "\n" : "") +
          t.question,
      ),
      { role: "assistant", content: t.answer.slice(0, 1600) },
    );
  }
  return [
    system(skill.discussion),
    ...history,
    user(
      "原文资料：\n" +
        evidence +
        "\n\n" +
        (quote
          ? "选中原文" +
            (quote.page ? "（第 " + quote.page + " 页）" : "") +
            "：\n" +
            quote.text +
            "\n"
          : "") +
        "读者问题：" +
        question,
    ),
  ];
}

export async function summarize(
  doc: Part[],
  turns: Turn[],
  ask: Ask,
  status: (s: string) => void,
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
        status("提炼" + name + " " + (i + 1) + " / " + chunks.length);
        results.push(
          await ask([
            system(skill.compress.replace("{{source}}", name)),
            user(chunk),
          ]),
        );
      }
      const reduced = results.join("\n");
      if (reduced.length > text.length * 0.8)
        throw Error("分段摘要过长，请换用更擅长摘要的模型。");
      text = reduced;
    }
    return text;
  }
  evidence = await compress(evidence, "原文", 20000);
  discussion = await compress(discussion, "讨论记录", 9000);
  status("整理文献笔记");
  return ask([
    system(skill.summary),
    user(
      "原文或逐段提要：\n" +
        evidence +
        "\n\n阅读讨论：\n" +
        (discussion || "无"),
    ),
  ]);
}

export function safeTitle(name: string) {
  const s = Array.from(
    name
      .replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  )
    .slice(0, 110)
    .join("")
    .replace(/[. ]+$/, "");
  if (!s || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))
    throw Error("请输入可用的文件名。");
  return s;
}
export function folderPath(folder: string) {
  const s = folder.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (
    !s ||
    s.split("/").some((p) => !p || p.startsWith(".") || safeTitle(p) !== p)
  )
    throw Error("请设置有效的库内文献目录。");
  return s;
}
export function header(title: string, path: string) {
  return (
    "---\n类型: 论文\n领域: []\n" +
    (path.toLowerCase().endsWith(".pdf") ? "PDF" : "原文") +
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
          ? "**摘录** " +
            ref(path, t.quote.page) +
            "\n\n" +
            quoted(t.quote.text)
          : "",
        t.kind === "chat" ? "**我的问题**\n\n" + quoted(t.question) : "",
        t.answer
          ? "**AI " +
            (t.kind === "chat" ? "回答" : "翻译") +
            "**\n\n" +
            quoted(t.answer)
          : "",
        t.thought ? "**我的想法**\n\n" + quoted(t.thought) : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    )
    .join("\n\n---\n\n");
  return (
    "## AI 精读 · " +
    date +
    "\n\n" +
    ref(path) +
    " · " +
    coverage +
    " · AI 整理，待核对\n\n" +
    summary.trim() +
    (entries ? "\n\n### 本次摘录与讨论\n\n" + entries : "")
  );
}
export function appendOnce(content: string, id: string, body: string) {
  const marker = "<!-- ai-reading:" + id + " -->";
  if (content.includes(marker)) return content;
  return content + "\n\n" + marker + "\n" + body.trim() + "\n";
}
