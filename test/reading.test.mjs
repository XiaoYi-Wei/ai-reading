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
