import { describe, expect, it, vi } from "vitest";
import { cellFor, estimateRun, lostPrompts, parsePromptLines, platformStats, recoveredPrompts, shareTable, type AnswerLite } from "@/lib/ai/core";
import { analyzeMentions, domainTerms, firstIndex, mentionRows } from "@/lib/ai/mentions";
import { gscQuestion, suggestedPrompts, SUGGESTED_PROMPTS } from "@/lib/ai/suggestions";
import { llmBody, llmResponseLive, LlmTaskError, parseLlmResult } from "@/lib/providers/dataforseo-llm";
import { resolveSetting } from "@/lib/settings-schema";

const sample = {
  model_name: "gpt-4.1-mini-2025-04-14",
  input_tokens: 8174,
  output_tokens: 476,
  web_search: true,
  money_spent: 0.0123,
  datetime: "2026-12-06 10:00:00 +00:00",
  items: [
    { type: "reasoning", sections: [{ type: "summary_text", text: "düşünce" }] },
    {
      type: "message",
      sections: [
        {
          type: "text",
          text: "İstanbul'da öne çıkan firmalar: Bifire'nin showroom'u ve Ornek Şömine.",
          annotations: [
            { title: "Bifire", url: "https://www.bifiresomine.com/somine-modelleri", start_index: 0, end_index: 5, text: "x" },
            { title: "Tekrar", url: "https://www.bifiresomine.com/somine-modelleri" },
          ],
        },
      ],
    },
  ],
  fan_out_queries: ["istanbul şömine firmaları", 3],
  search_results: [{ title: "Rakip", url: "https://blog.ornek.com/yazi", date: null, snippet: "…" }],
};

describe("LLM Responses istemcisi", () => {
  it("platforma göre gövde kurar", () => {
    const r = { tag: "t", prompt: "x".repeat(600), model: "m", countryIso: "TR", city: "Istanbul" };
    expect(llmBody("CHATGPT", r)).toMatchObject({ web_search: true, web_search_country_iso_code: "TR", web_search_city: "Istanbul", tag: "t" });
    expect((llmBody("CHATGPT", r).user_prompt as string).length).toBe(500);
    expect(llmBody("CLAUDE", { ...r, city: undefined })).not.toHaveProperty("web_search_city");
    expect(llmBody("GEMINI", r)).toEqual({ user_prompt: "x".repeat(500), model_name: "m", tag: "t", web_search: true });
    expect(llmBody("PERPLEXITY", r)).toEqual({ user_prompt: "x".repeat(500), model_name: "m", tag: "t", web_search_country_iso_code: "TR" });
  });

  it("yanıtı ayrıştırır: akıl yürütme alınmaz, kaynaklar tekilleşir, maliyet görev ücretinden", () => {
    const a = parseLlmResult(sample, { taskCost: 0.0129, providerTaskId: "abc" });
    expect(a.text).toBe("İstanbul'da öne çıkan firmalar: Bifire'nin showroom'u ve Ornek Şömine.");
    expect(a.citations).toEqual([{ title: "Bifire", url: "https://www.bifiresomine.com/somine-modelleri" }]);
    expect(a.searchResults).toHaveLength(1);
    expect(a.fanOut).toEqual(["istanbul şömine firmaları"]);
    expect(a.costUsd).toBe(0.0129);
    expect(a.modelVersion).toBe("gpt-4.1-mini-2025-04-14");
    expect(parseLlmResult(sample, { taskCost: null, providerTaskId: null }).costUsd).toBe(0.0123);
  });

  it("canlı çağrı: görev hatasında ücretli hata fırlatır", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t1", status_code: 20000, cost: 0.013, result: [sample] }] }), { status: 200 }));
    const r = await llmResponseLive({ login: "a", password: "b" }, "CLAUDE", { tag: "x", prompt: "soru", model: "m", countryIso: "TR" }, { fetchImpl: ok as unknown as typeof fetch, baseUrl: "http://mock" });
    expect(r.providerTaskId).toBe("t1");
    expect((ok.mock.calls[0] as unknown as [string])[0]).toBe("http://mock/v3/ai_optimization/claude/llm_responses/live");
    const bad = vi.fn(async () => new Response(JSON.stringify({ status_code: 20000, tasks: [{ id: "t2", status_code: 40501, status_message: "Invalid model", cost: 0.0006, result: null }] }), { status: 200 }));
    await expect(llmResponseLive({ login: "a", password: "b" }, "GEMINI", { tag: "x", prompt: "soru", model: "m", countryIso: "TR" }, { fetchImpl: bad as unknown as typeof fetch })).rejects.toBeInstanceOf(LlmTaskError);
  });
});

