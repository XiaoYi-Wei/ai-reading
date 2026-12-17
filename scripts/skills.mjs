import { readFile, writeFile } from "node:fs/promises";
async function compile(path, headings) {
  const raw = (await readFile(path, "utf8")).replace(/\r\n/g, "\n").trim();
  if (
    !raw.startsWith("---\nname: reading-library\ndescription: ") ||
    !raw.includes("\n---\n")
  )
    throw Error("Invalid skill metadata");
  const sections = new Map(
    raw
      .split(/^## /m)
      .slice(1)
      .map((part) => [
        part.split("\n")[0],
        part.slice(part.indexOf("\n")).trim(),
      ]),
  );
  function get(key) {
    const text = sections.get(headings[key] || key);
    if (!text) throw Error("Missing skill section " + key);
    return text;
  }
  const paths = JSON.parse(get("默认目录"));
  for (const field of ["folder", "pdfs"])
    if (typeof paths[field] !== "string" || !paths[field].trim())
      throw Error("Missing folder defaults");
  const skill = {
    name: "reading-library",
    paths,
    setup: get("建库"),
    record: get("阅读记录"),
    safety: get("使用边界"),
    translation: get("翻译"),
    discussion: get("讨论"),
    compress: get("提炼"),
    summary: get("整理"),
    tags: get("标签"),
    sample: get("试读示例"),
  };
  if (
    !skill.translation.includes("{{language}}") ||
    !skill.compress.includes("{{source}}")
  )
    throw Error("Missing prompt variable");
  return JSON.stringify(skill, null, 2) + " as const;\n";
}
const zh = await compile("skills/reading-library/SKILL.md", {});
const en = await compile("skills/reading-library/English.md", {
  默认目录: "Folders",
  建库: "Setup",
  阅读记录: "Records",
  使用边界: "Safety",
  翻译: "Translation",
  讨论: "Discussion",
  提炼: "Compression",
  整理: "Summary",
  标签: "Tags",
  试读示例: "Sample",
});
await writeFile(
  "src/skill.generated.ts",
  "// Generated from skills/reading-library by npm run skills.\nexport const readingSkill = " +
    zh +
    "export const englishSkill = " +
    en,
);
