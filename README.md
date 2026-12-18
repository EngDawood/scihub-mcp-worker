# scihub-mcp-worker

MCP server for Sci-Hub, hosted on Cloudflare Workers. No dependencies,
single TypeScript file (`src/index.ts`), MCP over Streamable HTTP at `POST /mcp`.

## Tools

- `scihub_resolve` — DOI / article URL / title → direct PDF link.
  Tries mirrors in order: sci-hub.st → sci-hub.ru → sci-hub.se → sci-net.xyz.
  Sci-Hub captcha pages often still embed the PDF URL; those resolve fine.
  A bare captcha (no embedded PDF) falls through to the next mirror, and if
  every mirror fails the tool returns manual links to open and verify by hand.
  It does not solve captchas.
- `scihub_search` — CrossRef keyword search → DOIs to feed `scihub_resolve`.
- `scihub_mirrors` — probe each mirror's reachability from the Worker.

## Deploy

```sh
npx wrangler deploy
# optional auth:
npx wrangler secret put MCP_TOKEN
```

Mirror order can be overridden with the `SCIHUB_MIRRORS` var
(comma-separated) in `wrangler.toml` or the dashboard — edit there when a
mirror dies, no code change needed.

## Test

```sh
npm test   # node --test, mocked fetch, no network
```

## Acknowledgements

Mirror-rotation and PDF-extraction approach adapted from
[yashimosh/biblio-mcp](https://github.com/yashimosh/biblio-mcp) (MIT).
Tool shape inspired by
[JackKuo666/Sci-Hub-MCP-Server](https://github.com/JackKuo666/Sci-Hub-MCP-Server)
and [w8s/scihub-mcp](https://github.com/w8s/scihub-mcp) (MIT).
