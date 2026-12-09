import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { getSecret } from "@/lib/secrets";
import { getSetting } from "@/lib/settings";
import { secretKey } from "@/lib/integrations/catalog";
import { searchVolumeLive } from "@/lib/providers/dataforseo-serp";
import { round6 } from "@/lib/serp/core";
import { volumeEligible, volumeRecords } from "@/lib/serp/volume";

export { volumeEligible, volumeRecords };
import { DataForSeoNotConfigured, RunRefused } from "./serp";

/**
 * Aylık arama hacmi (Google Ads, Türkiye). Ayın 2'sinde tek çağrıyla bütün aktif kelimeler çekilir.
 * Ücretli olduğu için aynı takvim ayında başarılı bir çekim varsa ikinci kez çağrılmaz (tekrar denemede çift ödeme yok).
 */

export const VOLUME_ENDPOINT = "keywords_data/google_ads/search_volume/live";
/** Tahmini ücret (USD, tek görev, 1000 kelimeye kadar). Kayıt her zaman yanıttaki `cost`. */
export const VOLUME_TASK_USD = 0.075;
export async function runVolumeFetch(projectId: string, jobId: string | null, now = new Date()) {
  const [login, password] = await Promise.all([getSecret(projectId, secretKey("DATAFORSEO", "login")), getSecret(projectId, secretKey("DATAFORSEO", "password"))]);
  if (!login || !password) throw new DataForSeoNotConfigured();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const done = await prisma.apiUsage.findFirst({ where: { projectId, provider: "DATAFORSEO", endpoint: VOLUME_ENDPOINT, ok: true, createdAt: { gte: monthStart } }, select: { id: true } });
  if (done) throw new RunRefused("Bu ay arama hacmi zaten çekildi.");

  const keywords = await prisma.keyword.findMany({ where: { projectId, active: true }, select: { id: true, text: true, normalized: true } });
  const eligible = keywords.filter((k) => volumeEligible(k.text)).slice(0, 1000);
  if (!eligible.length) throw new RunRefused("Arama hacmi çekilecek aktif kelime yok.");
  const measurement = await getSetting(projectId, "measurement");
  const e = env();

  let result;
  try {
    result = await searchVolumeLive(
      { login, password },
      eligible.map((k) => k.text),
      { locationCode: measurement.locationCode, languageCode: measurement.languageCode },
      { baseUrl: e.APP_ENV !== "production" ? e.DATAFORSEO_API_URL : undefined, timeoutMs: 120_000 },
    );
  } catch (err) {
    await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint: VOLUME_ENDPOINT, costUsd: 0, units: eligible.length, ok: false } });
    throw err;
  }
  await prisma.apiUsage.create({ data: { projectId, jobId, provider: "DATAFORSEO", endpoint: VOLUME_ENDPOINT, costUsd: round6(result.costUsd), units: eligible.length, ok: true } });

  const records = volumeRecords(result.rows, new Map(eligible.map((k) => [k.normalized, k.id])));
  const fetchedAt = new Date();
  for (const r of records) {
    await prisma.keywordVolume.upsert({
      where: { keywordId_month: { keywordId: r.keywordId, month: r.month } },
      create: { ...r, fetchedAt },
      update: { volume: r.volume, fetchedAt, ...(r.cpcUsd !== null ? { cpcUsd: r.cpcUsd } : {}), ...(r.competition !== null ? { competition: r.competition } : {}) },
    });
  }
  return { keywords: eligible.length, skipped: keywords.length - eligible.length, records: records.length, costUsd: round6(result.costUsd) };
}

/** Kelime başına son ay hacmi ve 12 ay ortalaması (matris ve kelime detayı). */
export async function latestVolumes(keywordIds: string[]) {
  if (!keywordIds.length) return new Map<string, { month: Date; volume: number | null; avg12: number | null }>();
  const rows = await prisma.keywordVolume.findMany({ where: { keywordId: { in: keywordIds } }, orderBy: { month: "desc" }, select: { keywordId: true, month: true, volume: true } });
  const out = new Map<string, { month: Date; volume: number | null; avg12: number | null; n: number; sum: number }>();
  for (const r of rows) {
    const cur = out.get(r.keywordId) ?? { month: r.month, volume: r.volume, avg12: null, n: 0, sum: 0 };
    if (cur.n < 12 && r.volume !== null) {
      cur.n++;
      cur.sum += r.volume;
    }
    out.set(r.keywordId, cur);
  }
  return new Map([...out].map(([k, v]) => [k, { month: v.month, volume: v.volume, avg12: v.n ? Math.round(v.sum / v.n) : null }]));
}
