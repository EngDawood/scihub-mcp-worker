// Sci-Hub resolution, CrossRef search, and mirror probing.
//
// Mirror logic adapted from yashimosh/biblio-mcp (MIT):
// https://github.com/yashimosh/biblio-mcp — try mirrors in order, extract the
// PDF src from embed/iframe#pdf or the save-button onclick. Sci-Hub captcha
// pages often still embed the PDF URL, so a challenge page can still yield
// a usable link; when it does not, we fall through to the next mirror.

import type { Env } from "../env.ts";

type FetchImpl = typeof fetch;

interface Attempt {
  mirror: string;
  status?: number;
  captcha?: boolean;
  found?: boolean;
  error?: string;
}

const DEFAULT_MIRRORS = [
  "https://sci-hub.ee",
  "https://sci-hub.st",
  "https://sci-hub.ru",
  "https://sci-hub.ren",
  "https://sci-hub.mksa.top",
  "https://sci-hub.hkvisa.net",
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


export async function probeMirrors(env?: Env) {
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

export { mirrors };
