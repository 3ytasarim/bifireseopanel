import { z } from "@/lib/zod";
import { signRequest, USER_AGENT } from "./site";

/**
 * Bifire CRM istemcisi (saf modül, next/* yok — worker'da çalışır).
 *
 * GET /api/v1/seo/summary?from=YYYY-MM-DD&to=YYYY-MM-DD (CRM: src/app/api/v1/seo/summary/route.ts)
 * İmza sitedeki dışa aktarımla aynı şemadır: "v1=" + hex(HMAC-SHA256(sır, `${ts}.${nonce}.GET ${yol+sorgu}`)).
 * Yanıtta yalnız sayılar vardır (gün × kaynak × form türü × sayfa yolu → talep adedi).
 */
export const CRM_SUMMARY_PATH = "/api/v1/seo/summary";
const TIMEOUT_MS = 60_000;

export class CrmError extends Error {
  constructor(
    message: string,
    readonly code: "auth" | "disabled" | "network" | "http" | "invalid",
  ) {
    super(message);
    this.name = "CrmError";
  }
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const crmSummarySchema = z.object({
  version: z.literal(1),
  from: day,
  to: day,
  generatedAt: z.string(),
  totals: z.object({ leads: z.number().int().min(0) }),
  rows: z
    .array(
      z.object({
        day,
        source: z.string().min(1).max(40),
        formType: z.string().max(40),
        path: z.string().max(300),
        count: z.number().int().min(0),
      }),
    )
    .max(50_000),
});
export type CrmSummary = z.infer<typeof crmSummarySchema>;

export async function fetchCrmSummary(baseUrl: string, secret: string, range: { from: string; to: string }, opts: { fetchImpl?: typeof fetch } = {}): Promise<CrmSummary> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const pathAndQuery = `${CRM_SUMMARY_PATH}?from=${range.from}&to=${range.to}`;
  let res: Response;
  try {
    res = await fetchImpl(new URL(pathAndQuery, baseUrl).toString(), {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...signRequest(secret, pathAndQuery) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
      cache: "no-store",
    });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new CrmError(timeout ? "CRM'e ulaşılamadı: zaman aşımı." : "CRM'e ulaşılamadı (ağ hatası ya da yönlendirme).", "network");
  }
  if (res.status === 404) throw new CrmError("CRM'deki özet ucu kapalı veya bu sürüm henüz canlıda değil (404). CRM'de SEO_SUMMARY_ENABLED=true ve SEO_SUMMARY_SECRET tanımlı olmalı.", "disabled");
  if (res.status === 503) throw new CrmError("CRM'de SEO_SUMMARY_SECRET tanımlı değil ya da 32 karakterden kısa (503).", "disabled");
  if (res.status === 401) throw new CrmError("İmza reddedildi (401): paneldeki sır CRM'deki SEO_SUMMARY_SECRET ile aynı değil ya da sunucu saati kaymış.", "auth");
  if (res.status === 429) throw new CrmError("CRM çok fazla hatalı istek nedeniyle geçici olarak engelledi (429). 10 dakika sonra tekrar deneyin.", "http");
  if (!res.ok) throw new CrmError(`CRM beklenmeyen yanıt verdi (HTTP ${res.status}).`, "http");
  const body = await res.json().catch(() => null);
  const parsed = crmSummarySchema.safeParse(body);
  if (!parsed.success) throw new CrmError("CRM yanıtı beklenen biçimde değil (sürüm uyumsuz olabilir).", "invalid");
  return parsed.data;
}