describe("anılma analizi", () => {
  const subjects = [
    { competitorId: null, domain: "bifiresomine.com", terms: ["Bifire", "Bi Fire"] },
    { competitorId: "c1", domain: "ornek.com", terms: ["Ornek Şömine"] },
    { competitorId: "c2", domain: "baska.com", terms: ["Başka"] },
  ];

  it("kelime başında eşleşir, Türkçe eklere izin verir, kelime ortasını saymaz", () => {
    expect(firstIndex("bifire'nin", "Bifire")).toBe(0);
    expect(firstIndex("abifire", "Bifire")).toBe(-1);
    expect(firstIndex("x bifire", "Bifire")).toBe(2);
    expect(domainTerms("bifiresomine.com")).toEqual(["bifiresomine.com", "bifiresomine"]);
    expect(domainTerms("abc.com")).toEqual(["abc.com"]);
  });

  it("anılma, sıra ve kaynak (alt alan adı dahil)", () => {
    const a = parseLlmResult(sample, { taskCost: 0, providerTaskId: null });
    const r = analyzeMentions(a, subjects);
    expect(r[0]).toMatchObject({ mentioned: true, cited: true, position: 1, citedUrls: ["https://www.bifiresomine.com/somine-modelleri"] });
    expect(r[1]).toMatchObject({ mentioned: true, cited: true, position: 2, citedUrls: ["https://blog.ornek.com/yazi"] });
    expect(r[2]).toMatchObject({ mentioned: false, cited: false, position: null });
    expect(mentionRows(r).map((m) => m.domain)).toEqual(["bifiresomine.com", "ornek.com"]);
  });

  it("büyük harf ve I/İ farkı", () => {
    const r = analyzeMentions({ text: "BIFIRE ve BAŞKA firmaları", citations: [], searchResults: [] }, subjects);
    expect(r[0].mentioned).toBe(true);
    expect(r[2].mentioned).toBe(true);
    expect(r[2].position).toBe(2);
  });

  it("Bifire anılmasa da satırı yazılır", () => {
    const r = mentionRows(analyzeMentions({ text: "Hiçbiri yok", citations: [], searchResults: [] }, subjects));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ competitorId: null, mentioned: false });
  });
});

