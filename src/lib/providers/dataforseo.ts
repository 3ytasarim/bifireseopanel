import { z } from "@/lib/zod";

/**
 * DataForSEO istemcisi (bu fazda yalnız hesap bilgisi / bakiye). Saf modül: kimlik bilgisi parametre olarak gelir.
 * Uç: GET /v3/appendix/user_data — ücretsizdir, bakiye `money.balance` alanındadır.
 * Yanıt kodları: 20000 başarı; 40100 kimlik hatası; 40200/40210 bakiye; 40202 hız sınırı.
 */
export const DATAFORSEO_BASE = "https://api.dataforseo.com";

export class DataForSeoError extends Error {
  constructor(
    message: string,
    public readonly code: number | null,
    /** Ücretli istek gönderildi ama yanıt alınamadı (zaman aşımı/ağ): ücret alınmış olabilir, kendiliğinden tekrar denenmez. */
    public readonly uncertain = false,
  ) {
    super(message);
    this.name = "DataForSeoError";
  }
}

const userDataSchema = z.object({
  status_code: z.number(),
  status_message: z.string().optional(),
  cost: z.number().optional(),
  tasks: z
    .array(
      z.object({
        status_code: z.number(),
        status_message: z.string().optional(),
        result: z
          .array(
            z.object({
              login: z.string().optional(),
              money: z.object({ balance: z.number() }).passthrough(),
            }).passthrough(),
          )
          .nullable()
          .optional(),
      }),
    )
    .optional(),
});

/** `apiKeys`: hesap bilgisinde (rates.limits, price) görülen API ailesi anahtarları; aile erişiminin ücretsiz göstergesi. */
export type DataForSeoAccount = { login: string | null; balanceUsd: number; costUsd: number; apiKeys: string[] };

const objKeys = (v: unknown): string[] => (v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v) : []);

/** rates.limits.{minute,day}, money.limits.day ve price altındaki aile anahtarları (yanıt biçimi değişse de hata vermez). */
export function accountApiKeys(r: Record<string, unknown>): string[] {
  const rates = (r.rates ?? {}) as { limits?: { minute?: unknown; day?: unknown } };
  const money = (r.money ?? {}) as { limits?: { day?: unknown } };
  const keys = [...objKeys(rates.limits?.minute), ...objKeys(rates.limits?.day), ...objKeys(money.limits?.day), ...objKeys(r.price)];
  return [...new Set(keys.filter((k) => !k.startsWith("total_")))].sort();
}

export function explainCode(code: number | null, fallback: string) {
  if (code === 40100 || code === 401) return "Kimlik bilgileri reddedildi. API kullanıcı adı ve API parolasını kontrol edin (hesap parolası değil).";
  if (code === 40202) return "DataForSEO hız sınırına takıldı. Birkaç dakika sonra tekrar deneyin.";
  if (code !== null && code >= 40200 && code < 40300) return "DataForSEO bakiyesi yetersiz ya da hesap ödeme bekliyor.";
  return fallback;
}

export async function fetchAccount(
  creds: { login: string; password: string },
  opts: { baseUrl?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<DataForSeoAccount> {
  const f = opts.fetchImpl ?? fetch;
  const auth = Buffer.from(`${creds.login}:${creds.password}`).toString("base64");
  let res: Response;
  try {
    res = await f(`${opts.baseUrl ?? DATAFORSEO_BASE}/v3/appendix/user_data`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new DataForSeoError(`DataForSEO'ya ulaşılamadı (${e instanceof Error ? e.name : "ağ hatası"}).`, null);
  }
  if (res.status === 401) throw new DataForSeoError(explainCode(401, ""), 40100);
  const json: unknown = await res.json().catch(() => null);
  const parsed = userDataSchema.safeParse(json);
  if (!parsed.success) throw new DataForSeoError(`DataForSEO beklenmeyen yanıt döndü (HTTP ${res.status}).`, null);
  const body = parsed.data;
  if (body.status_code !== 20000) throw new DataForSeoError(explainCode(body.status_code, body.status_message ?? "DataForSEO hatası"), body.status_code);
  const task = body.tasks?.[0];
  if (!task || task.status_code !== 20000) throw new DataForSeoError(explainCode(task?.status_code ?? null, task?.status_message ?? "DataForSEO görevi başarısız"), task?.status_code ?? null);
  const r = task.result?.[0];
  if (!r) throw new DataForSeoError("DataForSEO hesap bilgisi boş döndü.", null);
  return { login: r.login ?? null, balanceUsd: r.money.balance, costUsd: body.cost ?? 0, apiKeys: accountApiKeys(r as Record<string, unknown>) };
}
