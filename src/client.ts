import * as http from "node:http";
import * as https from "node:https";

type ResponseBody = {
  error?: unknown;
  choices?: {
    finish_reason?: unknown;
    delta?: { content?: unknown };
    message?: { content?: unknown };
  }[];
};
function parseResponse(input: string) {
  const parsed: unknown = JSON.parse(input);
  if (!parsed || typeof parsed !== "object")
    throw Error("模型响应格式不正确。");
  const response = parsed as ResponseBody;
  if (response.error) throw Error("模型报告错误，请检查配置。");
  return response.choices?.[0];
}

export type Config = {
  base: string;
  model: string;
  secret: string;
  lang: string;
  folder: string;
};
export type Message = {
  role: "user" | "assistant" | "system";
  content: string;
};

export function endpoint(base: string) {
  let url: URL;
  try {
    url = new URL(base.trim());
  } catch {
    throw Error("请在 AI 精读设置中填写完整的模型接口地址。");
  }
  if (url.username || url.password || url.search || url.hash)
    throw Error("接口地址不能包含凭据、参数或片段。");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    )
  )
    throw Error("远程接口须使用 HTTPS，本机可用 http://localhost。");
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (!url.pathname.endsWith("/chat/completions"))
    url.pathname = url.pathname.replace(/\/$/, "") + "/chat/completions";
  return url;
}

export async function listModels(
  base: string,
  key: string,
  signal: AbortSignal,
) {
  const url = endpoint(base);
  url.pathname = url.pathname.replace(/\/chat\/completions$/, "/models");
  const transport = url.protocol === "https:" ? https : http;
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = transport.get(
      url,
      { signal, headers: key ? { Authorization: "Bearer " + key } : {} },
      resolve,
    );
    req.on("error", reject);
    req.setTimeout(20000, () => req.destroy(Error("获取模型超时")));
  });
  if (res.statusCode !== 200) {
    res.destroy();
    throw Error(
      res.statusCode === 401
        ? "密钥无效，请核对服务商和 API Key。"
        : "获取列表失败（" + res.statusCode + "），可以手动输入模型 ID。",
    );
  }
  res.setEncoding("utf8");
  let body = "";
  for await (const chunk of res) {
    body += chunk;
    if (body.length > 8_000_000) throw Error("模型列表过大，请手动填写。");
  }
  let data: {
    data?: unknown;
    models?: unknown;
    output?: { models?: unknown };
  } | null;
  try {
    data = JSON.parse(body) as typeof data;
  } catch {
    throw Error("响应格式不正确，请检查接口地址。");
  }
  const items = data?.data || data?.models || data?.output?.models;
  const names = new Set<string>();
  if (Array.isArray(items))
    for (const m of items as (
      string | { id?: unknown; name?: unknown; model?: unknown } | null
    )[]) {
      const id = typeof m === "string" ? m : m?.id || m?.name || m?.model;
      if (
        typeof id === "string" &&
        /^[^\s\p{Cc}]{1,200}$/u.test(id) &&
        !/^sk-|embedding|whisper|dall-e|realtime|tts-|moderation/i.test(id) &&
        (!key || !id.includes(key))
      )
        names.add(id);
    }
  if (!names.size) throw Error("未获取可选模型，请手动输入模型 ID。");
  return [...names].sort();
}
export async function complete(
  cfg: Config,
  key: string,
  messages: Message[],
  signal: AbortSignal,
  update?: (text: string) => void,
) {
  const url = endpoint(cfg.base);
  if (!cfg.model.trim()) throw Error("请在 AI 精读设置中填写模型名。");
  const transport = url.protocol === "https:" ? https : http;
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = transport.request(
      url,
      {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          ...(key ? { Authorization: "Bearer " + key } : {}),
        },
      },
      resolve,
    );
    req.on("error", reject);
    req.setTimeout(120000, () => req.destroy(Error("模型响应超时，请重试。")));
    req.end(
      JSON.stringify({ model: cfg.model.trim(), messages, stream: true }),
    );
  });
  if (res.statusCode !== 200) {
    res.destroy();
    const hints: Record<number, string> = {
      401: "检查密钥",
      403: "检查接口权限",
      404: "检查地址及模型名",
      429: "请检查额度或稍后重试",
      400: "检查模型是否支持流式输出，以及上下文长度",
    };
    throw Error(
      "接口返回 " +
        res.statusCode +
        "，" +
        (hints[res.statusCode!] || "请检查服务状态。"),
    );
  }
  let text = "",
    buffer = "",
    finished = false;
  function parse(line: string) {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      finished = true;
      return;
    }
    if (!payload) return;
    const choice = parseResponse(payload);
    if (choice?.finish_reason && choice.finish_reason !== "stop")
      throw Error("输出被截断或过滤，未保存本段。");
    if (choice?.finish_reason === "stop") finished = true;
    if (typeof choice?.delta?.content === "string") {
      text += choice.delta.content;
      update?.(text);
    }
  }
  res.setEncoding("utf8");
  for await (const data of res) {
    buffer += data;
    let n;
    while ((n = buffer.indexOf("\n")) !== -1) {
      parse(buffer.slice(0, n));
      buffer = buffer.slice(n + 1);
    }
  }
  if (buffer.trim().startsWith("{")) {
    const choice = parseResponse(buffer);
    const result = choice?.message?.content;
    text = typeof result === "string" ? result : "";
    finished = !choice?.finish_reason || choice.finish_reason === "stop";
  } else parse(buffer);
  if (!finished || typeof text !== "string" || !text.trim())
    throw Error("模型没有完整返回文本，请检查流式接口或重试。");
  return text.trim();
}
