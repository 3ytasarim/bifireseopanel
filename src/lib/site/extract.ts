import { parse, type HTMLElement } from "node-html-parser";
import { normalizeUrl, sameOrigin } from "./url";
import { fingerprint } from "./fingerprint";

/**
 * Bir HTML sayfasından SEO alanlarını ve iç bağlantıları çıkarır (saf modül).
 * Bağlantılar normalleştirilir; yalnız aynı sitenin http(s) adresleri "internal" sayılır.
 */
export type ExtractedLink = { url: string; anchor: string | null; nofollow: boolean };

export type Extracted = {
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  robots: string | null;
  h1Count: number;
  h1: string | null;
  wordCount: number;
  textHash: string | null;
  simhash: string | null;
  imagesMissingAlt: number;
  internalLinks: ExtractedLink[];
};

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|mp4|webm|mp3|woff2?|ttf|css|js|xml|txt|json)$/i;

const clean = (s: string | undefined | null) => {
  const v = (s ?? "").replace(/\s+/g, " ").trim();
  return v || null;
};

export function extractPage(html: string, pageUrl: string): Extracted {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  const head = root.querySelector("head") ?? root;
  const meta = (name: string) => clean(head.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? head.querySelector(`meta[name="${name.toUpperCase()}"]`)?.getAttribute("content"));
  const canonicalHref = head.querySelector('link[rel="canonical"]')?.getAttribute("href");

  const h1s = root.querySelectorAll("h1");
  const body = root.querySelector("body") ?? root;
  const main: HTMLElement = body.querySelector("main") ?? body;
  const text = clean(main.textContent) ?? "";
  const wordCount = text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;

  const imagesMissingAlt = main.querySelectorAll("img").filter((img) => {
    const alt = img.getAttribute("alt");
    // alt="" bilinçli dekoratif işaretidir; yalnız hiç olmayan alt eksik sayılır.
    return alt === undefined || alt === null;
  }).length;

  const seen = new Map<string, ExtractedLink>();
  for (const a of body.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript|whatsapp|sms):/i.test(href)) continue;
    const url = normalizeUrl(href, pageUrl);
    if (!url || !sameOrigin(url, pageUrl) || SKIP_EXT.test(new URL(url).pathname)) continue;
    if (url === normalizeUrl(pageUrl)) continue;
    const anchor = clean(a.textContent) ?? clean(a.querySelector("img")?.getAttribute("alt")) ?? clean(a.getAttribute("aria-label"));
    const nofollow = /\bnofollow\b/i.test(a.getAttribute("rel") ?? "");
    // Aynı hedefe birden çok bağlantı: ilk anlamlı bağlantı metni saklanır.
    const prev = seen.get(url);
    if (!prev) seen.set(url, { url, anchor: anchor?.slice(0, 160) ?? null, nofollow });
    else if (!prev.anchor && anchor) prev.anchor = anchor.slice(0, 160);
  }

  return {
    title: clean(head.querySelector("title")?.textContent),
    metaDescription: meta("description"),
    canonical: canonicalHref ? normalizeUrl(canonicalHref, pageUrl) : null,
    robots: meta("robots"),
    h1Count: h1s.length,
    h1: clean(h1s[0]?.textContent)?.slice(0, 300) ?? null,
    wordCount,
    ...fingerprint(text),
    imagesMissingAlt,
    internalLinks: [...seen.values()],
  };
}

/** robots.txt'den "User-agent: *" (ve bizim ajanımız) için Disallow/Allow kuralları; en uzun eşleşen kural kazanır. */
export function parseRobots(txt: string, agent = "bifireseogeo") {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "disallow" || key === "allow") current.rules.push({ allow: key === "allow", path: value });
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const rules = (mine ?? groups.find((g) => g.agents.includes("*")))?.rules ?? [];
  return {
    rules,
    /** Kök yol (/) tamamen engelli mi? */
    blocksAll: rules.some((r) => !r.allow && r.path === "/") && !rules.some((r) => r.allow && r.path === "/"),
    allowed(path: string) {
      let best: { allow: boolean; len: number } | null = null;
      for (const r of rules) {
        if (!r.path) continue;
        const pattern = new RegExp("^" + r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
        if (pattern.test(path) && (!best || r.path.length > best.len || (r.path.length === best.len && r.allow))) best = { allow: r.allow, len: r.path.length };
      }
      return best ? best.allow : true;
    },
  };
}
