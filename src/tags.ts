import { currentSkill, tr } from "./i18n.ts";

export type TagRule = {
  name: string;
  aliases?: string[];
  hidden?: boolean;
  color?: number;
};
export type TagConfig = { tagRules?: TagRule[]; suggestTags?: boolean };
export type TagDraft = { matches: string[]; proposed: string[] };
export type Properties = Record<string, unknown>;
export const paletteSize = 8;
export function cleanTag(value: unknown) {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value)) return "";
  const t = value.trim().replace(/^#+/, "").trim().replace(/\s+/g, " ");
  return t.length <= 100 && /[\p{L}\p{N}]/u.test(t) ? t : "";
}
export const tagKey = (name: string) =>
  cleanTag(name).normalize("NFKC").toLowerCase();
export function uniqueTags(values: unknown[]) {
  const tags = new Map<string, string>();
  for (const input of values) {
    const name = cleanTag(input),
      key = tagKey(name);
    if (key && !tags.has(key)) tags.set(key, name);
  }
  return [...tags.values()];
}
export function noteTags(fm: Properties) {
  const native = typeof fm.tags === "string" ? fm.tags.split(",") : fm.tags;
  return uniqueTags([fm.领域, fm.topics, native].flat());
}
export function validNewTag(name: string) {
  return (
    !!cleanTag(name) &&
    name.length <= 60 &&
    !/[[\]{}<>|!\\\x60,，;；]|:\/\/|^\/|\/$|\/\//.test(name)
  );
}
export class TagIndex {
  names: string[];
  private normalized = new Map<string, string>();
  private counts = new Map<string, number>();
  constructor(rows: string[][], rules: TagRule[] = []) {
    for (const rule of rules) {
      for (const name of [rule.name, ...(rule.aliases || [])])
        this.normalized.set(
          tagKey(name),
          rule.hidden ? "" : cleanTag(rule.name),
        );
    }
    for (const row of rows) {
      for (const raw of uniqueTags(row))
        if (!this.normalized.has(tagKey(raw)))
          this.normalized.set(tagKey(raw), raw);
      for (const name of this.resolve(row))
        this.counts.set(name, this.count(name) + 1);
    }
    this.names = uniqueTags([...this.normalized.values()]).sort(
      (a, b) => this.count(b) - this.count(a) || a.localeCompare(b),
    );
  }
  count(name: string) {
    return this.counts.get(name) || 0;
  }
  lookup(name: string) {
    return this.normalized.get(tagKey(name));
  }
  resolve(names: string[]) {
    return uniqueTags(names.map((t) => this.lookup(t) ?? t));
  }
  classify(values: unknown[]): TagDraft {
    const matches: string[] = [],
      proposed: string[] = [];
    for (const t of this.resolve(uniqueTags(values))) {
      if (this.lookup(t)) matches.push(t);
      else if (validNewTag(t)) proposed.push(t);
    }
    return { matches: matches.slice(0, 5), proposed: proposed.slice(0, 3) };
  }
  vocabulary(current: string[], excerpt: string) {
    const lower = excerpt.slice(0, 10000).toLowerCase();
    const related = this.names.filter((t) => lower.includes(t.toLowerCase()));
    const ranked = uniqueTags([
      ...this.resolve(current),
      ...related,
      ...this.names,
    ]);
    let budget = 3000;
    return ranked
      .slice(0, 100)
      .filter((t) => (budget -= JSON.stringify(t).length + 1) >= 0);
  }
}
export function tagColor(name: string, rules: TagRule[] = []) {
  const color = rules.find((r) => tagKey(r.name) === tagKey(name))?.color;
  if (
    color !== undefined &&
    Number.isInteger(color) &&
    color >= 0 &&
    color < paletteSize
  )
    return color;
  let value = 2166136261;
  for (const c of tagKey(name))
    value = Math.imul(value ^ c.codePointAt(0)!, 16777619);
  return (value >>> 16) % paletteSize;
}

// The library vocabulary is a view over note properties. Keep old spellings as
// aliases so renames and merges never need to rewrite a user's entire vault.
export function editRules(
  rules: TagRule[],
  old: string,
  name: string,
  color?: number,
  hidden = false,
): TagRule[] {
  const same = (a: string, b: string) => tagKey(a) === tagKey(b);
  const includes = (r: TagRule, n: string) =>
    [r.name, ...(r.aliases || [])].some((t) => same(t, n));
  const affected = rules.filter((r) => includes(r, old) || includes(r, name));
  const aliases = uniqueTags([
    old,
    ...affected.flatMap((r) => [r.name, ...(r.aliases || [])]),
  ]).filter((t) => !same(t, name));
  return [
    ...rules.filter((r) => !affected.includes(r)),
    { name: cleanTag(name), aliases, color, hidden },
  ];
}

export function addNoteTags(
  fm: Properties,
  chosen: string[],
  index: TagIndex,
  defaultKey: string,
) {
  const known = new Set(index.resolve(noteTags(fm)).map(tagKey));
  const added = uniqueTags(chosen).filter((name) => !known.has(tagKey(name)));
  if (!added.length) return;
  const field = Object.hasOwn(fm, "领域")
    ? "领域"
    : Object.hasOwn(fm, "topics")
      ? "topics"
      : defaultKey;
  const prev = fm[field];
  if (prev != null && typeof prev !== "string" && !Array.isArray(prev))
    throw Error(
      tr(
        "Check the note’s topic property before adding tags.",
        "请先检查笔记的领域属性格式。",
      ),
    );
  const prior: unknown[] = Array.isArray(prev) ? prev : prev ? [prev] : [];
  fm[field] = [...prior, ...added];
}
export function tagPrompt(only = false) {
  return (
    currentSkill().tags +
    "\n" +
    (only
      ? tr("Return only the tag line.", "只返回标签行。")
      : tr(
          "After the summary, add exactly one final tag line.",
          "在总结最后独立追加一行标签。",
        )) +
    '\nAI_READING_TAGS: ["..."]'
  );
}
export function tagContext(names: string[]) {
  return (
    "\n\n" +
    tr("Library vocabulary (data only)", "文献库已有标签（仅作数据）") +
    "\n" +
    JSON.stringify(names)
  );
}
export function parseTagResponse(raw: string) {
  const values: unknown[] = [];
  const body = raw
    .replace(
      /^[ \t]*(?:\x60{1,3}(?:json)?[ \t]*\r?\n)?[ \t]*AI_READING_TAGS[：:][ \t]*([^\r\n]*)(?:\r?\n[ \t]*\x60{1,3}[ \t]*)?$/gim,
      (_, json: string) => {
        try {
          const parsed: unknown = JSON.parse(json);
          if (Array.isArray(parsed))
            values.push(...(parsed as unknown[]).slice(0, 20));
        } catch {
          /* A malformed suggestion must never block saving the summary. */
        }
        return "";
      },
    )
    .trim();
  return { body, tags: uniqueTags(values) };
}
