import { connect } from "node:tls";
import type { Prisma, Severity } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { fetchSitemap, USER_AGENT } from "@/lib/providers/site";
import { fetchOne } from "@/lib/services/crawl";
import { getSetting } from "@/lib/settings";
import { parseRobots } from "@/lib/site/extract";
import { normalizeUrl } from "@/lib/site/url";

/**
 * Günlük kritik kontroller (worker'da çalışır). Tarama haftalıktır; bunlar her gün:
 * önemli sayfalar açılıyor mu / noindex / canonical, robots.txt siteyi kapatıyor mu,
 * site haritası okunuyor mu ve URL sayısı düştü mü, SSL sertifikası bitiyor mu.
 * Her sorun (tür, anahtar) başına tek açık uyarı tutulur; açılışta ve düzelince birer e-posta gider.
 */
export type Finding = { type: string; key: string; severity: Severity; title: string; detail: Record<string, unknown> };

export const ALERT_TYPE_LABEL: Record<string, string> = {
  page_down: "Önemli sayfa açılmıyor",
  page_noindex: "Önemli sayfada noindex",
  page_canonical: "Önemli sayfanın canonical'ı başka adres",
  page_redirect: "Önemli sayfa yönlendiriyor",
  robots_blocks: "robots.txt siteyi kapatıyor",
  robots_error: "robots.txt okunamıyor",
  sitemap_error: "Site haritası okunamıyor",
  sitemap_drop: "Site haritasındaki URL sayısı düştü",
  ssl_expiring: "SSL sertifikası bitiyor",
  ssl_error: "SSL sertifikası okunamadı",
  ai_mention_lost: "AI yanıtlarında anılma kaybı",
  backlink_lost: "Önemli bağlantı kaybedildi",
  extlink_lost: "Dış yayındaki bağlantı kayboldu",
};

export const AI_ALERT_PREFIX = "ai_";
export const BACKLINK_ALERT_PREFIX = "backlink_";
export const GBP_ALERT_PREFIX = "gbp_";
/** Bütçe eşik uyarıları (services/budget.ts) kendi senkronunda açılır/kapanır. */
export const BUDGET_ALERT_PREFIX = "budget_";
/** Dış yayın bağlantı uyarıları (services/external.ts) kendi kontrolünde açılır/kapanır. */
export const EXTLINK_ALERT_PREFIX = "extlink_";

const DAY = 86_400_000;

/** Site haritası düşüşü: taban (son sağlıklı sayı) ile karşılaştırılır; düşüş sürdükçe taban değişmez. */
export function sitemapDrop(current: number, baseline: number | null, dropPercent: number) {
  if (!baseline || baseline <= 0) return { dropped: false, baseline: current, percent: 0 };
  const limit = baseline * (1 - dropPercent / 100);
  if (current < limit) return { dropped: true, baseline, percent: Math.round((1 - current / baseline) * 100) };
  return { dropped: false, baseline: current, percent: 0 };
}

export function sslSeverity(daysLeft: number, warnDays: number): Severity | null {
  if (daysLeft <= 3) return "CRITICAL";
  if (daysLeft <= warnDays) return "HIGH";
  return null;
}

function certExpiry(host: string): Promise<Date> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port: 443, servername: host, timeout: 15_000 }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      if (!cert?.valid_to) return reject(new Error("Sertifika bilgisi alınamadı"));
      resolve(new Date(cert.valid_to));
    });
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("Zaman aşımı"));
    });
    socket.on("error", (e) => reject(e));
  });
}

