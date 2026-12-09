/**
 * OpenAI istemcisi (saf modül: anahtar parametre olarak gelir, asla loglanmaz).
 * - Bağlantı testi: GET /v1/models (ücretsiz).
 * - Üretim: POST /v1/chat/completions, Structured Outputs (json_schema, strict). `temperature` gönderilmez
 *   (akıl yürüten modeller yalnız varsayılanı kabul eder).
 */
export const OPENAI_BASE = "https://api.openai.com";

export class OpenAiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
  ) {
    super(message);
    this.name = "OpenAiError";
  }
}

type Opts = { baseUrl?: string; fetchImpl?: typeof fetch; timeoutMs?: number };

export function explainOpenAi(status: number | null, code: string | null, fallback: string) {
  if (status === 401) return "OpenAI anahtarı reddedildi. Anahtarı kontrol edin (platform.openai.com › API keys).";
  if (code === "insufficient_quota") return "OpenAI hesabında kredi yok ya da kullanım sınırı doldu (Billing sayfasından kredi yükleyin).";
  if (status === 429) return "OpenAI hız sınırına takıldı. Biraz sonra tekrar deneyin.";
  if (status === 404 || code === "model_not_found") return "Seçilen model bu hesapta yok. OpenAI kartındaki model adını değiştirin.";
  if (status === 403) return "Bu anahtarın bu işlem için yetkisi yok (proje/anahtar izinlerini kontrol edin).";
  if (status !== null && status >= 500) return "OpenAI geçici olarak yanıt vermiyor. Biraz sonra tekrar deneyin.";
  return fallback;
}

async function call(path: string, apiKey: string, init: RequestInit, opts: Opts) {
  const f = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await f(`${opts.baseUrl ?? OPENAI_BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new OpenAiError(`OpenAI'ya ulaşılamadı (${e instanceof Error ? e.name : "ağ hatası"}).`, null);
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const err = (json?.error ?? {}) as { code?: string; message?: string };
    throw new OpenAiError(explainOpenAi(res.status, err.code ?? null, `OpenAI hatası (HTTP ${res.status}).`), res.status);
  }
  if (!json) throw new OpenAiError(`OpenAI beklenmeyen yanıt döndü (HTTP ${res.status}).`, res.status);
  return json;
}

/** Anahtar geçerli mi ve model erişilebilir mi. */
export async function checkOpenAi(apiKey: string, model: string, opts: Opts = {}) {
  const json = await call("/v1/models", apiKey, { method: "GET" }, { ...opts, timeoutMs: opts.timeoutMs ?? 20_000 });
  const ids = Array.isArray(json.data) ? (json.data as { id?: string }[]).map((m) => m.id ?? "") : [];
  return { modelCount: ids.length, modelAvailable: ids.includes(model) };
}

export type JsonCompletion = { data: unknown; inputTokens: number; outputTokens: number; model: string };

/** Şemaya uyan JSON yanıtı ister. Ret (refusal) veya kesik yanıt hata sayılır. */
export async function completeJson(
  apiKey: string,
  input: { model: string; system: string; user: string; schema: object; maxOutputTokens: number },
  opts: Opts = {},
): Promise<JsonCompletion> {
  const json = await call(
    "/v1/chat/completions",
    apiKey,
    {
      method: "POST",
      body: JSON.stringify({
        model: input.model,
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
        response_format: { type: "json_schema", json_schema: input.schema },
        max_completion_tokens: input.maxOutputTokens,
      }),
    },
    opts,
  );
  const choice = (Array.isArray(json.choices) ? json.choices[0] : null) as { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string } | null;
  const usage = (json.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  const tokens = { inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0 };
  if (choice?.message?.refusal) throw Object.assign(new OpenAiError("Model isteği yanıtlamayı reddetti.", 200), tokens);
  if (choice?.finish_reason === "length") throw Object.assign(new OpenAiError("Yanıt uzunluk sınırında kesildi; daha az soru isteyin.", 200), tokens);
  const content = choice?.message?.content;
  if (!content) throw Object.assign(new OpenAiError("OpenAI boş yanıt döndü.", 200), tokens);
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    throw Object.assign(new OpenAiError("OpenAI yanıtı JSON değil.", 200), tokens);
  }
  return { data, ...tokens, model: typeof json.model === "string" ? json.model : input.model };
}
