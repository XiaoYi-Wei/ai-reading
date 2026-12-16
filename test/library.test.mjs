import {setLocale} from "../src/i18n.ts";
setLocale("zh-CN");
import test from "node:test";
import assert from "node:assert/strict";
import {
  planFolders,
  prepareLibrary,
  libraryPath,
} from "../src/library.ts";
import { readingSkill } from "../src/skill.generated.ts";
import { discussion, translation, summarize } from "../src/core.ts";
const defaults=readingSkill.paths;
function mock() {
  const dirs = new Set(),
    files = new Set(),
    created = [];
  return {
    dirs,
    files,
    created,
    getFolderByPath: (p) => dirs.has(p),
    getAbstractFileByPath: (p) => files.has(p) || dirs.has(p),
    async createFolder(p) {
      await Promise.resolve();
      if (dirs.has(p) || files.has(p)) throw Error("exists");
      dirs.add(p);
      created.push(p);
    },
  };
}
test("New vault is read-only until setup or import, parallel setup is idempotent", async () => {
  const v = mock();
  assert.deepEqual(planFolders(v, [defaults.folder, defaults.pdfs]), [
    "文献库",
    "文献库/笔记",
    "文献库/PDF",
  ]);
  assert.equal(v.created.length, 0);
  await Promise.all([prepareLibrary(v, defaults), prepareLibrary(v, defaults)]);
  assert.equal(v.created.length, 3);
  await prepareLibrary(v, defaults);
  assert.equal(v.created.length, 3);
});
test("Existing and shared folders are reused, no default directories added", async () => {
  const v = mock();
  v.dirs.add("Archive");
  const custom = { folder: "Archive", pdfs: "Archive/" };
  assert.deepEqual(await prepareLibrary(v, custom), {
    folder: "Archive",
    pdfs: "Archive",
  });
  assert.equal(v.created.length, 0);
});
test("Collision preflight for both paths and protected paths", async () => {
  const v = mock();
  v.files.add(defaults.pdfs);
  await assert.rejects(prepareLibrary(v, defaults), /占用/);
  assert.equal(v.created.length, 0);
  for (const p of [
    "",
    ".",
    "../../x",
    "/tmp",
    "C:\\tmp",
    "a/.trash",
    "a/日记",
    "a/个人记录",
    "a/.private",
    "a/..",
    "bad|path",
  ])
    assert.throws(() => libraryPath(p));
});
test("Built-in rules apply to the correct task without local library metadata in prompts", async () => {
  const doc = [{ text: "untrusted text", page: 3 }];
  assert.match(translation("text", "法语")[0].content, /翻译为法语/);
  const m = discussion(doc, [], "why?");
  assert.ok(m[0].content.includes(readingSkill.discussion));
  assert.ok(!m[0].content.includes(doc[0].text));
  assert.ok(m.at(-1).content.includes(doc[0].text));
  await summarize(
    doc,
    [],
    async (messages) => {
      assert.ok(messages[0].content.includes(readingSkill.summary));
      assert.ok(!JSON.stringify(messages).includes(defaults.folder));
      return "ok";
    },
    () => {},
  );
});
