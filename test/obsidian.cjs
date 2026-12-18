const fs = require("node:fs");
const assert = require("node:assert/strict");
module.exports = async function (req, app) {
  const api = req("obsidian");
  const code = fs.readFileSync(
    __dirname + "/../dist/ai-reading/main.js",
    "utf8",
  );
  const { Reader, ReadingView, LibraryView, extract, Models } = new Function(
    "require",
    "module",
    code + "\nreturn {Reader,ReadingView,LibraryView,extract,Models}",
  )(req, {});
  const pdfText = "BT /F1 12 Tf 70 700 Td (Synthetic reading paper.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + pdfText.length + " >>\nstream\n" + pdfText + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n";
  for (const [i, str] of objects.entries()) {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += i + 1 + " 0 obj\n" + str + "\nendobj\n";
  }
  pdf +=
    xref +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
    pdf.length +
    "\n%%EOF\n";
  const bytes = () => new TextEncoder().encode(pdf).buffer;
  assert.match((await extract(bytes()))[0], /Synthetic reading/);
  const fakeFile = {
    path: "test.pdf",
    basename: "test",
    extension: "pdf",
    stat: { size: pdf.length },
  };
  const notes = new Map();
  const dirs = new Map();
  const vault = {
    getFolderByPath: (path) => dirs.get(path),
    createFolder: async (path) => {
      assert.ok(!dirs.has(path));
      dirs.set(path, { children: [] });
    },
    read: async (f) => notes.get(f.path),
    readBinary: async () => bytes(),
    getFileByPath: (path) =>
      path === fakeFile.path
        ? fakeFile
        : notes.has(path)
          ? { path, extension: "md", name: "test.md", basename: "test" }
          : null,
    getAbstractFileByPath: (path) =>
      dirs.get(path) || vault.getFileByPath(path),
    create: async (path, body) => {
      assert.ok(!notes.has(path));
      notes.set(path, body);
      return vault.getFileByPath(path);
    },
    process: async (file, change) =>
      notes.set(file.path, change(notes.get(file.path))),
    getFiles: () => [fakeFile],
  };
  const owner = new Reader(app, {
    id: "ai-reading-test",
    name: "测试",
    version: "0.1.0",
    author: "test",
    minAppVersion: "1.11.4",
    description: "",
  });
  owner.persist = () => {};
  owner.flush = async () => {};
  owner.sourceView = () => undefined;
  const library = Object.create(LibraryView.prototype);
  Object.assign(library, {
    app: {
      vault,
      workspace: { on() {} },
      metadataCache: { on() {}, getFileCache() {} },
    },
    owner,
    contentEl: document.createElement("div"),
    registerEvent() {},
  });
  owner.app = {
    ...library.app,
    workspace: {
      getLeavesOfType: (type) =>
        type === "ai-reading-home" ? [{ view: library }] : [],
    },
  };
  owner.addCommand = () => {};
  owner.removeCommand = () => {};
  await library.onOpen();
  const button = (name) =>
    Array.from(library.contentEl.querySelectorAll("button")).find(
      (b) => b.textContent === name,
    );
  assert.equal(owner.skill.name, "reading-library");
  assert.equal(dirs.size, 0);
  assert.equal(owner.data.settings.profiles.length, 0);
  assert.equal(owner.data.settings.locale, "en");
  assert.match(library.contentEl.textContent, /Read, clip and save offline/);
  const folders = owner.data.settings.folder;
  await button("简体中文").onclick();
  assert.equal(owner.data.settings.locale, "zh-CN");
  assert.equal(owner.data.settings.folder, folders);
  assert.equal(owner.data.settings.lang, "English");
  assert.match(library.contentEl.textContent, /离线可阅读/);
  await button("一键创建目录").onclick();
  assert.equal(dirs.size, 3);
  assert.match(library.contentEl.textContent, /目录已就绪/);
  assert.equal(notes.size, 0);
  const view = Object.create(ReadingView.prototype);
  Object.assign(view, {
    app: library.app,
    owner,
    contentEl: document.createElement("div"),
    openSource: async () => {},
  });
  await view.onOpen();
  owner.show = async () => view;
  dirs.clear();
  await button("创建试读示例").onclick();
  assert.equal(library.home.state.textContent, "");
  assert.equal(dirs.size, 3);
  assert.equal(notes.size, 1);
  assert.match(notes.values().next().value, /阅读笔记/);
  assert.match(notes.values().next().value, /虚构示例/);
  await view.endLog();
  notes.clear();
  dirs.clear();
  await library.onClose();
  await view.read(fakeFile);
  const session = view.panel.paper.session;
  assert.equal(notes.size, 1);
  assert.match(notes.get(session.target), /阅读笔记/);
  assert.match(notes.get(session.target), /Synthetic reading/);
  assert.match(notes.get(session.target), /#page=1/);
  assert.match(view.panel.paper.noteStatus, /已自动保存/);
  session.turns.push({
    kind: "clip",
    question: "",
    answer: "",
    quote: { text: "Synthetic" },
    keep: true,
  });
  await view.read(fakeFile);
  session.turns.push({
    kind: "chat",
    question: "Unmarked question",
    answer: "Answer",
  });
  view.scheduleNote();
  await view.onClose();
  assert.equal(notes.size, 1);
  assert.equal(notes.get(session.target).split("### 阅读笔记").length, 3);
  assert.match(notes.get(session.target), /本次摘录/);
  assert.match(notes.get(session.target), /Unmarked question/);
  assert.equal(view.panel.saved.length, 1);
  assert.equal(view.panel.paper.doc[0].page, 1);
  await testRestoredSelection(ReadingView, owner, library.app, fakeFile, notes);
  const settings = new Models(owner, document.createElement("div"));
  assert.match(
    settings.contentEl.innerText || settings.contentEl.textContent,
    /保存并启用/,
  );
  await settings.contentEl.querySelector(".ars-language").onclick();
  settings.render();
  assert.match(settings.contentEl.textContent, /Save and enable/);
  for (let page = 0; page < 4; page++) {
    settings.render(page);
    assert.doesNotMatch(
      settings.contentEl.querySelector("section").textContent,
      /[\u4e00-\u9fff]/,
    );
  }
  return "Obsidian runtime: startup rebind / selection translation / stale and changed source / language switching / empty vault / setup / offline sample / PDF.js / autosave / reread / settings OK (memory only)";
};

async function testRestoredSelection(ReadingView, owner, app, file, notes) {
  const source = document.createElement("div"),
    panelRoot = document.createElement("div");
  const span = source.createDiv();
  span.dataset.pageNumber = "1";
  span.textContent = "Synthetic reading paper.";
  source.isShown = () => true;
  let visible = false,
    active = file,
    requests = 0;
  panelRoot.isShown = () => visible;
  app.workspace.getActiveFile = () => active;
  const restored = Object.assign(Object.create(ReadingView.prototype), {
    owner,
    app,
    contentEl: panelRoot,
  });
  owner.view = () => restored;
  owner.sourceView = (path, target) =>
    path === file.path && (!target || source.contains(target))
      ? { file, containerEl: source }
      : undefined;
  const session = owner.data.records[owner.data.last],
    before = notes.get(session.target);
  await restored.onOpen();
  await restored.restoreLast();
  assert.equal(restored.panel.paper, undefined);
  visible = true;
  active = { ...file, path: "unrelated.pdf" };
  await restored.restoreLast();
  assert.equal(restored.panel.paper, undefined);
  active = file;
  const original = app.vault.readBinary;
  app.vault.readBinary = async () => new Uint8Array([1, 2, 3]).buffer;
  await restored.restoreLast();
  assert.equal(restored.panel.paper, undefined);
  app.vault.readBinary = original;
  const stale = restored.restoreLast();
  active = null;
  await stale;
  assert.equal(restored.panel.paper, undefined);
  active = file;
  const selection = {
    anchorNode: span,
    focusNode: span,
    rangeCount: 1,
    toString: () => span.textContent,
    getRangeAt: () => ({
      startContainer: span,
      getBoundingClientRect: () => span.getBoundingClientRect(),
    }),
  };
  const isolatedDoc = {
    body: document.createElement("div"),
    getSelection: () => selection,
  };
  const settings = owner.data.settings;
  settings.profiles = [{ name: "Mock", model: "mock", base: "mock" }];
  restored.panel.host.ask = () => async (messages) => {
    assert.equal(messages.at(-1).content, span.textContent);
    requests++;
    return "Synthetic translation";
  };
  const pending = restored.restoreLast();
  const cancelled = owner.handleSelection(isolatedDoc, span);
  owner.selectionId++;
  await Promise.all([pending, cancelled]);
  assert.equal(restored.panel.paper?.session, session);
  assert.equal(restored.log, undefined);
  assert.equal(notes.get(session.target), before);
  assert.equal(requests, 0);
  const outside = document.createElement("span");
  await owner.handleSelection(isolatedDoc, outside);
  assert.equal(restored.log, undefined);
  restored.panel.paper = undefined;
  await owner.handleSelection(isolatedDoc, span);
  await new Promise((resolve) => window.setTimeout(resolve, 350));
  assert.equal(requests, 1);
  assert.equal(session.turns.at(-1).quote.page, 1);
  assert.equal(session.turns.at(-1).kind, "translation");
  await restored.onClose();
  assert.ok(notes.get(session.target).includes("Synthetic translation"));
  settings.profiles = [];
  owner.view = () => undefined;
}
