// MCP JSON-RPC layer: tool definitions and request dispatch.

import type { Env } from "../env.ts";
import { crossrefSearch, probeMirrors, scihubResolve } from "./tools.ts";

const TOOLS = [
  {
    name: "scihub_resolve",
    description:
      "Resolve a paper on Sci-Hub by DOI, article URL, or title. Tries mirrors in order (sci-hub.st, sci-hub.ru, sci-hub.se, sci-net.xyz) and returns the direct PDF link when found; captcha pages that still embed the PDF are handled, otherwise falls through to the next mirror and returns manual links.",
    inputSchema: {
      type: "object",
      properties: {
        identifier: { type: "string", description: "DOI (e.g. 10.1038/nature12373), article URL, or paper title" },
      },
      required: ["identifier"],
    },
  },
  {
    name: "scihub_search",
    description:
      "Search CrossRef by keyword/title to find DOIs, then pass a DOI to scihub_resolve.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number", description: "1-20, default 5" },
      },
      required: ["query"],
    },
  },
  {
    name: "scihub_mirrors",
    description: "List the configured Sci-Hub mirrors and probe each one's reachability.",
    inputSchema: { type: "object", properties: {} },
  },
];

async function callTool(name: string, args: any, env: Env): Promise<any> {
  if (name === "scihub_resolve") return scihubResolve(args.identifier, env);
  if (name === "scihub_search") return { results: await crossrefSearch(args.query, args.limit || 5) };
  if (name === "scihub_mirrors") return probeMirrors(env);
  throw new Error(`Unknown tool: ${name}`);
}

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export async function handleRpc(msg: any, env: Env): Promise<any> {
  const { id, method, params } = msg || {};
  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: params?.protocolVersion || "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "scihub-mcp-worker", version: "0.1.0" },
    });
  }
  if (method === "notifications/initialized" || method === "notifications/cancelled") return null;
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") return rpcResult(id, { tools: TOOLS });
  if (method === "tools/call") {
    try {
      const out = await callTool(params.name, params.arguments || {}, env);
      return rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
        structuredContent: out,
      });
    } catch (e: any) {
      return rpcResult(id, {
        isError: true,
        content: [{ type: "text", text: String(e && e.message ? e.message : e) }],
      });
    }
  }
  return rpcError(id, -32601, `Method not found: ${method}`);
}

