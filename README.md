# scihub-mcp-worker

[![CI](https://github.com/EngDawood/scihub-mcp-worker/actions/workflows/ci.yml/badge.svg)](https://github.com/EngDawood/scihub-mcp-worker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

MCP server for Sci-Hub, hosted on Cloudflare Workers. TypeScript, no runtime
dependencies, MCP over Streamable HTTP at `POST /mcp`, plus a public web UI
at `/` to try it in the browser.

```
src/
  index.ts       Worker entry: routing (/, /health, /mcp)
  env.ts         Environment bindings
  mcp/
    tools.ts     Sci-Hub resolve, CrossRef search, mirror probing
    server.ts    MCP JSON-RPC layer and tool definitions
  app/
    page.ts      Public web UI
```

**Live demo:** https://scihub-mcp-worker.engdawood.workers.dev/

## Tools

| Tool | Input | Output |
| --- | --- | --- |
| `scihub_resolve` | `identifier`: DOI, article URL, or title | Direct PDF link, title, mirror used, per-mirror attempts |
| `scihub_search` | `query`, optional `limit` (1–20) | CrossRef results with DOIs to feed `scihub_resolve` |
| `scihub_mirrors` | — | Reachability probe of every configured mirror |

Mirror rotation, in order: `sci-hub.ee` → `sci-hub.st` → `sci-hub.ru` →
`sci-hub.ren` → `sci-hub.mksa.top` → `sci-hub.hkvisa.net` → `sci-hub.se` →
`sci-net.xyz` (login community, manual fallback). Verified 2026-12-18 from
Cloudflare egress: `sci-hub.ee` resolved a DOI to a PDF while `st`/`ru`
answered captcha and `se` returned 530. Sci-Hub captcha pages often still embed the PDF URL; those
resolve fine. A bare captcha (no embedded PDF) falls through to the next
mirror, and if every mirror fails the tool returns manual links to open and
verify by hand. It does not solve captchas — from some networks (including
Cloudflare egress at times) mirrors answer with a verification page and only
the manual links work.

## Use it from an MCP client

```json
{
  "mcpServers": {
    "scihub": {
      "url": "https://scihub-mcp-worker.engdawood.workers.dev/mcp"
    }
  }
}
```

Or with curl:

```sh
curl -X POST https://scihub-mcp-worker.engdawood.workers.dev/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"scihub_resolve","arguments":{"identifier":"10.1038/nature12373"}}}'
```

## Deploy your own

```sh
npm install
npx wrangler deploy
```

Configuration (all optional):

| Variable | Where | Purpose |
| --- | --- | --- |
| `SCIHUB_MIRRORS` | var in `wrangler.toml` / dashboard | Comma-separated mirror list, in priority order. Edit here when a mirror dies — no code change needed. |
| `MCP_TOKEN` | `wrangler secret put MCP_TOKEN` | When set, `/mcp` requires `Authorization: Bearer <token>`. Note the web UI calls `/mcp` without a token, so setting this disables the UI. |

Endpoints: `/` web UI · `/health` JSON status + mirrors · `/mcp` MCP JSON-RPC
(`initialize`, `ping`, `tools/list`, `tools/call`).

## Develop

```sh
npm install
npm run typecheck   # tsc --noEmit, strict
npm test            # node --test, mocked fetch, no network
npm run dev         # wrangler dev
```

## Acknowledgements

Mirror-rotation and PDF-extraction approach adapted from
[yashimosh/biblio-mcp](https://github.com/yashimosh/biblio-mcp) (MIT).
Tool shape inspired by
[JackKuo666/Sci-Hub-MCP-Server](https://github.com/JackKuo666/Sci-Hub-MCP-Server)
and [w8s/scihub-mcp](https://github.com/w8s/scihub-mcp) (MIT).

## License

[MIT](LICENSE)
