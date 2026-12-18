# Changelog

## 0.1.0 — 2026-12-18

- Initial release: single-file TypeScript MCP server for Sci-Hub on
  Cloudflare Workers.
- Tools: `scihub_resolve`, `scihub_search` (CrossRef), `scihub_mirrors`.
- Mirror rotation: sci-hub.st → sci-hub.ru → sci-hub.se → sci-net.xyz,
  overridable via `SCIHUB_MIRRORS`.
- Public web UI at `/` to try resolve/search/mirrors in the browser.
- Optional Bearer auth via `MCP_TOKEN` secret.
