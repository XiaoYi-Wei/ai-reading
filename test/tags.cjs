const fs = require("node:fs"),
  assert = require("node:assert/strict");
module.exports = async function (req) {
  const code = fs.readFileSync(
    __dirname + "/../dist/ai-reading/main.js",
    "utf8",
  );
  let dialog,
    notice = "";
  const api = {
    ...req("obsidian"),
    Modal: class {
      constructor() {
        this.contentEl = document.createElement("div");
        this.modalEl = document.createElement("div");
      }
      setTitle(title) {
        this.title = title;
      }
      open() {
        dialog = this;
      }
      close() {
        dialog = null;
      }
    },
    Notice: class {
      constructor(text) {
        notice = text;
      }
    },
  };
  const { ReadingView, Home, manageTags, filterItems, setLocale } =
    new Function(
      "require",
      "module",
      code + "\nreturn {ReadingView,Home,manageTags,filterItems,setLocale}",
    )((key) => (key === "obsidian" ? api : req(key)), {});
  const files = [
    "Notes/one.md",
    "Notes/two.md",
    "Notes/three.md",
    "Other/personal.md",
  ].map((path) =>
    Object.assign(Object.create(api.TFile.prototype), {
      path,
      name: path.split("/").at(-1),
      basename: path.split("/").at(-1).slice(0, -3),
      extension: "md",
      stat: { mtime: 0 },
    }),
  );
  const [one, two, three] = files;
  const props = new Map([
    [one, { 领域: ["Trial"], tags: ["#Review"], Year: 2025 }],
    [two, { topics: ["Study"] }],
    [three, { tags: ["Medicine"] }],
    [files[3], { tags: ["private"] }],
  ]);
  const content = new Map(files.map((f) => [f, "Original"]));
  const vault = {
    getFolderByPath: (path) =>
      path === "Notes" ? { children: [one, two, three] } : null,
    getFileByPath: (path) => files.find((f) => f.path === path) || null,
    process: async (f, fn) => content.set(f, fn(content.get(f))),
  };
  const app = {
    vault,
    metadataCache: { getFileCache: (f) => ({ frontmatter: props.get(f) }) },
    fileManager: { processFrontMatter: async (f, fn) => fn(props.get(f)) },
  };
  const owner = {
    data: {
      settings: {
        folder: "Notes",
        pdfs: "Papers",
        lang: "French",
        profiles: [{ model: "fake", base: "mock", name: "Test" }],
        defaults: {},
      },
    },
    refresh() {},
    persist() {},
    flush: async () => {},
  };
  const view = Object.assign(Object.create(ReadingView.prototype), {
    app,
    owner,
    contentEl: document.createElement("div"),
  });
  await view.onOpen();
  const session = { turns: [], translations: [], target: one.path };
  view.panel.bind({
    session,
    title: "Paper",
    path: one.path,
    coverage: "Test",
    doc: [{ text: "Evidence.".repeat(600) }],
  });
  const calls = [];
  view.panel.host.ask = () => async (messages) => {
    calls.push(messages);
    return '### Results\nFindings.\nAI_READING_TAGS: ["study","review","New tag","Second new"]';
  };
  const root = () => dialog.contentEl;
  const click = (container, text) => {
    const button = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === text,
    );
    assert.ok(button, text);
    button.click();
  };
  const confirm = async (label = "Confirm and save") => {
    click(root(), label);
    for (let i = 0; dialog && i < 20; i++) await Promise.resolve();
    assert.equal(dialog, null, notice);
  };
  const known = () => root().querySelectorAll(".art-known input");
  const proposed = () => root().querySelectorAll(".art-new input");
  await view.panel.finish();
  assert.ok(dialog, view.panel.message);
  assert.ok(calls[0][1].content.includes("Medicine"));
  assert.doesNotMatch(
    JSON.stringify(calls[0]),
    /private|Notes\/|other\/personal/i,
  );
  assert.doesNotMatch(
    root().querySelector(".air-review").value,
    /AI_READING_TAGS|New tag/,
  );
  assert.equal(known().length, 1);
  assert.ok(known()[0].checked);
  assert.equal(proposed().length, 2);
  assert.ok([...proposed()].every((i) => !i.checked));
  proposed()[0].click();
  click(root(), "Cancel");
  assert.deepEqual(props.get(one).领域, ["Trial"]);
  assert.equal(content.get(one), "Original");
  await view.panel.finish();
  proposed()[0].click();
  const select = root().querySelector("select.air-wide");
  select.value = two.path;
  select.dispatchEvent(new Event("change"));
  assert.ok([...proposed()].every((i) => !i.checked));
  assert.match(root().querySelector(".art-known").textContent, /Review/);
  click(root(), "Cancel");
  await view.panel.finish();
  proposed()[1].click();
  await confirm();
  assert.equal(session.stage, "organized");
  assert.deepEqual(props.get(one), {
    领域: ["Trial", "Study", "Second new"],
    tags: ["#Review"],
    Year: 2025,
  });
  assert.ok(content.get(one).startsWith("Original"));
  assert.doesNotMatch(content.get(one), /New tag/);
  assert.equal(content.get(two), "Original");
  await view.panel.finish();
  assert.ok(calls.at(-1)[1].content.includes("Second new"));
  assert.equal(known().length, 0);
  assert.equal(proposed().length, 1);
  await confirm();
  assert.deepEqual(props.get(one).领域, ["Trial", "Study", "Second new"]);
  const before = content.get(one);
  await view.panel.suggestOnImport();
  assert.ok(calls.at(-1)[1].content.startsWith("Evidence."));
  assert.equal(calls.at(-1)[1].content.indexOf("\n\nLibrary"), 4000);
  assert.equal(proposed().length, 1);
  assert.equal(proposed()[0].checked, false);
  await confirm("Save tags");
  assert.equal(content.get(one), before);
  owner.data.settings.suggestTags = false;
  const count = calls.length;
  await view.panel.suggestOnImport();
  assert.equal(calls.length, count);
  await view.panel.finish();
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /AI_READING_TAGS|Medicine/);
  assert.equal(proposed().length, 0);
  click(root(), "Cancel");
  setLocale("zh-CN");
  view.review("", [], [], true);
  const custom = root().querySelector(".art-picker input[type=text]");
  custom.value = "心理学";
  click(root(), "添加");
  await confirm("保存标签");
  assert.ok(props.get(one).领域.includes("心理学"));
  const box = document.createElement("div"),
    save = manageTags(box, [["Health", "Medicine"]], []);
  const field = () => box.querySelector(".art-editor input");
  const enter = (name) => {
    field().value = name;
    field().dispatchEvent(new Event("input"));
  };
  click(box, "编辑");
  enter("Medicine");
  click(box, "合并");
  assert.deepEqual(save()[0].aliases, ["Health"]);
  click(box, "隐藏");
  assert.ok(save()[0].hidden);
  click(box, "恢复");
  assert.ok(!save()[0].hidden);
  enter("Art");
  click(box, "添加");
  assert.equal(save().length, 2);
  click(box, "删除");
  assert.equal(save().length, 1);
  const home = new Home(document.createElement("div"), {
    tags() {},
    toggleLanguage() {},
  });
  const entries = ["One", "Two"].map((title, i) => ({
    title,
    path: title,
    pdfs: [],
    online: false,
    year: "",
    topics: [title],
    search: title.toLowerCase(),
    edited: i,
    recent: i ? { stage: "organized", pending: 0, updated: 42 } : undefined,
  }));
  home.update(entries);
  click(home.list, "One");
  assert.equal(home.topic, "One");
  assert.equal(home.list.querySelectorAll(".arh-title").length, 1);
  assert.equal(
    filterItems(entries, "", "", "", "edited", "unread")[0].title,
    "One",
  );
  assert.equal(
    filterItems(entries, "", "", "", "edited", "organized")[0].title,
    "Two",
  );
  return "Tags UI OK · scoped mock model / cancel / target change / partial acceptance / import / manual / merge / filters";
};
