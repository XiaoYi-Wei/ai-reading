import {setLocale} from "../src/i18n.ts";
setLocale("zh-CN");
import assert from "node:assert/strict";
import test from "node:test";
import { ReadingLog, sourceText } from "../src/autonote.ts";

function setup() {
  const notes = new Map();
  const store = {
    exists: (p) => notes.has(p),
    create: async (p, body) => {
      assert.ok(!notes.has(p));
      notes.set(p, body);
    },
    update: async (p, fn) => {
      notes.set(p, fn(notes.get(p)));
    },
  };
  const paper = {
    path: "附件/实验.pdf",
    title: "实验",
    doc: [
      { page: 1, text: "Abstract: " + "Scientific observation. ".repeat(8) },
      { page: 3, text: "Third page" },
    ],
    session: { turns: [], pages: 5 },
  };
  const start = () => new ReadingLog(paper, store, "学习/论文");
  return { notes, paper, start, body: () => notes.get(paper.session.target) };
}
test("abstract excerpt stops before the next section and page", async () => {
  const { paper, start, body } = setup();
  paper.doc[0].text += " 1 Motivation Do not include this in abstract.";
  await start().save();
  const abstract = body().split("<!-- air-log:")[0];
  assert.match(abstract, /Scientific/);
  assert.doesNotMatch(abstract, /Motivation|Third page/);
});
test("zero questions creates a standalone Markdown note, updates progress and resumes without extra files", async () => {
  const { notes, paper, start, body } = setup();
  const log = start();
  await Promise.all([log.save(), log.save()]);
  assert.equal(notes.size, 1);
  assert.match(body(), /类型: 论文/);
  assert.match(body(), /原文摘要节选/);
  assert.match(body(), /#page=1/);
  paper.session.page = 3;
  await log.save();
  assert.match(body(), /Third page/);
  assert.equal(body().match(/### 阅读笔记/g).length, 1);
  await start().save();
  assert.equal(notes.size, 1);
  assert.equal(body().match(/### 阅读笔记/g).length, 2);
});
test("existing writing and user edits survive. raw answers do not embed remote content", async () => {
  const { notes, paper, start, body } = setup();
  const key = (paper.session.target = "学习/论文/旧文献.md");
  const original = "---\r\nYear: 2026\r\n---\r\n# 我的原有记录\r\n";
  notes.set(key, original);
  const log = start();
  await log.save();
  notes.set(key, body() + "\r\n用户追加\r\n");
  paper.session.turns.push({
    kind: "chat",
    question: "why?",
    answer: "![track](https://example.org)",
    thought: "我的补充",
  });
  await log.save();
  assert.equal(body().match(/### 阅读笔记/g).length, 1);
  assert.ok(body().startsWith(original) && body().includes("用户追加"));
  assert.ok(body().includes("我的补充") && !body().includes("![track]"));
  notes.set(key, body().replace("我的补充", "手工修改"));
  paper.session.turns[0].thought = "另一段";
  await log.save();
  assert.match(body(), /手工修改/);
  assert.match(body(), /另一段/);
  assert.equal(notes.size, 1);
});
test("unrelated filename, scanned paper, missing note, safe retry", async () => {
  const { notes, paper, start, body } = setup();
  notes.set("学习/论文/实验.md", "不同论文");
  paper.doc = [];
  const log = start();
  await log.save();
  assert.equal(notes.get("学习/论文/实验.md"), "不同论文");
  assert.match(body(), /#page=1/);
  const current = paper.session.target;
  notes.delete(current);
  await assert.rejects(log.save(), /重新关联/);
  notes.set(current, "恢复");
  paper.session.page = 4;
  await log.save();
  assert.match(body(), /恢复/);
  assert.match(body(), /#page=4/);
});
test("original Markdown can be read without re-sending previous logs", async () => {
  const { notes, paper, start, body } = setup();
  paper.path = paper.session.target = "学习/论文/文献.md";
  notes.set(paper.path, "正文");
  await start().save();
  assert.equal(sourceText(body()), "正文");
  assert.equal(notes.size, 1);
});
