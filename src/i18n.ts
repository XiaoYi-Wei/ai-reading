import { englishSkill, readingSkill } from "./skill.generated.ts";

export type Locale = "en" | "zh-CN";
declare const __DEFAULT_LANGUAGE__: string;
export const initialLocale: Locale =
  typeof __DEFAULT_LANGUAGE__ !== "undefined" &&
  __DEFAULT_LANGUAGE__ === "zh-CN"
    ? "zh-CN"
    : "en";
let active: Locale = initialLocale;
export function setLocale(locale: Locale = initialLocale) {
  active = locale === "zh-CN" ? "zh-CN" : "en";
}
export const language = () => active;
export const tr = (english: string, chinese: string) =>
  active === "zh-CN" ? chinese : english;
export const currentSkill = (locale: Locale = active) =>
  locale === "zh-CN" ? readingSkill : englishSkill;
export const nextLocale = () => (active === "zh-CN" ? "en" : "zh-CN");
export const languageLabel = () => tr("简体中文", "English");

export function profileLabel(name: string) {
  for (const [english, chinese] of [
    ["Qwen · Beijing", "通义千问 · 北京"],
    ["Local model", "本地模型"],
    ["Other compatible provider", "其他兼容服务"],
  ]) {
    const from = tr(chinese, english);
    if (name === from || name.startsWith(from + " · "))
      return tr(english, chinese) + name.slice(from.length);
  }
  return name;
}
