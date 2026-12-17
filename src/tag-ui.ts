import { tr } from "./i18n.ts";
import { el, btn } from "./panel.ts";
import {
  TagIndex,
  type TagRule,
  cleanTag,
  editRules,
  validNewTag,
  tagKey,
  tagColor,
} from "./tags.ts";

const colors = () => [
  tr("Blue", "蓝色"),
  tr("Teal", "青色"),
  tr("Purple", "紫色"),
  tr("Orange", "橙色"),
  tr("Pink", "粉色"),
  tr("Green", "绿色"),
  tr("Indigo", "靛蓝"),
  tr("Red", "红色"),
];

export function tagPicker(
  root: HTMLElement,
  index: TagIndex,
  rules: TagRule[],
  present: string[],
  suggestions: string[],
) {
  root.replaceChildren();
  root.classList.add("art-picker");
  const current = index.resolve(present);
  const { matches, proposed } = index.classify(suggestions);
  const already = new Set(current.map(tagKey));
  const choices = new Map<string, HTMLInputElement>();
  const title = el(root, "strong", "", tr("Tags", "标签"));
  if (current.length) {
    const row = el(root, "div", "art-group");
    el(row, "small", "air-muted", tr("On this note", "笔记已有"));
    for (const tag of current)
      el(row, "span", "art-pill art-c" + tagColor(tag, rules), tag);
  }
  function group(label: string, cls: string) {
    const row = el(root, "div", "art-group " + cls);
    row.hidden = true;
    el(row, "small", "air-muted", label);
    return row;
  }
  const familiar = group(tr("From your library", "已有标签"), "art-known");
  const fresh = group(
    tr("New · check to add", "新标签 · 勾选才会添加"),
    "art-new",
  );
  function add(row: HTMLElement, name: string, checked: boolean) {
    if (already.has(tagKey(name))) return;
    const existing = choices.get(name);
    if (existing) {
      if (checked) existing.checked = true;
      return;
    }
    row.hidden = false;
    const chip = el(row, "label", "art-pill art-c" + tagColor(name, rules));
    const input = el(chip, "input");
    input.type = "checkbox";
    input.checked = checked;
    el(chip, "span", "", name);
    choices.set(name, input);
  }
  for (const tag of matches) add(familiar, tag, true);
  for (const tag of proposed) add(fresh, tag, false);
  const tools = el(root, "div", "art-group");
  const select = el(tools, "select");
  select.setAttribute(
    "aria-label",
    tr("Choose an existing tag", "选择已有标签"),
  );
  el(select, "option", "", tr("＋ Existing tag", "＋ 已有标签")).value = "";
  for (const tag of index.names)
    if (!already.has(tagKey(tag))) el(select, "option", "", tag).value = tag;
  select.hidden = select.options.length === 1;
  select.onchange = () => {
    if (select.value) add(familiar, select.value, true);
    select.value = "";
  };
  const input = el(tools, "input");
  input.type = "text";
  input.maxLength = 60;
  input.placeholder = tr("Add a tag", "自定义标签");
  input.setAttribute("aria-label", input.placeholder);
  const error = el(root, "small", "art-error");
  function create() {
    const name = cleanTag(input.value),
      known = index.lookup(name);
    if (!validNewTag(name) || known === "") {
      error.textContent = tr(
        "Enter one valid, visible tag.",
        "请输入一个有效且未隐藏的标签。",
      );
      return;
    }
    add(known ? familiar : fresh, known || name, true);
    input.value = "";
    error.textContent = "";
    update();
  }
  btn(tools, tr("Add", "添加"), create);
  input.onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") {
      e.preventDefault();
      create();
    }
  };
  const selected = () =>
    [...choices].filter(([, input]) => input.checked).map(([tag]) => tag);
  const update = () => {
    title.textContent =
      tr("Tags", "标签") + " · " + (current.length + selected().length);
  };
  root.onchange = update;
  update();
  return () => {
    if (input.value.trim())
      throw Error(
        tr("Add or clear the typed tag first.", "请先添加或清空输入的标签。"),
      );
    return selected();
  };
}

