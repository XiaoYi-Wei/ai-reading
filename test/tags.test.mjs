import test from "node:test";
import assert from "node:assert/strict";
import {
  noteTags,
  TagIndex,
  tagColor,
  editRules,
  addNoteTags,
  parseTagResponse,
  tagPrompt,
} from "../src/tags.ts";
import { header, summarize } from "../src/core.ts";
import { setLocale } from "../src/i18n.ts";

test("No presets or cross-vault labels, preserves spelling and normalizes duplicates", () => {
  const a = new TagIndex([
    noteTags({
      topics: [" Immunology "],
      领域: "免疫学",
      tags: ["#research/study", "immunology"],
    }),
  ]);
  assert.deepEqual(new TagIndex([]).names, []);
  assert.deepEqual(
    a.classify([
      "#IMMUNOLOGY",
      "Research/study",
      "  Ｉｍｍｕｎｏｌｏｇｙ  ",
      "免疫学",
      "Biology",
      "biology",
    ]),
    {
      matches: ["Immunology", "research/study", "免疫学"],
      proposed: ["Biology"],
    },
  );
  assert.deepEqual(noteTags({ tags: "one,two", topics: [], 领域: 42 }), [
    "one",
    "two",
  ]);
  assert.equal(tagColor("#Topic"), tagColor("TOPIC"));
  assert.equal(tagColor("Topics", [{ name: "topics", color: 4 }]), 4);
});
test("Aliases merge, hide, restore and count notes without modifying source metadata", () => {
  const rows = [["Medicine", "Health"], ["MEDICINE"], ["Clinical"]];
  let rules = editRules([], "Medicine", "Health", 3);
  rules = editRules(rules, "Health", "Care", 3);
  const index = new TagIndex(rows, rules);
  assert.equal(index.count("Care"), 2);
  assert.deepEqual(index.classify(["medicine", "health", "care"]), {
    matches: ["Care"],
    proposed: [],
  });
  const hidden = editRules(rules, "Care", "Care", 3, true);
  assert.deepEqual(new TagIndex(rows, hidden).classify(["Medicine", "care"]), {
    matches: [],
    proposed: [],
  });
  assert.deepEqual(
    new TagIndex(rows, editRules(hidden, "Care", "Care", 3)).resolve([
      "health",
    ]),
    ["Care"],
  );
  assert.deepEqual(rows[0], ["Medicine", "Health"]);
});
test("Property updates retain native tags, existing text, unknown properties and original schema", () => {
  const index = new TagIndex(
    [["Bio"], ["Trial"]],
    editRules([], "Bio", "Biology"),
  );
  const fm = { 领域: "Bio", tags: ["Trial"], DOI: "unchanged", topics: [] };
  addNoteTags(fm, ["Biology", "trial", "Pharma", "Pharma"], index, "topics");
  assert.deepEqual(fm, {
    领域: ["Bio", "Pharma"],
    tags: ["Trial"],
    DOI: "unchanged",
    topics: [],
  });
  const blank = {};
  addNoteTags(blank, [], index, "topics");
  assert.deepEqual(blank, {});
  const legacy = { topics: ["Cell"] };
  addNoteTags(legacy, ["Studies"], index, "领域");
  assert.deepEqual(legacy.topics, ["Cell", "Studies"]);
  assert.throws(() =>
    addNoteTags({ topics: { x: "untouched" } }, ["test"], index, "领域"),
  );
  assert.match(
    header("Sample", "a.pdf", ["Review", 'A "title"']),
    /topics: \["Review","A \\"title\\""\]/,
  );
});
test("Tag response is isolated from the body and malformed proposals are not accepted", () => {
  const result = parseTagResponse(
    '### Body\nAn observation.\n\nAI_READING_TAGS: ["Study","study",null,"https://external","<tag>","A\\nB","[[embed]]","Novel"]',
  );
  assert.equal(result.body, "### Body\nAn observation.");
  assert.deepEqual(new TagIndex([["Study"]]).classify(result.tags), {
    matches: ["Study"],
    proposed: ["Novel"],
  });
  assert.deepEqual(parseTagResponse("Summary\r\nAI_READING_TAGS: oops\r\n"), {
    body: "Summary",
    tags: [],
  });
  assert.deepEqual(parseTagResponse("Summary only"), {
    body: "Summary only",
    tags: [],
  });
  assert.deepEqual(
    parseTagResponse("Test\n" + '```json\nAI_READING_TAGS: ["α"]\n```'),
    { body: "Test", tags: ["α"] },
  );
});
test("Only final synthesis receives the bounded vocabulary when enabled", async () => {
  const index = new TagIndex(
    Array.from({ length: 300 }, (_, i) => ["tag-" + i]),
  );
  const words = index.vocabulary(["tag-299"], "about tag-278");
  assert.equal(words[0], "tag-299");
  assert.ok(words.includes("tag-278"));
  assert.ok(words.length <= 100);
  assert.ok(JSON.stringify(words).length <= 3002);
  const calls = [];
  const ask = async (m) => {
    calls.push(m);
    return "ok";
  };
  await summarize([{ text: "a".repeat(25000) }], [], ask, () => {}, words);
  assert.ok(calls.length > 1);
  assert.ok(!JSON.stringify(calls.slice(0, -1)).includes("tag-299"));
  assert.match(calls.at(-1)[0].content, /Prefer the exact names/);
  assert.ok(calls.at(-1)[1].content.includes("tag-299"));
  await summarize([{ text: "text" }], [], ask, () => {});
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /tag-299|AI_READING_TAGS/);
  try {
    setLocale("zh-CN");
    assert.match(tagPrompt(), /优先沿用/);
  } finally {
    setLocale("en");
  }
});