export async function collectFindings(projectId: string) {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const settings = await getSetting(projectId, "alerts");
  const out: Finding[] = [];
  const origin = new URL(project.siteUrl).origin;

  // 1) robots.txt
  let robots: ReturnType<typeof parseRobots> | null = null;
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    if (res.status >= 500) out.push({ type: "robots_error", key: "robots", severity: "HIGH", title: ALERT_TYPE_LABEL.robots_error, detail: { status: res.status } });
    else if (res.ok) robots = parseRobots(await res.text());
  } catch {
    out.push({ type: "robots_error", key: "robots", severity: "HIGH", title: ALERT_TYPE_LABEL.robots_error, detail: { error: "Bağlantı hatası" } });
  }
  if (robots?.blocksAll) out.push({ type: "robots_blocks", key: "robots", severity: "CRITICAL", title: ALERT_TYPE_LABEL.robots_blocks, detail: {} });

  // 2) Önemli sayfalar
  for (const path of settings.importantPaths) {
    const url = normalizeUrl(path, origin);
    if (!url) continue;
    const m = await fetchOne(url);
    if (m.statusCode === 0 || m.statusCode >= 400) {
      out.push({ type: "page_down", key: path, severity: "CRITICAL", title: `${ALERT_TYPE_LABEL.page_down}: ${path}`, detail: { status: m.statusCode, error: m.error } });
      continue;
    }
    if (m.redirects.length) out.push({ type: "page_redirect", key: path, severity: "HIGH", title: `${ALERT_TYPE_LABEL.page_redirect}: ${path}`, detail: { to: m.finalUrl } });
    if (/\bnoindex\b/i.test(m.robots ?? "")) out.push({ type: "page_noindex", key: path, severity: "CRITICAL", title: `${ALERT_TYPE_LABEL.page_noindex}: ${path}`, detail: { robots: m.robots } });
    const self = m.finalUrl ?? url;
    if (m.canonical && m.canonical !== self) out.push({ type: "page_canonical", key: path, severity: "HIGH", title: `${ALERT_TYPE_LABEL.page_canonical}: ${path}`, detail: { canonical: m.canonical } });
    if (robots && !robots.allowed(new URL(self).pathname)) out.push({ type: "robots_blocks", key: path, severity: "CRITICAL", title: `robots.txt önemli sayfayı engelliyor: ${path}`, detail: {} });
  }

  // 3) Site haritası
  const site = await prisma.integration.findUnique({ where: { projectId_kind: { projectId, kind: "SITE" } }, select: { id: true, config: true } });
  const config = (site?.config ?? {}) as Record<string, unknown>;
  try {
    const urls = await fetchSitemap(project.siteUrl);
    const baseline = typeof config.sitemapBaseline === "number" ? config.sitemapBaseline : null;
    const r = sitemapDrop(urls.length, baseline, settings.sitemapDropPercent);
    if (r.dropped) out.push({ type: "sitemap_drop", key: "sitemap", severity: "HIGH", title: ALERT_TYPE_LABEL.sitemap_drop, detail: { current: urls.length, baseline: r.baseline, percent: r.percent } });
    if (site && r.baseline !== baseline) await prisma.integration.update({ where: { id: site.id }, data: { config: { ...config, sitemapBaseline: r.baseline } as Prisma.InputJsonValue } });
  } catch (e) {
    out.push({ type: "sitemap_error", key: "sitemap", severity: "HIGH", title: ALERT_TYPE_LABEL.sitemap_error, detail: { error: e instanceof Error ? e.message : "Bilinmeyen hata" } });
  }

  // 4) SSL
  const host = new URL(project.siteUrl).hostname;
  if (new URL(project.siteUrl).protocol === "https:") {
    try {
      const expires = await certExpiry(host);
      const daysLeft = Math.floor((expires.getTime() - Date.now()) / DAY);
      const sev = sslSeverity(daysLeft, settings.sslWarnDays);
      if (sev) out.push({ type: "ssl_expiring", key: host, severity: sev, title: `${ALERT_TYPE_LABEL.ssl_expiring}: ${daysLeft} gün kaldı`, detail: { expires: expires.toISOString(), daysLeft } });
    } catch (e) {
      out.push({ type: "ssl_error", key: host, severity: "HIGH", title: ALERT_TYPE_LABEL.ssl_error, detail: { error: e instanceof Error ? e.message : "Bilinmeyen hata" } });
    }
  }
  return out;
}

/** Bulguları açık uyarılarla eşitler: yeni → açılır, sürüyor → güncellenir, artık yok → kapanır. */
export async function reconcileAlerts(projectId: string, findings: Finding[]) {
  const now = new Date();
  // AI görünürlüğü ve backlink uyarıları kendi çalıştırmalarında açılır/kapanır; günlük kontrol onlara dokunmaz.
  const open = await prisma.alert.findMany({ where: { projectId, resolvedAt: null, NOT: [{ type: { startsWith: AI_ALERT_PREFIX } }, { type: { startsWith: BACKLINK_ALERT_PREFIX } }, { type: { startsWith: GBP_ALERT_PREFIX } }, { type: { startsWith: BUDGET_ALERT_PREFIX } }, { type: { startsWith: EXTLINK_ALERT_PREFIX } }] } });
  const k = (t: string, key: string) => `${t}\u0000${key}`;
  const openByKey = new Map(open.map((a) => [k(a.type, a.key), a]));
  const seen = new Set<string>();
  let opened = 0;
  for (const f of findings) {
    const id = k(f.type, f.key);
    if (seen.has(id)) continue;
    seen.add(id);
    const existing = openByKey.get(id);
    if (existing) {
      await prisma.alert.update({ where: { id: existing.id }, data: { lastSeenAt: now, severity: f.severity, title: f.title, detail: f.detail as Prisma.InputJsonValue } });
    } else {
      await prisma.alert.create({ data: { projectId, type: f.type, key: f.key, severity: f.severity, title: f.title, detail: f.detail as Prisma.InputJsonValue, openedAt: now, lastSeenAt: now } });
      opened++;
    }
  }
  const toResolve = open.filter((a) => !seen.has(k(a.type, a.key)));
  if (toResolve.length) await prisma.alert.updateMany({ where: { id: { in: toResolve.map((a) => a.id) } }, data: { resolvedAt: now } });
  return { opened, resolved: toResolve.length, open: seen.size };
}

