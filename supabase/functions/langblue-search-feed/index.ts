const PUBLISHERS = [
  { name: "Axios", domain: "axios.com" },
  { name: "CNN", domain: "cnn.com" },
  { name: "GB News", domain: "gbnews.com" },
  { name: "Novara Media", domain: "novaramedia.com" },
  { name: "Newsweek", domain: "newsweek.com" },
  { name: "The Economist", domain: "economist.com" },
  { name: "Bloomberg", domain: "bloomberg.com" },
  { name: "CNA", domain: "channelnewsasia.com" },
  { name: "CGTN", domain: "cgtn.com" },
];

const ALLOWED_ORIGINS = new Set([
  "https://lngbl.github.io",
  "https://www.lngbl.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
]);
const requestCounts = new Map<string, { count: number; resetAt: number }>();

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function xmlDecode(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function tagValue(xml: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + escaped + ">", "i"));
  return match ? xmlDecode(match[1]) : "";
}

function normalizeText(value: string): string {
  return String(value || "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function tokenize(value: string): string[] {
  return normalizeText(value).split(" ").filter((term) => term.length > 1);
}

function canonicalUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol)) return value.trim();
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith("utm_") ||
          ["fbclid", "gclid", "mc_cid", "mc_eid"].includes(key.toLowerCase())) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    url.pathname = url.pathname.replace(/\/$/, "");
    return url.toString();
  } catch {
    return value.trim();
  }
}

function parseItems(xml: string, publisher: { name: string; domain: string }) {
  const blocks = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
  const items: any[] = [];
  for (const block of blocks) {
    const title = tagValue(block, "title");
    const url = tagValue(block, "link");
    if (!title || !url) continue;
    try {
      const parsed = new URL(url);
      if (!["https:", "http:"].includes(parsed.protocol)) continue;
      if (parsed.hostname !== "news.google.com" &&
          !parsed.hostname.endsWith("." + publisher.domain) &&
          parsed.hostname !== publisher.domain) continue;
    } catch { continue; }
    const publishedRaw = tagValue(block, "pubDate");
    const published = publishedRaw ? new Date(publishedRaw) : null;
    items.push({
      id: publisher.domain + ":" + encodeURIComponent(url).slice(0, 100),
      title: title.slice(0, 240),
      summary: tagValue(block, "description").slice(0, 420),
      url,
      published_at: published && Number.isFinite(published.getTime()) ? published.toISOString() : null,
      publisher: publisher.name,
      domain: publisher.domain,
    });
  }
  return items;
}

function relevance(item: any, query: string): number {
  const queryText = normalizeText(query);
  const terms = tokenize(query);
  const title = normalizeText(item.title);
  const summary = normalizeText(item.summary);
  const titleTerms = new Set(tokenize(title));
  const summaryTerms = new Set(tokenize(summary));
  let score = 0;
  if (terms.length) {
    const titleCoverage = terms.filter((term) => titleTerms.has(term)).length / terms.length;
    const summaryCoverage = terms.filter((term) => summaryTerms.has(term)).length / terms.length;
    score = titleCoverage * 10 + summaryCoverage * 3.5;
    if (queryText && title.includes(queryText)) score += 4;
    else if (queryText && summary.includes(queryText)) score += 1.5;
  }
  if (item.published_at) {
    const ageHours = Math.max(0, (Date.now() - new Date(item.published_at).getTime()) / 3600000);
    score += Math.max(0, 3.6 - ageHours * 0.05);
  }
  return Math.round(score * 10000) / 10000;
}

function rankAndDeduplicate(items: any[], query: string): any[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const candidates = items.map((item, index) => ({
    ...item, rank_score: relevance(item, query), _index: index,
  })).filter((item) => {
    const urlKey = canonicalUrl(item.url || "");
    const titleKey = normalizeText(item.title || "");
    if ((urlKey && seenUrls.has(urlKey)) || (titleKey && seenTitles.has(titleKey))) return false;
    if (urlKey) seenUrls.add(urlKey);
    if (titleKey) seenTitles.add(titleKey);
    return true;
  });

  const ranked: any[] = [];
  let previousDomain: string | null = null;
  while (candidates.length) {
    let bestIndex = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    candidates.forEach((item, index) => {
      const adjusted = item.rank_score - (item.domain === previousDomain ? 1.25 : 0);
      if (adjusted > bestScore || (adjusted === bestScore && item._index < candidates[bestIndex]._index)) {
        bestScore = adjusted;
        bestIndex = index;
      }
    });
    const [chosen] = candidates.splice(bestIndex, 1);
    delete chosen._index;
    ranked.push(chosen);
    previousDomain = chosen.domain || null;
  }
  return ranked;
}

function rateLimit(request: Request): boolean {
  const ip = request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const current = requestCounts.get(ip);
  if (!current || current.resetAt <= now) {
    requestCounts.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > 15;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);

  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ error: "Origin not allowed" }), { status: 403, headers });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Use POST" }), { status: 405, headers });
  }
  if (rateLimit(request)) {
    return new Response(JSON.stringify({ error: "Search limit reached. Please wait a minute." }), {
      status: 429, headers: { ...headers, "Retry-After": "60" },
    });
  }

  let body: any;
  try { body = await request.json(); } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400, headers });
  }
  const query = typeof body?.query === "string" ? body.query.replace(/\s+/g, " ").trim().slice(0, 180) : "";
  if (query.length < 2) {
    return new Response(JSON.stringify({ error: "Enter at least two characters." }), { status: 400, headers });
  }

  const isPersian = /[\u0600-\u06ff]/.test(query);
  const locale = isPersian
    ? { hl: "fa", gl: "DE", ceid: "DE:fa" }
    : { hl: "en-US", gl: "US", ceid: "US:en" };

  const sourceResults = await Promise.all(PUBLISHERS.map(async (publisher) => {
    const params = new URLSearchParams({
      q: "site:" + publisher.domain + " " + query,
      hl: locale.hl, gl: locale.gl, ceid: locale.ceid,
    });
    const feedUrl = "https://news.google.com/rss/search?" + params.toString();
    try {
      const response = await fetch(feedUrl, {
        headers: { "User-Agent": "LangBlue-Discover/1.0 (RSS feed reader)", "Accept": "application/rss+xml, application/xml, text/xml" },
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) throw new Error("RSS source returned " + response.status);
      const xml = (await response.text()).slice(0, 1_500_000);
      const items = parseItems(xml, publisher).slice(0, 5);
      return { publisher: publisher.name, domain: publisher.domain, available: true, count: items.length, items };
    } catch {
      return { publisher: publisher.name, domain: publisher.domain, available: false, count: 0, items: [] };
    }
  }));

  const items = rankAndDeduplicate(sourceResults.flatMap((source) => source.items), query);
  const responseBody = {
    query,
    generated_at: new Date().toISOString(),
    total: items.length,
    sources: sourceResults.map(({ publisher, domain, available, count }) => ({ publisher, domain, available, count })),
    items: items.slice(0, 36),
  };
  return new Response(JSON.stringify(responseBody), {
    status: 200,
    headers: { ...headers, "Cache-Control": "public, max-age=120" },
  });
});