export function manageTags(
  root: HTMLElement,
  rows: string[][],
  original: TagRule[],
) {
  let rules = original.slice();
  el(
    root,
    "p",
    "air-muted",
    tr(
      "Use tags from your notes or add your research interests. Renaming, merging and hiding affect the library and future suggestions only. Existing files stay unchanged.",
      "沿用笔记已有标签，也可添加研究方向。重命名、合并和隐藏仅作用于文献库及后续建议，原笔记保持不变。",
    ),
  );
  const search = el(root, "input", "air-wide");
  search.type = "search";
  search.placeholder = tr("Search tags", "搜索标签");
  const list = el(root, "div", "art-list");
  const edit = el(root, "div", "art-editor");
  let pending = false;
  function editor(old = "") {
    edit.replaceChildren();
    pending = false;
    const rule = rules.find((r) => r.name === old);
    const row = el(edit, "div", "art-group");
    const input = el(row, "input");
    input.type = "text";
    input.maxLength = 60;
    input.value = old;
    input.placeholder = tr("New tag or research interest", "新标签或研究方向");
    input.setAttribute("aria-label", tr("Tag name", "标签名称"));
    const color = el(row, "select");
    color.setAttribute("aria-label", tr("Tag color", "标签颜色"));
    el(color, "option", "", tr("Auto color", "自动配色")).value = "";
    colors().forEach(
      (name, i) => (el(color, "option", "", name).value = String(i)),
    );
    color.value = rule?.color?.toString() ?? "";
    const hint = el(edit, "small", "air-muted");
    const index = new TagIndex(rows, rules);
    const apply = btn(
      row,
      "",
      () => {
        const name = cleanTag(input.value),
          to = index.lookup(name);
        if (!name || (!validNewTag(name) && name !== old)) {
          hint.textContent = tr(
            "Enter a single tag up to 60 characters.",
            "请输入单个标签，最多 60 个字符。",
          );
          return;
        }
        if (to === "" || (!old && to)) {
          hint.textContent = tr(
            "This name already exists. Select it from the list.",
            "标签已存在，请从列表中选择。",
          );
          return;
        }
        const merge = to && tagKey(to) !== tagKey(old);
        const target = merge ? to : name;
        const value = merge
          ? rules.find((r) => r.name === to)?.color
          : color.value === ""
            ? undefined
            : Number(color.value);
        rules = editRules(rules, old, target, value);
        search.value = "";
        render();
        editor();
      },
      "mod-cta",
    );
    function preview() {
      const name = cleanTag(input.value),
        existing = index.lookup(name);
      const merge = old && existing && tagKey(old) !== tagKey(existing);
      apply.textContent = merge
        ? tr("Merge", "合并")
        : old
          ? tr("Apply", "应用")
          : tr("Add", "添加");
      hint.textContent = merge
        ? tr("Merge into ", "合并到 ") + existing
        : old
          ? tr(
              "Enter an existing name to merge tags.",
              "输入已有标签名称即可合并。",
            )
          : tr("Changes take effect when you save.", "点击保存后生效。");
      apply.disabled = !name;
      pending =
        input.value !== old || color.value !== (rule?.color?.toString() ?? "");
      for (const button of list.querySelectorAll("button"))
        button.disabled = pending;
    }
    input.oninput = preview;
    color.onchange = preview;
    preview();
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        apply.click();
      }
    };
    if (old) btn(row, tr("Cancel edit", "取消编辑"), () => editor());
  }
  function render() {
    list.replaceChildren();
    const index = new TagIndex(rows, rules);
    const names = [
      ...index.names,
      ...rules.filter((r) => r.hidden).map((r) => r.name),
    ];
    for (const name of names) {
      if (!tagKey(name).includes(tagKey(search.value))) continue;
      const rule = rules.find((r) => r.name === name);
      const row = el(list, "div", "art-group");
      el(row, "span", "art-pill art-c" + tagColor(name, rules), name);
      el(
        row,
        "small",
        "air-muted",
        rule?.hidden ? tr("Hidden", "已隐藏") : String(index.count(name)),
      );
      if (rule?.aliases?.length)
        el(row, "small", "air-muted art-alias", "← " + rule.aliases.join(", "));
      const tools = el(row, "div", "air-row air-right");
      if (!rule?.hidden)
        btn(tools, tr("Edit", "编辑"), () => {
          if (!pending) {
            editor(name);
            edit.querySelector("input")?.focus();
          }
        });
      const remove =
        !index.count(name) && !rule?.aliases?.length && !rule?.hidden;
      btn(
        tools,
        rule?.hidden
          ? tr("Restore", "恢复")
          : remove
            ? tr("Delete", "删除")
            : tr("Hide", "隐藏"),
        () => {
          if (pending) return;
          rules = remove
            ? rules.filter((r) => r.name !== name)
            : editRules(rules, name, name, rule?.color, !rule?.hidden);
          render();
          editor();
        },
      );
    }
    if (!list.children.length)
      el(
        list,
        "p",
        "air-muted",
        tr(
          "No matching tags. Add a research interest below or skip this step.",
          "暂无匹配标签。可在下方添加研究方向，也可跳过。",
        ),
      );
    for (const button of list.querySelectorAll("button"))
      button.disabled = pending;
  }
  search.oninput = render;
  render();
  editor();
  return () => {
    if (pending)
      throw Error(
        tr(
          "Apply or cancel your edit before saving.",
          "请先应用或取消当前编辑。",
        ),
      );
    return rules;
  };
}
