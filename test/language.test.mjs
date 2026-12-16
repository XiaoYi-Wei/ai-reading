import assert from "node:assert/strict";
import test from "node:test";
import {
  language,
  setLocale,
  currentSkill,
  profileLabel,
} from "../src/i18n.ts";
import {
  discussion,
  header,
  translation,
  summarize,
  ref,
} from "../src/core.ts";
import { selected } from "../src/panel.ts";
import { endpoint } from "../src/client.ts";
import { ReadingLog } from "../src/autonote.ts";

test("Fresh profiles start in English and can translate to an independent target", async () => {
  assert.equal(language(), "en");
  assert.equal(currentSkill().paths.folder, "Reading Library/Notes");
  assert.match(currentSkill().sample, /fictional/);
  assert.match(header("title", "path.pdf"), /topics: \[\]\nPDF: /);
  assert.equal(ref("path.pdf", 2), "[[path.pdf#page=2|p. 2]]");
  assert.throws(() => endpoint("invalid"), /API base URL/);
  const part = { text: "An observation", page: 2 };
  assert.match(discussion([part], [], "Why?", part)[0].content, /in English/);
  assert.match(translation("Text", "German")[0].content, /into German/);
  await summarize(
    [part],
    [],
    async (messages) => {
      assert.match(messages[0].content, /notes in English/);
      return "Summary";
    },
    () => {},
  );
});
test("Switching locales preserves provider identities, task choices and translation language", () => {
  const profile = {
    name: "本地模型",
    provider: "local",
    model: "one",
    models: ["one", "two"],
  };
  const opts = {
    profiles: [profile],
    defaults: { chat: "本地模型 · two" },
    lang: "Spanish",
  };
  assert.equal(profileLabel(selected(opts, "chat").name), "Local model · two");
  try {
    setLocale("zh-CN");
    assert.match(translation("Text", opts.lang)[0].content, /翻译为Spanish/);
    assert.equal(selected(opts, "chat").model, "two");
    assert.equal(profileLabel("Local model · one"), "本地模型 · one");
    assert.match(currentSkill().sample, /虚构/);
  } finally {
    setLocale("en");
  }
  assert.equal(opts.defaults.chat, "本地模型 · two");
});
test("Reopening a paper in another language appends to its original note", async () => {
  const paper = {
    title: "Demo",
    path: "Demo.pdf",
    doc: [{ text: "Example", page: 1 }],
    session: { turns: [], translations: [], pages: 1 },
  };
  const notes = new Map();
  const vault = {
    exists: (p) => notes.has(p),
    create: async (p, text) => notes.set(p, text),
    update: async (p, change) => notes.set(p, change(notes.get(p))),
  };
  const save = () => new ReadingLog(paper, vault, "Papers").save();
  await save();
  const path = paper.session.target;
  const original = notes.get(path);
  assert.match(original, /### Reading notes/);
  try {
    setLocale("zh-CN");
    await save();
  } finally {
    setLocale("en");
  }
  assert.equal(notes.size, 1);
  assert.ok(notes.get(path).startsWith(original.trimEnd()));
  assert.match(notes.get(path), /### 阅读笔记/);
});