describe("soru listesi ve maliyet", () => {
  it("toplu satırları ayrıştırır", () => {
    const r = parsePromptLines("Şömine nasıl temizlenir?\n\n  şömine   nasıl temizlenir?  \nkısa\n" + "x".repeat(501));
    expect(r.valid).toHaveLength(1);
    expect(r.duplicates).toBe(1);
    expect(r.invalid).toHaveLength(2);
  });

  it("tahmin ölçülmüş ortalamayı, yoksa varsayılanı kullanır", () => {
    expect(estimateRun(30, ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY"], {})).toBe(2.4);
    expect(estimateRun(10, ["CHATGPT", "GEMINI"], { CHATGPT: 0.005 })).toBe(0.25);
  });

  it("önerilen set 30 soru, marka yerleşir, soru biçimli GSC sorgusu çevrilir", () => {
    expect(SUGGESTED_PROMPTS).toHaveLength(30);
    expect(suggestedPrompts("Bifire").filter((p) => p.text.includes("Bifire"))).toHaveLength(4);
    expect(suggestedPrompts("Bifire").some((p) => p.text.includes("{marka}"))).toBe(false);
    expect(gscQuestion("şömine nasıl temizlenir")).toBe("Şömine nasıl temizlenir?");
    expect(gscQuestion("bifire şömine")).toBeNull();
    expect(gscQuestion("en iyi elektrikli şömine")).toBe("En iyi elektrikli şömine?");
  });

  it("ayar varsayılanları dört platform ve 15 USD tavan", () => {
    const s = resolveSetting("ai", null);
    expect(s.platforms).toHaveLength(4);
    expect(s.monthlyCapUsd).toBe(15);
    expect(resolveSetting("ai", { countryIso: "tr" }).countryIso).toBe("TR");
  });
});

const ans = (promptId: string, platform: AnswerLite["platform"], self: { mentioned?: boolean; cited?: boolean } | null, status: AnswerLite["status"] = "DONE", others: AnswerLite["mentions"] = []): AnswerLite => ({
  promptId,
  platform,
  status,
  mentions: [...(self ? [{ competitorId: null, domain: "bifiresomine.com", mentioned: !!self.mentioned, cited: !!self.cited, position: self.mentioned ? 1 : null }] : []), ...others],
});

describe("özetler ve uyarı kuralı", () => {
  it("hücre önceliği: kaynak > anıldı > yok", () => {
    expect(cellFor(ans("p", "CHATGPT", { mentioned: true, cited: true }))).toBe("cited");
    expect(cellFor(ans("p", "CHATGPT", { mentioned: true }))).toBe("mentioned");
    expect(cellFor(ans("p", "CHATGPT", {}))).toBe("none");
    expect(cellFor(ans("p", "CHATGPT", null, "FAILED"))).toBe("failed");
    expect(cellFor(ans("p", "CHATGPT", null, "PENDING"))).toBeNull();
  });

  it("platform istatistiği ve rakip payı", () => {
    const xs = [
      ans("a", "CHATGPT", { mentioned: true }, "DONE", [{ competitorId: "c1", domain: "ornek.com", mentioned: true, cited: false, position: 2 }]),
      ans("b", "CHATGPT", {}, "DONE", [{ competitorId: "c1", domain: "ornek.com", mentioned: true, cited: true, position: 1 }]),
      ans("a", "GEMINI", null, "FAILED"),
    ];
    expect(platformStats(xs, ["CHATGPT", "GEMINI"])).toEqual([
      { platform: "CHATGPT", answered: 2, mentioned: 1, cited: 0 },
      { platform: "GEMINI", answered: 0, mentioned: 0, cited: 0 },
    ]);
    const share = shareTable(xs);
    expect(share[0]).toMatchObject({ domain: "ornek.com", total: 2, cited: 1 });
    expect(share[1]).toMatchObject({ domain: "bifiresomine.com", total: 1 });
  });

  it("kayıp: önceden 2+ platformda anılan soru şimdi hiçbirinde anılmıyor", () => {
    const prev = [ans("a", "CHATGPT", { mentioned: true }), ans("a", "CLAUDE", { cited: true }), ans("b", "CHATGPT", { mentioned: true }), ans("b", "CLAUDE", {})];
    const cur = [ans("a", "CHATGPT", {}), ans("a", "CLAUDE", {}), ans("b", "CHATGPT", {}), ans("b", "CLAUDE", {})];
    expect(lostPrompts(prev, cur)).toEqual(["a"]);
    // Tek platform yanıtladıysa uyarı açılmaz.
    expect(lostPrompts(prev, [ans("a", "CHATGPT", {}), ans("a", "CLAUDE", null, "FAILED")])).toEqual([]);
    expect(recoveredPrompts([ans("a", "GEMINI", { mentioned: true })], ["a", "b"])).toEqual(["a"]);
  });
});