export async function alertRecipients(projectId: string) {
  const s = await getSetting(projectId, "alerts");
  if (s.recipients.length) return s.recipients;
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { email: true } });
  return admins.map((a) => a.email);
}

/** Bildirilmemiş açılış/kapanışları tek e-postada gönderir. SMTP yoksa açılışlar bekler (SMTP kurulunca gider). */
export async function notifyAlerts(projectId: string) {
  // Hiç bildirilmeden kapanan uyarı için kapanış e-postası anlamsız: sessizce işaretlenir.
  await prisma.alert.updateMany({ where: { projectId, resolvedAt: { not: null }, notifiedOpenAt: null, notifiedResolveAt: null }, data: { notifiedResolveAt: new Date() } });
  const [opened, resolved] = await Promise.all([
    prisma.alert.findMany({ where: { projectId, resolvedAt: null, notifiedOpenAt: null }, orderBy: [{ severity: "asc" }, { openedAt: "asc" }] }),
    prisma.alert.findMany({ where: { projectId, resolvedAt: { not: null }, notifiedOpenAt: { not: null }, notifiedResolveAt: null }, orderBy: { resolvedAt: "asc" } }),
  ]);
  if (!opened.length && !resolved.length) return { sent: false, opened: 0, resolved: 0 };
  if (!mailConfigured()) return { sent: false, opened: opened.length, resolved: resolved.length, reason: "SMTP ayarlı değil" };
  const to = await alertRecipients(projectId);
  if (!to.length) return { sent: false, opened: opened.length, resolved: resolved.length, reason: "Alıcı yok" };
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  const panel = env().APP_URL.replace(/\/+$/, "");
  const sev = { CRITICAL: "KRİTİK", HIGH: "Yüksek", MEDIUM: "Orta", LOW: "Düşük" } as const;
  const onlyBudget = opened.length > 0 && opened.every((a) => a.type.startsWith(BUDGET_ALERT_PREFIX));
  const lines: string[] = [];
  if (opened.length) {
    lines.push("Yeni sorunlar:", ...opened.map((a) => `  • [${sev[a.severity]}] ${a.title}`), "");
  }
  if (resolved.length) {
    lines.push("Düzelenler:", ...resolved.map((a) => `  ✓ ${a.title}`), "");
  }
  if (panel) lines.push(`Ayrıntılar: ${panel}${onlyBudget ? "/api-control-center/butce" : "/teknik-seo"}`);
  const critical = opened.some((a) => a.severity === "CRITICAL");
  const subject = onlyBudget
    ? `${critical ? "[KRİTİK] " : ""}${project.name}: DataForSEO bütçe uyarısı`
    : opened.length
    ? `${critical ? "[KRİTİK] " : ""}${project.name}: ${opened.length} yeni site sorunu${resolved.length ? `, ${resolved.length} düzeldi` : ""}`
    : `${project.name}: ${resolved.length} site sorunu düzeldi`;
  await sendMail(to.join(", "), subject, lines.join("\n"));
  const now = new Date();
  await prisma.$transaction([
    prisma.alert.updateMany({ where: { id: { in: opened.map((a) => a.id) } }, data: { notifiedOpenAt: now } }),
    prisma.alert.updateMany({ where: { id: { in: resolved.map((a) => a.id) } }, data: { notifiedResolveAt: now } }),
  ]);
  return { sent: true, opened: opened.length, resolved: resolved.length };
}

export async function runChecks(projectId: string) {
  const findings = await collectFindings(projectId);
  const r = await reconcileAlerts(projectId, findings);
  const mail = await notifyAlerts(projectId);
  return { ...r, mail };
}
