import {setLocale} from "../src/i18n.ts";
setLocale("zh-CN");
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  appendOnce,
  section,
  parts,
  safeTitle,
  folderPath,
  header,
  discussion,
  summarize,
  splitText,
} from "../src/core.ts";
import { endpoint, complete, listModels } from "../src/client.ts";

test("physical pages and text preserved for long documents", () => {
  const text = "hello 中文 phrase\n".repeat(1000).trim();
  const d = parts(["", text], true);
  assert.equal(d[0].page, 2);
  assert.equal(d.map((p) => p.text).join(""), text);
  assert.equal(splitText("a".repeat(3399) + "🍏abc")[1], "🍏abc");
  assert.match(discussion(d, [], "问题", d[0]).at(-1).content, /第 2 页/);
});
test("append keeps manual notes and is idempotent", () => {
  const old = header("示例", "x.pdf") + "\n手写\n";
  const text = section(
    "x.pdf",
    "1 页",
    "summary",
    [{ kind: "clip", quote: { text: "原文", page: 4 }, thought: "观点" }],
    "today",
  );
  const next = appendOnce(old, "id", text);
  assert.ok(next.startsWith(old));
  assert.match(next, /#page=4/);
  assert.match(next, /观点/);
  assert.equal(appendOnce(next, "id", text), next);
  assert.throws(() => folderPath("../foo"));
  assert.throws(() => safeTitle("nul"));
});
test("summarization covers all chunks before synthesis", async () => {
  const calls = [];
  await summarize(
    parts(["a".repeat(34000) + "END"], false),
    [],
    async (m) => {
      calls.push(m.at(-1).content);
      return "摘要";
    },
    () => {},
  );
  assert.ok(calls.length >= 4);
  assert.match(calls.at(-2), /END/);
  assert.match(calls.at(-1), /摘要/);
});
test("OpenAI list and streaming chat share renderer networking and preserve split UTF-8", async (t) => {
  const base = "https://api.openai.com/v1",
    signal = new AbortController().signal;
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer mock-key");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    if (options.method === "GET") {
      assert.equal(url, base + "/models");
      return Response.json({ data: [{ id: "demo" }] });
    }
    assert.equal(url, base + "/chat/completions");
    assert.equal(JSON.parse(options.body).stream, true);
    const bytes = new TextEncoder().encode(
      'data: {"choices":[{"delta":{"content":"好"}}]}\n\ndata: [DONE]\n',
    );
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
          controller.close();
        },
      }),
    );
  });
  assert.deepEqual(await listModels(base, "mock-key", signal), ["demo"]);
  const parts = [];
  assert.equal(
    await complete({ base, model: "demo" }, "mock-key", [], signal, (s) =>
      parts.push(s),
    ),
    "好",
  );
  assert.deepEqual(parts, ["好"]);
  assert.equal(fetch.mock.callCount(), 2);
});
test("OpenAI auth and transport failures stay distinct and POST is never replayed", async (t) => {
  const base = "https://api.openai.com/v1",
    signal = new AbortController().signal;
  const fetch = t.mock.method(globalThis, "fetch", async (_url, o) => {
    if (o.method === "GET")
      return new Response("private details", { status: 401 });
    throw new TypeError("fetch failed");
  });
  await assert.rejects(listModels(base, "mock-key", signal), /401/);
  await assert.rejects(
    complete({ base, model: "demo" }, "mock-key", [], signal),
    /系统代理/,
  );
  assert.equal(fetch.mock.callCount(), 2);
});
test("renderer abort cancels an in-flight request and releases the timer", async (t) => {
  const ctrl = new AbortController();
  t.mock.method(
    globalThis,
    "fetch",
    async (_url, o) =>
      new Promise((_, reject) => {
        o.signal.addEventListener("abort", () => reject(o.signal.reason), {
          once: true,
        });
      }),
  );
  const pending = listModels(
    "https://api.openai.com/v1",
    "mock-key",
    ctrl.signal,
  );
  ctrl.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
test("network restrictions and normalized chat endpoint", () => {
  assert.throws(() => endpoint("http://remote.example"));
  assert.throws(() => endpoint("https://example.com?token=abc"));
  assert.equal(
    endpoint("http://localhost:8888/v1/").pathname,
    "/v1/chat/completions",
  );
  assert.equal(
    endpoint("https://example.com/chat/completions").pathname,
    "/chat/completions",
  );
});
test("streaming, interruption, cancellation and JSON fallback with local mock", async () => {
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/models") {
      assert.equal(req.headers.authorization, "Bearer mock-token");
      return res.end(
        JSON.stringify({
          data: [
            { id: "beta" },
            { id: "alpha" },
            { id: "beta" },
            { id: "mock-token" },
            { id: "sk-redact" },
          ],
        }),
      );
    }
    let input = "";
    req.on("data", (b) => (input += b));
    req.on("end", () => {
      const { model } = JSON.parse(input);
      if (model === "json")
        return res.end(
          JSON.stringify({ choices: [{ message: { content: "好" } }] }),
        );
      if (model === "wait") return;
      res.write('data: {"choices":[{"delta":{"content":"你"}}]}\r\n\r\n');
      res.end(
        model === "cut"
          ? ""
          : 'data: {"choices":[{"delta":{"content":"好"}}]}\n\ndata: [DONE]\n\n',
      );
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    assert.deepEqual(
      await listModels(
        base + "/v1/chat/completions",
        "mock-token",
        new AbortController().signal,
      ),
      ["alpha", "beta"],
    );
    const run = (model, signal = new AbortController().signal) =>
      complete({ base, model }, "", [], signal);
    assert.equal(await run("normal"), "你好");
    assert.equal(await run("json"), "好");
    await assert.rejects(run("cut"), /完整/);
    await assert.rejects(run("wait", AbortSignal.timeout(50)), {
      name: "AbortError",
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
