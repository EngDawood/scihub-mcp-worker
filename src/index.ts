// scihub-mcp-worker — MCP server for Sci-Hub on Cloudflare Workers.
// No runtime dependencies. MCP over Streamable HTTP (JSON-RPC on POST /mcp).
//
//   src/mcp/   MCP layer: tools.ts (Sci-Hub/CrossRef) + server.ts (JSON-RPC)
//   src/app/   public web UI served at /
//   src/env.ts Worker environment bindings

import { PAGE } from "./app/page.ts";
import type { Env } from "./env.ts";
import { handleRpc } from "./mcp/server.ts";
import { mirrors } from "./mcp/tools.ts";

export type { Env };
export { extractPdfUrl, looksLikeCaptcha, scihubResolve } from "./mcp/tools.ts";

function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/health") {
      return Response.json({ ok: true, name: "scihub-mcp-worker", mirrors: mirrors(env) });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    if (env && env.MCP_TOKEN) {
      const auth = request.headers.get("authorization") || "";
      if (auth !== `Bearer ${env.MCP_TOKEN}`) return new Response("Unauthorized", { status: 401 });
    }
    if (request.method === "GET") {
      return new Response("MCP endpoint: POST JSON-RPC here", { status: 405 });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
    }
    if (Array.isArray(body)) {
      const out: unknown[] = [];
      for (const m of body) {
        const r = await handleRpc(m, env);
        if (r) out.push(r);
      }
      return Response.json(out);
    }
    const r = await handleRpc(body, env);
    if (!r) return new Response(null, { status: 202 });
    return Response.json(r);
  },
};

