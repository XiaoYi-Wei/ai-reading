import {setLocale} from "../src/i18n.ts";
setLocale("zh-CN");
import {
  Panel,
  toolbar,
  el,
  btn,
  type Options,
  type Paper,
} from "../src/panel.ts";
import { readingSkill } from "../src/skill.generated.ts";
const find = (s: string) => document.querySelector<HTMLElement>(s)!;
const doc = ["#a", "#b", "#c"].map((id) => ({
  text: find(id).innerText,
  page: 1,
}));
const translations = [
  "实验室表现可靠的抓取机器人换个环境也可能失败。我们研究训练中的视觉多样性能否帮助策略泛化到新场景。",
  "训练时改变背景，使新场景中的抓取成功率从 62% 提高至 81%。训练和评估用的是同一组物体。",
  "实验只改变了背景外观。要判断策略能否处理陌生物体，仍需要进一步评估。",
];
const quote = { text: find("mark").innerText, page: 1 };
const paper: Paper = {
  title: "Learning to Grasp Across Changing Scenes",
  path: "示例文献.pdf",
  coverage: "可读 1 / 1 页",
  doc,
  session: {
    turns: [
      {
        kind: "chat",
        quote,
        question: "这能证明机器人学会了抓取新物体吗？",
        answer:
          "还不能。实验改变的是背景，训练和测试用的仍是同一组物体。成功率提高了 19 个百分点，支持的是对新背景的适应能力。要验证对新物体的泛化，还需要在未见过的物体上单独测试。",
        model: "精读模型",
      },
    ],
    translations: [],
  },
};
const settings: Options = {
  profiles: ["精读模型", "快速模型", "本地模型"].map((name) => ({
    name,
    base: "mock",
    model: name,
    secret: "",
  })),
  defaults: { chat: "精读模型", translate: "快速模型", note: "精读模型" },
  ...readingSkill.paths,
  lang: "简体中文",
};
const modal = document.querySelector("dialog")!;
function show(title: string) {
  modal.replaceChildren();
  el(modal, "h3", "", title);
  modal.showModal();
  const box = el(modal, "div");
  btn(modal, "关闭", () => modal.close());
  return box;
}
let record = "";
function note() {
  const box = show("文献记录 · 仅本次演示");
  el(box, "pre", "", record || "尚未写入。请先收录讨论，再点「整理并预览」。");
}
const panel = new Panel(find("aside"), {
  settings,
  configure: () => {
    const box = show("模型分工 · 模拟配置");
    for (const [r, name] of [
      ["chat", "讨论"],
      ["translate", "翻译"],
      ["note", "整理"],
    ] as const) {
      el(box, "p", "", name);
      const s = el(box, "select", "air-wide");
      settings.profiles.forEach((p) => el(s, "option", "", p.name));
      s.value = settings.defaults[r];
      s.onchange = () => {
        settings.defaults[r] = s.value;
        panel.draw();
      };
    }
    el(box, "p", "air-muted", "正式插件可添加接口地址、模型 ID 和密钥。");
  },
  open: () =>
    find("mark").scrollIntoView({ block: "center", behavior: "smooth" }),
  resume: () => panel.bind(paper),
  current: () => panel.bind(paper),
  pick: () => {
    const box = show("导入文献 · 演示");
    el(box, "p", "", "示例文献.pdf 已在库内，复用已有原文与阅读记录。");
    btn(
      box,
      "打开已有文献",
      () => {
        modal.close();
        panel.bind(paper);
      },
      "mod-cta",
    );
  },
  library: () => {
    const box = show("最近阅读");
    btn(box, paper.title + " · 继续", () => {
      modal.close();
      panel.bind(paper);
    });
  },
  persist: () => {},
  note,
  review: (text, turns) => {
    const box = show("整理文献 · 确认写入");
    el(
      box,
      "p",
      "air-muted",
      settings.folder + "/示例文献.md · 仅保存在本次演示中",
    );
    const edit = el(box, "textarea", "air-review");
    edit.value = text;
    btn(
      box,
      "确认写入",
      () => {
        record += edit.value;
        turns.forEach((t) => (t.saved = true));
        paper.session.target = "示例文献.md";
        modal.close();
        panel.draw();
        note();
      },
      "mod-cta",
    );
  },
  ask: (_, signal) => async (messages, update) => {
    const sys = messages[0].content,
      q = messages.at(-1)!.content;
    let a =
      "示例回答 · 对照第 1 页的实验设置，作者只改变了背景。要排除对物体本身的记忆，可以增加一组使用陌生物体的测试，再分别比较不同背景下的成功率。";
    if (
      sys.includes(
        readingSkill.translation.replace("{{language}}", settings.lang),
      )
    )
      a =
        translations[doc.findIndex((p) => p.text.includes(q))] ||
        "示例译文 · 训练时改变背景，提高了机器人在新场景中的抓取成功率。";
    if (sys.includes(readingSkill.summary))
      a =
        "### 研究问题\n训练场景的变化能否帮助机器人适应新环境？\n\n### 主要证据\n第 1 页图 1 中，抓取成功率从 62% 提高至 81%。\n\n### 局限与待验证问题\n尚未验证陌生物体，考虑补充对照实验。";
    for (let i = 0; i < a.length; i += 5) {
      await new Promise((r) => setTimeout(r, 40));
      signal.throwIfAborted();
      update?.(a.slice(0, i + 5));
    }
    return a;
  },
});
panel.bind(paper);
let bubble: HTMLElement;
document.onmousedown = (e) => {
  if (!bubble?.contains(e.target as Node)) bubble?.remove();
};
find("article").onmouseup = (e) => {
  if (!panel.acceptsSelection) return;
  const s = getSelection()!,
    text = s.toString().trim() || (e.target === find("mark") ? quote.text : "");
  if (!text) return;
  panel.queueTranslation({ text, page: 1 }, () => true);
  const rect = s.toString().trim()
    ? s.getRangeAt(0).getBoundingClientRect()
    : find("mark").getBoundingClientRect();
  bubble = toolbar(
    document.body,
    rect,
    (a) => panel.select({ text, page: 1 }, a),
    undefined,
    true,
  );
};
