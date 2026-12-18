// scihub-mcp-worker — MCP server for Sci-Hub on Cloudflare Workers.
// No runtime dependencies. MCP over Streamable HTTP (JSON-RPC on POST /mcp).

export interface Env {
  SCIHUB_MIRRORS?: string;
  MCP_TOKEN?: string;
}

type FetchImpl = typeof fetch;

interface Attempt {
  mirror: string;
  status?: number;
  captcha?: boolean;
  found?: boolean;
  error?: string;
}
//
// Mirror logic adapted from yashimosh/biblio-mcp (MIT):
// https://github.com/yashimosh/biblio-mcp — try mirrors in order, extract the
// PDF src from embed/iframe#pdf or the save-button onclick. Sci-Hub captcha
// pages often still embed the PDF URL, so a challenge page can still yield
// a usable link; when it does not, we fall through to the next mirror.

const DEFAULT_MIRRORS = [
  "https://sci-hub.st",
  "https://sci-hub.ru",
  "https://sci-hub.se",
  "https://sci-net.xyz",
];

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function mirrors(env?: Env): string[] {
  const raw = (env && env.SCIHUB_MIRRORS) || "";
  const list = raw.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  return list.length ? list : DEFAULT_MIRRORS;
}

export function extractPdfUrl(html: string, baseUrl: string): string | null {
  const patterns = [
    /<(?:embed|iframe)[^>]+id=["']pdf["'][^>]*src=["']([^"']+)["']/i,
    /<(?:embed|iframe)[^>]+src=["']([^"']+)["'][^>]*id=["']pdf["']/i,
    /id=["']article["'][\s\S]{0,4000}?<(?:embed|iframe)[^>]+src=["']([^"']+)["']/i,
    /onclick=["'][^"']*location\.href\s*=\s*['"]([^'"]+)['"]/i,
    /<a[^>]+href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      try {
        return new URL(m[1].replace(/#.*$/, ""), baseUrl).href;
      } catch {
        /* keep trying */
      }
    }
  }
  return null;
}

export function looksLikeCaptcha(html: string): boolean {
  return /captcha|are you human|verify you are|please complete the security check/i.test(html);
}

function extractTitle(html: string): string | null {
  const cite = html.match(/id=["']citation["'][\s\S]{0,2000}?<i>([^<]+)<\/i>/i);
  if (cite) return cite[1].trim();
  const t = html.match(/<title>([^<]+)<\/title>/i);
  return t ? t[1].trim() : null;
}

async function resolveOnMirror(mirror: string, identifier: string, fetchImpl: FetchImpl) {
  const path = /^10\.\d{4,9}\//.test(identifier) ? identifier : encodeURIComponent(identifier);
  const url = `${mirror}/${path}`;
  const res = await fetchImpl(url, {
    headers: {
      "user-agent": UA,
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en-US,en;q=0.9",
      referer: mirror + "/",
    },
    redirect: "follow",
  });
  const html = await res.text();
  const finalUrl = res.url || url;
  return {
    mirror,
    status: res.status,
    finalUrl,
    pdfUrl: extractPdfUrl(html, finalUrl),
    title: extractTitle(html),
    captcha: looksLikeCaptcha(html),
  };
}

export async function scihubResolve(identifier: string, env?: Env, fetchImpl: FetchImpl = fetch) {
  const id = String(identifier || "").trim();
  if (!id) throw new Error("identifier is required (DOI, article URL, or title)");
  const list = mirrors(env);
  const attempts: Attempt[] = [];
  for (const mirror of list) {
    try {
      const r = await resolveOnMirror(mirror, id, fetchImpl);
      attempts.push({ mirror, status: r.status, captcha: r.captcha, found: !!r.pdfUrl });
      if (r.pdfUrl) {
        return {
          found: true,
          identifier: id,
          title: r.title,
          pdfUrl: r.pdfUrl,
          pageUrl: r.finalUrl,
          mirror,
          captchaPage: r.captcha,
          attempts,
        };
      }
    } catch (e: any) {
      attempts.push({ mirror, error: String(e && e.message ? e.message : e) });
    }
  }
  return {
    found: false,
    identifier: id,
    reason:
      "No mirror returned a PDF link (captcha without embedded PDF, mirror down, or paper not in Sci-Hub). Open a mirror link manually to pass verification.",
    manualLinks: list.map((m) => `${m}/${/^10\.\d{4,9}\//.test(id) ? id : encodeURIComponent(id)}`),
    attempts,
  };
}

export async function crossrefSearch(query: string, limit = 5, fetchImpl: FetchImpl = fetch) {
  const url =
    "https://api.crossref.org/works?rows=" +
    Math.min(Math.max(limit, 1), 20) +
    "&select=DOI,title,author,published,container-title&query=" +
    encodeURIComponent(query);
  const res = await fetchImpl(url, { headers: { "user-agent": "scihub-mcp-worker (mailto:eng.dawoodsaleh@gmail.com)" } });
  if (!res.ok) throw new Error(`CrossRef HTTP ${res.status}`);
  const data: any = await res.json();
  return (data.message.items || []).map((it: any) => ({
    doi: it.DOI,
    title: (it.title || [])[0] || null,
    authors: (it.author || []).map((a: any) => [a.given, a.family].filter(Boolean).join(" ")),
    year: it.published?.["date-parts"]?.[0]?.[0] || null,
    venue: (it["container-title"] || [])[0] || null,
  }));
}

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
  if (name === "scihub_mirrors") {
    const list = mirrors(env);
    const probes = await Promise.all(
      list.map(async (m) => {
        try {
          const r = await fetch(m + "/", { headers: { "user-agent": UA }, redirect: "follow" });
          return { mirror: m, status: r.status, ok: r.ok, finalUrl: r.url };
        } catch (e: any) {
          return { mirror: m, ok: false, error: String(e && e.message ? e.message : e) };
        }
      })
    );
    return { mirrors: probes };
  }
  throw new Error(`Unknown tool: ${name}`);
}

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleRpc(msg: any, env: Env): Promise<any> {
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

const PAGE = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sci-Hub MCP — جرّب بنفسك</title>
<style>
body{font-family:system-ui,sans-serif;background:#82C2E8;color:#0b3a63;margin:0;padding:24px}
main{max-width:720px;margin:auto;background:#fff;border-radius:16px;padding:24px}
h1{margin:0 0 4px;color:#0F4E82} p{margin:4px 0 16px}
input{width:100%;box-sizing:border-box;padding:12px;border:2px solid #0F4E82;border-radius:10px;font-size:16px;direction:ltr;text-align:left}
.row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
button{background:#0F4E82;color:#fff;border:0;border-radius:10px;padding:12px 18px;font-size:15px;cursor:pointer}
button.ghost{background:#e8f2fa;color:#0F4E82}
pre{background:#0b3a63;color:#e8f2fa;border-radius:10px;padding:14px;overflow:auto;direction:ltr;text-align:left;white-space:pre-wrap;word-break:break-all}
a.pdf{display:inline-block;background:#EBB84A;color:#0b3a63;font-weight:700;border-radius:10px;padding:12px 18px;text-decoration:none;margin-top:10px}
</style></head><body><main>
<h1>Sci-Hub MCP</h1>
<p>الصق DOI أو عنوان بحث أو رابط مقال، وجرّب الحل مباشرة. أو ابحث بالكلمات أولاً لتلقى الـ DOI.</p>
<input id="q" placeholder="10.1038/nature12373">
<div class="row">
<button onclick="run('scihub_resolve',{identifier:q.value})">حلّ واجلب PDF</button>
<button class="ghost" onclick="run('scihub_search',{query:q.value,limit:5})">بحث CrossRef</button>
<button class="ghost" onclick="run('scihub_mirrors',{})">فحص المرايا</button>
</div>
<div id="out"></div>
<script>
const q=document.getElementById('q'),out=document.getElementById('out');
async function run(name,args){
  out.innerHTML='<p>جارٍ التنفيذ…</p>';
  try{
    const r=await fetch('/mcp',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
    const d=await r.json();
    const data=d.result?.structuredContent||d;
    let html='';
    if(data.pdfUrl)html+='<a class="pdf" target="_blank" href="'+data.pdfUrl+'">فتح PDF</a>';
    if(data.manualLinks)html+=data.manualLinks.map(u=>'<div><a target="_blank" href="'+u+'">'+u+'</a></div>').join('');
    if(data.results)html+=data.results.map(x=>'<div><a href="#" onclick="q.value=\\''+x.doi+'\\';return false">'+x.doi+'</a> — '+(x.title||'')+'</div>').join('');
    out.innerHTML=html+'<pre>'+JSON.stringify(data,null,2).replace(/</g,'&lt;')+'</pre>';
  }catch(e){out.innerHTML='<pre>'+e+'</pre>'}
}
q.addEventListener('keydown',e=>{if(e.key==='Enter')run('scihub_resolve',{identifier:q.value})});
</script></main></body></html>`;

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
