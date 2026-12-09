import { describe, expect, it } from "vitest";
import { buildGenerationMessages, estimateCostUsd, generationSchema, parseCandidates, type GenerationContext } from "@/lib/ai/generate";
import { normalizePrompt } from "@/lib/ai/core";
import { checkOpenAi, completeJson, OpenAiError } from "@/lib/providers/openai";

const ctx: GenerationContext = {
  brand: "Bifire",
  brandTerms: ["Bifire", "Bi Fire"],
  siteUrl: "https://www.bifiresomine.com",
  city: "Istanbul",
  country: "Türkiye",
  categories: ["Elektrikli Şömineler"],
  keywords: ["elektrikli şömine"],
  gscQueries: ["şömine fiyatları"],
  competitors: ["Rakip A"],
  existing: ["Türkiye'de en iyi şömine markaları hangileri?"],
};

describe("buildGenerationMessages", () => {
  it("bağlamı ve istenen sayıyı istem metnine koyar", () => {
    const { system, user } = buildGenerationMessages(ctx, { count: 12, intents: ["CATEGORY", "INFO"], focus: "kış kampanyası" });
    expect(system).toContain("marka adı ve alan adı geçmesin");
    expect(user).toContain("12 yeni soru");
    expect(user).toContain("Elektrikli Şömineler");
    expect(user).toContain("Rakip A");
    expect(user).toContain("Ek odak: kış kampanyası");
    expect(user).not.toContain("BRAND:");
  });
});

describe("generationSchema", () => {
  it("strict ve yalnız seçilen niyetler", () => {
    const s = generationSchema(["LOCAL"]);
    expect(s.strict).toBe(true);
    expect(s.schema.properties.prompts.items.properties.intent.enum).toEqual(["LOCAL"]);
  });
});

describe("parseCandidates", () => {
  const existing = new Set([normalizePrompt(ctx.existing[0])]);
  const base = { intents: ["CATEGORY", "INFO", "LOCAL"] as const, existing, brandTerms: ctx.brandTerms, max: 10 };

  it("geçersiz, tekrar ve kısa satırları atar; listede olanı işaretler", () => {
    const r = parseCandidates(
      {
        prompts: [
          { text: "  Elektrikli   şömine kaç TL?  ", intent: "INFO", reason: "fiyat sorusu" },
          { text: "elektrikli şömine kaç tl?", intent: "INFO", reason: "" },
          { text: "kısa?", intent: "INFO", reason: "" },
          { text: "Türkiye'de en iyi şömine markaları hangileri?", intent: "CATEGORY", reason: "x" },
          { text: "Geçersiz niyetli soru burada?", intent: "OTHER", reason: "x" },
          "bozuk",
        ],
      },
      { ...base, intents: [...base.intents] },
    );
    expect(r.candidates.map((c) => c.text)).toEqual(["Elektrikli şömine kaç TL?", "Türkiye'de en iyi şömine markaları hangileri?"]);
    expect(r.candidates[0].reason).toBe("fiyat sorusu");
    expect(r.candidates[1].duplicate).toBe(true);
    expect(r.rejected).toBe(4);
  });

  it("marka geçen soru BRAND seçilmediyse atılır, seçildiyse BRAND olur", () => {
    const raw = { prompts: [{ text: "Bifire şömine güvenilir mi?", intent: "CATEGORY", reason: "" }] };
    expect(parseCandidates(raw, { ...base, intents: [...base.intents] }).candidates).toHaveLength(0);
    const r = parseCandidates(raw, { ...base, intents: ["CATEGORY", "BRAND"] });
    expect(r.candidates[0].intent).toBe("BRAND");
  });

  it("üst sınırı uygular ve bozuk yanıtta boş döner", () => {
    const many = { prompts: Array.from({ length: 30 }, (_, i) => ({ text: `İstanbul'da şömine sorusu numara ${i}?`, intent: "LOCAL", reason: "" })) };
    expect(parseCandidates(many, { ...base, intents: [...base.intents], max: 5 }).candidates).toHaveLength(5);
    expect(parseCandidates(null, { ...base, intents: [...base.intents] }).candidates).toHaveLength(0);
  });
});

describe("estimateCostUsd", () => {
  it("1M token fiyatından hesaplar", () => {
    expect(estimateCostUsd(2000, 3000, { inputUsdPer1M: 0.25, outputUsdPer1M: 2 })).toBe(0.0065);
  });
});

const fakeFetch = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

describe("OpenAI istemcisi", () => {
  it("modeli listede bulur", async () => {
    const r = await checkOpenAi("sk-test", "gpt-5-mini", { fetchImpl: fakeFetch(200, { data: [{ id: "gpt-5-mini" }, { id: "gpt-4.1" }] }) });
    expect(r).toEqual({ modelCount: 2, modelAvailable: true });
  });

  it("401 ve kota hatasını Türkçe açıklar", async () => {
    await expect(checkOpenAi("sk-x", "m", { fetchImpl: fakeFetch(401, { error: { code: "invalid_api_key" } }) })).rejects.toThrow(/anahtarı reddedildi/);
    await expect(completeJson("sk-x", { model: "m", system: "s", user: "u", schema: {}, maxOutputTokens: 10 }, { fetchImpl: fakeFetch(429, { error: { code: "insufficient_quota" } }) })).rejects.toThrow(/kredi yok/);
  });

  it("JSON yanıtı ve token sayılarını döndürür", async () => {
    const body = { model: "gpt-5-mini-2025", choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ prompts: [] }) } }], usage: { prompt_tokens: 120, completion_tokens: 40 } };
    const r = await completeJson("sk", { model: "gpt-5-mini", system: "s", user: "u", schema: {}, maxOutputTokens: 100 }, { fetchImpl: fakeFetch(200, body) });
    expect(r).toEqual({ data: { prompts: [] }, inputTokens: 120, outputTokens: 40, model: "gpt-5-mini-2025" });
  });

  it("kesik yanıtı token bilgisiyle hata sayar", async () => {
    const body = { choices: [{ finish_reason: "length", message: { content: "{" } }], usage: { prompt_tokens: 5, completion_tokens: 100 } };
    const err = await completeJson("sk", { model: "m", system: "s", user: "u", schema: {}, maxOutputTokens: 100 }, { fetchImpl: fakeFetch(200, body) }).catch((e) => e);
    expect(err).toBeInstanceOf(OpenAiError);
    expect(err.outputTokens).toBe(100);
  });

  it("isteğe temperature koymaz, anahtarı yalnız başlıkta gönderir", async () => {
    let sent: RequestInit | undefined;
    const f = (async (_u: string, init: RequestInit) => {
      sent = init;
      return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    await completeJson("sk-secret", { model: "m", system: "s", user: "u", schema: { name: "x" }, maxOutputTokens: 10 }, { fetchImpl: f });
    const body = JSON.parse(String(sent?.body));
    expect(body.temperature).toBeUndefined();
    expect(body.response_format.type).toBe("json_schema");
    expect(String(sent?.body)).not.toContain("sk-secret");
  });
});
