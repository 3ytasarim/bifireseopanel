import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ConsumerApproach, ExternalPlatform, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { touchJob } from "@/lib/jobs/queue";
import { USER_AGENT } from "@/lib/providers/site";
import { isPrivateAddress, parseExternalPage, toSiteUrl, type ParsedExternal } from "@/lib/content/core";
import { normalizeUrl } from "@/lib/site/url";
import { EXTLINK_ALERT_PREFIX } from "./checks";

/**
 * Dış yayınlar (Blogger, WordPress, Medium, Tumblr, Substack…): kayıt + haftalık bağlantı kontrolü.
 * Kontrol ücretsizdir; yayın başına tek istek. Worker ve sunucu ortak (next/* yok).
 */

export const ALERT_EXTLINK_LOST = `${EXTLINK_ALERT_PREFIX}lost`;
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 3_000_000;
const MAX_REDIRECTS = 5;
const DELAY_MS = 2_000;

export class ExternalInputError extends Error {
  constructor(
    message: string,
    readonly field: string,
  ) {
    super(message);
    this.name = "ExternalInputError";
  }
}

export type ExtDeps = { fetchImpl?: typeof fetch; resolve?: (host: string) => Promise<string[]>; now?: () => Date; delayMs?: number };

const defaultResolve = async (host: string) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Adres dış dünyaya mı (yerel / özel ağa istek atılmaz). Her yönlendirmede yeniden sorulur. */
async function assertPublic(url: URL, resolve: (h: string) => Promise<string[]>) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Yalnız http(s) adresleri kontrol edilir.");
  if (url.username || url.password) throw new Error("Adreste kullanıcı bilgisi olamaz.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Yerel adres kontrol edilmez.");
  const addrs = isIP(host) ? [host] : await resolve(host);
  if (!addrs.length || addrs.some(isPrivateAddress)) throw new Error("Özel ağ adresi kontrol edilmez.");
}

export type ExtFetch = { status: number; finalUrl: string; html: string | null; robotsHeader: string | null; error: string | null };

/** Dış sayfayı güvenli biçimde çeker: yönlendirmeler elle, boyut ve süre sınırlı. */
export async function fetchExternal(url: string, deps: ExtDeps = {}): Promise<ExtFetch> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const resolve = deps.resolve ?? defaultResolve;
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublic(new URL(current), resolve);
      const res = await fetchImpl(current, {
        redirect: "manual",
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.5" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel().catch(() => undefined);
        if (hop === MAX_REDIRECTS) return { status: res.status, finalUrl: current, html: null, robotsHeader: null, error: "Çok fazla yönlendirme" };
        current = new URL(loc, current).toString();
        continue;
      }
      const robotsHeader = res.headers.get("x-robots-tag");
      const isHtml = /text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "");
      if (!res.ok || !isHtml) {
        await res.body?.cancel().catch(() => undefined);
        return { status: res.status, finalUrl: current, html: null, robotsHeader, error: res.ok ? "Sayfa HTML değil" : `HTTP ${res.status}` };
      }
      return { status: res.status, finalUrl: current, html: await readLimited(res), robotsHeader, error: null };
    }
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" || e.name === "AbortError" ? "Zaman aşımı" : e.message.startsWith("Yalnız") || e.message.includes("adres") ? e.message : "Bağlantı hatası") : "Bağlantı hatası";
    return { status: 0, finalUrl: current, html: null, robotsHeader: null, error: msg };
  }
  return { status: 0, finalUrl: current, html: null, robotsHeader: null, error: "Bağlantı hatası" };
}

async function readLimited(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// ───────────── Kayıt ─────────────

export type PublicationInput = {
  url: string;
  platform: ExternalPlatform;
  title: string | null;
  publishedOn: Date | null;
  approach: ConsumerApproach | null;
  note: string | null;
  /** Satır başına: "adres | bağlantı metni" (metin isteğe bağlı). */
  links: string;
};

/** Hedef satırlarını çözer: site dışı / geçersiz satır hata verir. */
export function parseTargetLines(text: string, siteUrl: string) {
  const out = new Map<string, string | null>();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 50) throw new ExternalInputError("En fazla 50 hedef adres.", "links");
  for (const line of lines) {
    const [rawUrl, ...rest] = line.split("|");
    const target = toSiteUrl(rawUrl.trim(), siteUrl, siteUrl);
    if (!target) throw new ExternalInputError(`Bifire adresi değil: ${rawUrl.trim().slice(0, 80)}`, "links");
    const anchor = rest.join("|").trim().slice(0, 160) || null;
    if (!out.has(target) || (anchor && !out.get(target))) out.set(target, anchor);
  }
  return out;
}

