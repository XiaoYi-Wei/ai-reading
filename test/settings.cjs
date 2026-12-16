const fs = require("node:fs"),
  assert = require("node:assert/strict");
module.exports = async function (req) {
  const code = fs.readFileSync(
    __dirname + "/../dist/ai-reading/main.js",
    "utf8",
  );
  const fake = { ...req("obsidian"), Notice: class {} };
  const stub = (key) => (key === "obsidian" ? fake : req(key));
  const { Models, selected } = new Function(
    "require",
    "module",
    code + '\nsetLocale("zh-CN");return {Models,selected}',
  )(stub, {});
  const secrets = new Map(),
    s = {
      profiles: [],
      defaults: { chat: "", translate: "", note: "" },
      lang: "简体中文",
      folder: "学习/论文",
      pdfs: "附件/学习/论文/PDF",
    };
  const owner = {
    data: { settings: s },
    app: {
      secretStorage: {
        setSecret: (id, key) => secrets.set(id, key),
        getSecret: (id) => secrets.get(id),
      },
    },
    refresh() {},
    async flush() {},
    view() {},
  };
  const root = document.createElement("div");
  const open = () => new Models(owner, root);
  const button = (title) =>
    [...root.querySelectorAll("button")].find((el) => el.textContent === title);
  const change = (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event("change"));
  };
  const select = () => root.querySelector("select");
  const key = () => root.querySelector("input[type=password]");
  const model = () => root.querySelector("input[placeholder^=手动]");
  open();
  key().value = "mock-token-a";
  model().value = "model-a";
  await button("保存并启用").onclick();
  assert.equal(s.enabled, true);
  assert.ok(!JSON.stringify(s).includes("mock-token"));
  assert.equal(key().value, "");
  assert.equal(secrets.size, 1);
  await button("保存并启用").onclick();
  assert.equal(s.profiles[0].model, "model-a");
  change(select(), "openai");
  assert.equal(key().value, "");
  key().value = "mock-token-b";
  model().value = "model-b";
  await button("保存并启用").onclick();
  assert.equal(secrets.size, 2);
  s.profiles[1].models.push("model-c");
  const form = open();
  form.render(1);
  const options = root.querySelectorAll("select");
  assert.equal(options.length, 4);
  change(options[0], "DeepSeek");
  change(options[2], "OpenAI · model-c");
  assert.equal(selected(s, "selection").model, "model-a");
  assert.equal(selected(s, "translate").model, "model-b");
  assert.equal(selected(s, "chat").model, "model-c");
  form.render(0);
  await button("切到离线").onclick();
  assert.equal(s.enabled, false);
  assert.equal(s.profiles.length, 2);
  await button("清除配置").onclick();
  await button("确认清除").onclick();
  assert.equal(s.profiles.length, 1);
  return "Settings OK · separate secrets, blank reuse, persistence, task selection, offline & clear";
};
