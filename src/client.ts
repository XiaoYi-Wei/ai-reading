import * as http from "node:http";
import * as https from "node:https";
import * as timers from "node:timers";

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

function checkStatus(status: number | undefined, listing: boolean) {
  if (status === 200) return;
  const hints: Record<number, string> = {
    401: "服务商拒绝了身份验证，请核对接口地址和 API Key。",
    403: "请检查接口权限和服务可用范围。",
    404: listing ? "可手动输入模型 ID。" : "请检查接口地址及模型名。",
    429: "请检查额度或稍后重试。",
    400: "请检查请求参数、流式输出支持及上下文长度。",
  };
  throw Error(
    "接口返回 " + status + "，" + (hints[status ?? 0] || "请检查服务状态。"),
  );
}

async function* responseText(
  url: URL,
  key: string,
  signal: AbortSignal,
  body?: string,
): AsyncGenerator<string> {
  const listing = body === undefined;
  const method = listing ? "GET" : "POST";
  const timeout = listing ? 20000 : 120000;
  const timedOut =
    (listing ? "获取模型" : "等待模型响应") + "超时，请检查网络和代理设置。";
  const headers: Record<string, string> = {};
  if (key) headers.Authorization = "Bearer " + key;
  if (!listing) headers["Content-Type"] = "application/json";
  signal.throwIfAborted();

  // Electron's renderer follows the OS proxy. Keep Node for local and third-party
  // servers that may not accept browser CORS requests. Never replay a billed POST.
  if (url.origin === "https://api.openai.com") {
    const idle = new AbortController();
    const combined = AbortSignal.any([signal, idle.signal]);
    const start = () => timers.setTimeout(() => idle.abort(), timeout);
    let timer = start();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const res = await fetch(url.href, {
        method,
        headers,
        body,
        signal: combined,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      reader = res.body?.getReader();
      checkStatus(res.status, listing);
      if (!reader) throw Error("模型服务未返回响应内容。");
      const decoder = new TextDecoder();
      while (true) {
        timers.clearTimeout(timer);
        timer = start();
        const { done, value } = await reader.read();
        if (done) break;
        yield decoder.decode(value, { stream: true });
      }
      const tail = decoder.decode();
      if (tail) yield tail;
    } catch (e) {
      signal.throwIfAborted();
      if (idle.signal.aborted) throw Error(timedOut);
      if (e instanceof TypeError)
        throw Error("无法连接 OpenAI 或连接中断，请检查网络和系统代理。");
      throw e;
    } finally {
      timers.clearTimeout(timer);
      if (reader) await reader.cancel().catch(() => {});
    }
    return;
  }
  const transport = url.protocol === "https:" ? https : http;
  const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = transport.request(url, { method, signal, headers }, resolve);
    req.on("error", reject);
    req.setTimeout(timeout, () => req.destroy(Error(timedOut)));
    req.end(body);
  });
  try {
    checkStatus(res.statusCode, listing);
    res.setEncoding("utf8");
    for await (const chunk of res) yield String(chunk);
  } finally {
    res.destroy();
  }
}

export async function listModels(
  base: string,
  key: string,
  signal: AbortSignal,
) {
  const url = endpoint(base);
  url.pathname = url.pathname.replace(/\/chat\/completions$/, "/models");
  let body = "";
  for await (const chunk of responseText(url, key, signal)) {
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
  const body = JSON.stringify({
    model: cfg.model.trim(),
    messages,
    stream: true,
  });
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
  for await (const data of responseText(url, key, signal, body)) {
    buffer += data;
    if (buffer.trimStart().startsWith("{")) continue;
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
