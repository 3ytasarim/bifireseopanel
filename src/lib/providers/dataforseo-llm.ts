import { z } from "@/lib/zod";
import { DataForSeoError, explainCode } from "./dataforseo";
import { call, type ClientOpts, type Creds } from "./dataforseo-serp";

/**
 * DataForSEO AI Optimization › LLM Responses (canlı). Saf modül: kimlik bilgisi ve fetch parametre olarak gelir.
 * Uç: POST /v3/ai_optimization/{platform}/llm_responses/live — tek istekte tek görev, en fazla ~120 sn.
 * Ücret: görev başına sabit ücret + sağlayıcının LLM ücreti (`money_spent`). Görevin `cost` alanı ikisinin toplamıdır.
 *
 * Platform farkları (DataForSEO belgeleri, Aralık 2026):
 *  - ChatGPT ve Claude: web_search, web_search_country_iso_code, web_search_city.
 *  - Gemini: web_search var; ülke/şehir alanı belgelenmemiş, gönderilmez.
 *  - Perplexity: web_search alanı yok (Sonar modelleri zaten arar); yalnız ülke kodu.
 */

export type LlmPlatform = "CHATGPT" | "CLAUDE" | "GEMINI" | "PERPLEXITY";

export const LLM_PATH: Record<LlmPlatform, string> = {
  CHATGPT: "chat_gpt",
  CLAUDE: "claude",
  GEMINI: "gemini",
  PERPLEXITY: "perplexity",
};

export const llmEndpoint = (p: LlmPlatform) => `ai_optimization/${LLM_PATH[p]}/llm_responses/live`;

export type LlmRequest = {
  tag: string;
  prompt: string;
  model: string;
  countryIso: string;
  city?: string;
};

/** İstek gövdesi (saf; test edilir). */
export function llmBody(platform: LlmPlatform, r: LlmRequest): Record<string, unknown> {
  const base = { user_prompt: r.prompt.slice(0, 500), model_name: r.model, tag: r.tag };
  switch (platform) {
    case "CHATGPT":
    case "CLAUDE":
      return { ...base, web_search: true, web_search_country_iso_code: r.countryIso, ...(r.city ? { web_search_city: r.city } : {}) };
    case "GEMINI":
      return { ...base, web_search: true };
    case "PERPLEXITY":
      return { ...base, web_search_country_iso_code: r.countryIso };
  }
}

const link = z
  .object({ title: z.string().nullable().optional(), url: z.string().nullable().optional(), direct_url: z.string().nullable().optional() })
  .passthrough();

const section = z
  .object({ type: z.string().nullable().optional(), text: z.string().nullable().optional(), annotations: z.array(link).nullable().optional() })
  .passthrough();

const item = z.object({ type: z.string().nullable().optional(), sections: z.array(section).nullable().optional() }).passthrough();

const llmResult = z
  .object({
    model_name: z.string().nullable().optional(),
    input_tokens: z.number().nullable().optional(),
    output_tokens: z.number().nullable().optional(),
    web_search: z.boolean().nullable().optional(),
    money_spent: z.number().nullable().optional(),
    datetime: z.string().nullable().optional(),
    items: z.array(item).nullable().optional(),
    fan_out_queries: z.array(z.unknown()).nullable().optional(),
    search_results: z.array(link).nullable().optional(),
  })
  .passthrough();
export type LlmRawResult = z.infer<typeof llmResult>;

export type LinkRef = { title: string | null; url: string };

export type LlmAnswer = {
  modelVersion: string | null;
  text: string;
  citations: LinkRef[];
  searchResults: LinkRef[];
  fanOut: string[];
  webSearch: boolean | null;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Görevin toplam ücreti (sabit + LLM). Yoksa money_spent. */
  costUsd: number;
  providerTaskId: string | null;
  raw: LlmRawResult;
};

function links(xs: z.infer<typeof link>[] | null | undefined): LinkRef[] {
  const seen = new Set<string>();
  const out: LinkRef[] = [];
  for (const x of xs ?? []) {
    const url = x.url || x.direct_url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ title: x.title ?? null, url });
  }
  return out;
}

/** Sonuç nesnesini yanıta çevirir (saf). Yanıt metni = "message" öğelerinin metin bölümleri. Akıl yürütme özeti alınmaz. */
export function parseLlmResult(raw: unknown, meta: { taskCost: number | null; providerTaskId: string | null }): LlmAnswer {
  const p = llmResult.safeParse(raw);
  if (!p.success) throw new DataForSeoError("DataForSEO yapay zekâ yanıtı beklenen biçimde değil.", null);
  const r = p.data;
  const messages = (r.items ?? []).filter((i) => i.type !== "reasoning");
  const sections = messages.flatMap((i) => i.sections ?? []).filter((s) => s.type !== "summary_text");
  const text = sections
    .map((s) => s.text ?? "")
    .filter(Boolean)
    .join("\n\n")
    .trim();
  return {
    modelVersion: r.model_name ?? null,
    text,
    citations: links(sections.flatMap((s) => s.annotations ?? [])),
    searchResults: links(r.search_results),
    fanOut: (r.fan_out_queries ?? []).filter((q): q is string => typeof q === "string"),
    webSearch: r.web_search ?? null,
    inputTokens: r.input_tokens ?? null,
    outputTokens: r.output_tokens ?? null,
    costUsd: meta.taskCost ?? r.money_spent ?? 0,
    providerTaskId: meta.providerTaskId,
    raw: r,
  };
}

/** Tek soruyu tek platformda sorar. Başarısız görevde DataForSeoError fırlatır (ücret alınmışsa `costUsd` ile). */
export async function llmResponseLive(creds: Creds, platform: LlmPlatform, req: LlmRequest, opts: ClientOpts = {}): Promise<LlmAnswer> {
  const env = await call(creds, "POST", `/v3/${llmEndpoint(platform)}`, [llmBody(platform, req)], { timeoutMs: 150_000, ...opts });
  const task = env.tasks?.[0];
  if (!task) throw new DataForSeoError("DataForSEO görev döndürmedi.", null);
  if (task.status_code !== 20000) throw new LlmTaskError(explainCode(task.status_code, task.status_message ?? `Kod ${task.status_code}`), task.status_code, task.cost ?? 0);
  const result = task.result?.[0];
  if (!result) throw new LlmTaskError("DataForSEO yanıtı boş döndü.", null, task.cost ?? 0);
  return parseLlmResult(result, { taskCost: task.cost ?? null, providerTaskId: task.id ?? null });
}

/** Görev düzeyinde hata. Ücret alınmışsa `costUsd` doludur (kayda geçer). */
export class LlmTaskError extends DataForSeoError {
  constructor(
    message: string,
    code: number | null,
    public readonly costUsd: number,
  ) {
    super(message, code);
    this.name = "LlmTaskError";
  }
}