async function pageIds(projectId: string, urls: string[]) {
  if (!urls.length) return new Map<string, string>();
  const pages = await prisma.page.findMany({ where: { projectId, url: { in: urls } }, select: { id: true, url: true } });
  return new Map(pages.map((p) => [p.url, p.id]));
}

export async function savePublication(projectId: string, input: PublicationInput, actorId: string | null, id?: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } });
  const url = normalizeUrl(input.url);
  if (!url) throw new ExternalInputError("Geçerli bir http(s) adresi girin.", "url");
  if (toSiteUrl(url, url, project.siteUrl)) throw new ExternalInputError("Bu adres Bifire sitesinin kendisi; dış yayın adresi girin.", "url");
  const targets = parseTargetLines(input.links, project.siteUrl);
  const dup = await prisma.externalPublication.findFirst({ where: { projectId, url, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (dup) throw new ExternalInputError("Bu adres zaten kayıtlı.", "url");
  const ids = await pageIds(projectId, [...targets.keys()]);
  const data = { platform: input.platform, url, title: input.title, publishedOn: input.publishedOn, approach: input.approach, note: input.note };

  return prisma.$transaction(async (tx) => {
    const pub = id
      ? await tx.externalPublication.update({ where: { id, projectId }, data })
      : await tx.externalPublication.create({ data: { ...data, projectId, createdById: actorId } });
    const existing = await tx.externalLink.findMany({ where: { publicationId: pub.id } });
    // Kayıttan çıkarılan beklenen bağlantı silinir (keşfedilenler kontrolde yönetilir); kayıp uyarısı kapanır.
    const removed = existing.filter((l) => l.expected && !targets.has(l.targetUrl));
    if (removed.length) {
      await tx.externalLink.deleteMany({ where: { id: { in: removed.map((l) => l.id) } } });
      await tx.alert.updateMany({ where: { projectId, type: ALERT_EXTLINK_LOST, key: { in: removed.map((l) => l.id) }, resolvedAt: null }, data: { resolvedAt: new Date() } });
    }
    for (const [targetUrl, anchor] of targets) {
      const prev = existing.find((l) => l.targetUrl === targetUrl);
      if (prev) await tx.externalLink.update({ where: { id: prev.id }, data: { anchor, expected: true, pageId: ids.get(targetUrl) ?? null } });
      else await tx.externalLink.create({ data: { publicationId: pub.id, targetUrl, anchor, pageId: ids.get(targetUrl) ?? null } });
    }
    return pub;
  });
}

export async function deletePublication(projectId: string, id: string) {
  const links = await prisma.externalLink.findMany({ where: { publicationId: id, publication: { projectId } }, select: { id: true } });
  await prisma.$transaction([
    prisma.alert.updateMany({ where: { projectId, type: ALERT_EXTLINK_LOST, key: { in: links.map((l) => l.id) }, resolvedAt: null }, data: { resolvedAt: new Date() } }),
    prisma.externalPublication.delete({ where: { id, projectId } }),
  ]);
}

// ───────────── Kontrol ─────────────

type LinkRow = { id: string; targetUrl: string; expected: boolean; status: "UNCHECKED" | "FOUND" | "MISSING"; firstFoundAt: Date | null; missingSince: Date | null };

export type LinkChange = { id: string; data: Prisma.ExternalLinkUpdateInput; lost: boolean; found: boolean } | { id: string; remove: true };

/** Sayfa okunduğunda bağlantı satırlarının yeni durumu (saf). Keşfedilen ama artık görülmeyen satır silinir. */
export function planLinkChanges(rows: LinkRow[], parsed: ParsedExternal, now: Date) {
  const changes: LinkChange[] = [];
  for (const r of rows) {
    const f = parsed.links.get(r.targetUrl);
    if (f) {
      changes.push({ id: r.id, lost: false, found: r.status === "MISSING", data: { status: "FOUND", foundAnchor: f.anchor, rel: f.rel, firstFoundAt: r.firstFoundAt ?? now, lastFoundAt: now, missingSince: null, lastCheckedAt: now } });
    } else if (!r.expected) {
      changes.push({ id: r.id, remove: true });
    } else {
      changes.push({ id: r.id, lost: r.status === "FOUND", found: false, data: { status: "MISSING", foundAnchor: null, rel: null, missingSince: r.missingSince ?? now, lastCheckedAt: now } });
    }
  }
  const known = new Set(rows.map((r) => r.targetUrl));
  const discovered = [...parsed.links].filter(([u]) => !known.has(u)).map(([targetUrl, f]) => ({ targetUrl, ...f }));
  return { changes, discovered };
}

export async function checkPublication(id: string, deps: ExtDeps = {}) {
  const now = deps.now?.() ?? new Date();
  const pub = await prisma.externalPublication.findUniqueOrThrow({ where: { id }, include: { project: { select: { siteUrl: true } }, links: true } });
  const r = await fetchExternal(pub.url, deps);
  if (!r.html) {
    // Sayfa okunamadı: bağlantılar "yok" sayılmaz, yalnız yayın "erişilemedi" olur.
    await prisma.externalPublication.update({ where: { id }, data: { lastCheckedAt: now, httpStatus: r.status, reachable: false, checkError: r.error } });
    return { id, reachable: false, lost: 0, found: 0 };
  }
  const parsed = parseExternalPage(r.html, r.finalUrl, pub.project.siteUrl, r.robotsHeader);
  const { changes, discovered } = planLinkChanges(pub.links, parsed, now);
  const ids = await pageIds(pub.projectId, discovered.map((d) => d.targetUrl));
  const lostIds = changes.filter((c) => "lost" in c && c.lost).map((c) => c.id);
  const foundIds = changes.filter((c) => "found" in c && c.found).map((c) => c.id);
  const foundAll = changes.filter((c) => "data" in c && c.data.status === "FOUND").map((c) => c.id);

  await prisma.$transaction([
    prisma.externalPublication.update({ where: { id }, data: { lastCheckedAt: now, httpStatus: r.status, reachable: true, noindex: parsed.noindex, canonical: parsed.canonical, checkError: null } }),
    ...changes.map((c) => ("remove" in c ? prisma.externalLink.delete({ where: { id: c.id } }) : prisma.externalLink.update({ where: { id: c.id }, data: c.data }))),
    prisma.externalLink.createMany({
      data: discovered.map((d) => ({ publicationId: id, targetUrl: d.targetUrl, expected: false, pageId: ids.get(d.targetUrl) ?? null, status: "FOUND" as const, foundAnchor: d.anchor, rel: d.rel, firstFoundAt: now, lastFoundAt: now, lastCheckedAt: now })),
      skipDuplicates: true,
    }),
    ...(foundAll.length ? [prisma.alert.updateMany({ where: { projectId: pub.projectId, type: ALERT_EXTLINK_LOST, key: { in: foundAll }, resolvedAt: null }, data: { resolvedAt: now } })] : []),
  ]);
  for (const linkId of lostIds) {
    const link = pub.links.find((l) => l.id === linkId)!;
    const open = await prisma.alert.findFirst({ where: { projectId: pub.projectId, type: ALERT_EXTLINK_LOST, key: linkId, resolvedAt: null }, select: { id: true } });
    if (open) continue;
    await prisma.alert.create({
      data: {
        projectId: pub.projectId,
        type: ALERT_EXTLINK_LOST,
        key: linkId,
        severity: "MEDIUM",
        title: `Dış yayındaki bağlantı kayboldu: ${new URL(pub.url).hostname} → ${new URL(link.targetUrl).pathname}`,
        detail: { publicationId: id, publicationUrl: pub.url, targetUrl: link.targetUrl } as Prisma.InputJsonValue,
        openedAt: now,
        lastSeenAt: now,
      },
    });
  }
  return { id, reachable: true, lost: lostIds.length, found: foundIds.length, discovered: discovered.length };
}

/** Haftalık iş: etkin bütün yayınlar, aralarında bekleyerek. */
export async function runExternalChecks(projectId: string, jobId: string | null = null, deps: ExtDeps = {}) {
  const pubs = await prisma.externalPublication.findMany({ where: { projectId, active: true }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const delay = deps.delayMs ?? DELAY_MS;
  let unreachable = 0;
  let lost = 0;
  for (const [i, p] of pubs.entries()) {
    if (i > 0 && delay > 0) await new Promise((r) => setTimeout(r, delay));
    const r = await checkPublication(p.id, deps);
    if (!r.reachable) unreachable++;
    lost += r.lost;
    if (jobId) await touchJob(jobId);
  }
  return { checked: pubs.length, unreachable, lost };
}
