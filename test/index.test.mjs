import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { extractPdfUrl, scihubResolve } from "../src/index.ts";

test("extracts pdf from embed#pdf", () => {
  const html = `<div id="article"><embed id="pdf" src="//cdn.example.org/paper.pdf#view=FitH"></div>`;
  assert.equal(extractPdfUrl(html, "https://sci-hub.st/10.1/x"), "https://cdn.example.org/paper.pdf");
});

test("extracts pdf from save-button onclick", () => {
  const html = `<button onclick="location.href='/downloads/abc.pdf'">save</button>`;
  assert.equal(extractPdfUrl(html, "https://sci-hub.ru/10.1/x"), "https://sci-hub.ru/downloads/abc.pdf");
});

test("captcha page with embedded pdf still resolves; bare captcha falls to next mirror", async () => {
  const pages = {
    "https://sci-hub.st/10.1%2Fx": `<html>captcha verify</html>`,
    "https://sci-hub.ru/10.1%2Fx": `<html>captcha <embed id="pdf" src="https://cdn.example.org/p.pdf"></html>`,
  };
  const fakeFetch = async (url) => ({
    ok: true, status: 200, url,
    text: async () => pages[url] || "",
  });
  const out = await scihubResolve("10.1/x", {}, fakeFetch);
  assert.equal(out.found, true);
  assert.equal(out.mirror, "https://sci-hub.ru");
  assert.equal(out.captchaPage, true);
  assert.equal(out.attempts.length, 3);
});

test("all mirrors fail -> manual links", async () => {
  const fakeFetch = async () => { throw new Error("down"); };
  const out = await scihubResolve("10.1/x", {}, fakeFetch);
  assert.equal(out.found, false);
  assert.equal(out.manualLinks.length, 8);
});

test("mcp initialize + tools/list", async () => {
  const req = (body) => new Request("https://w.example/mcp", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const init = await (await worker.fetch(req({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }), {})).json();
  assert.equal(init.result.serverInfo.name, "scihub-mcp-worker");
  const list = await (await worker.fetch(req({ jsonrpc: "2.0", id: 2, method: "tools/list" }), {})).json();
  assert.deepEqual(list.result.tools.map((t) => t.name), ["scihub_resolve", "scihub_search", "scihub_mirrors"]);
});
