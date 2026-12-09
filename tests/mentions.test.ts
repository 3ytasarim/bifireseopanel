import { describe, expect, it } from "vitest";
import { coverageFrom, estimateMentions, mentionItems, mentionsBody, mentionsCoverage, searchMentions } from "@/lib/providers/dataforseo-mentions";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const creds = { login: "l", password: "p" };

describe("LLM Mentions kapsamı", () => {
  const rows = [
    { location_code: 2840, location_name: "United States", available_languages: [{ language_code: "en", responses_count: 9000, available_platforms: ["google", "chat_gpt"] }] },
    { location_code: 2792, location_name: "Turkey", available_languages: [{ language_code: "tr", language_name: "Turkish", responses_count: 1234, available_platforms: ["google"] }] },
    { bozuk: true },
  ];
  it("Türkiye/Türkçe google varsa destekli", () => {
    expect(coverageFrom(rows, 2792, "tr")).toEqual({ supported: true, locationName: "Turkey", responsesCount: 1234, platforms: ["google"], languages: ["tr"] });
  });
  it("dil yoksa ya da konum yoksa desteksiz", () => {
    expect(coverageFrom(rows, 2792, "en")).toMatchObject({ supported: false, locationName: "Turkey", languages: ["tr"] });
    expect(coverageFrom(rows, 2276, "de")).toMatchObject({ supported: false, locationName: null });
    expect(coverageFrom([{ location_code: 2792, available_languages: [{ language_code: "tr", available_platforms: ["chat_gpt"] }] }], 2792, "tr").supported).toBe(false);
  });
  it("ücretsiz GET ucunu çağırır", async () => {
    let method = "";
    let url = "";
    const f = (async (u: string, init: RequestInit) => {
      url = u;
      method = String(init.method);
      return json({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0, result: rows }] });
    }) as unknown as typeof fetch;
    const c = await mentionsCoverage(creds, 2792, "tr", { fetchImpl: f, baseUrl: "http://x" });
    expect(method).toBe("GET");
    expect(url).toBe("http://x/v3/ai_optimization/llm_mentions/locations_and_languages");
    expect(c.supported).toBe(true);
  });
});

describe("LLM Mentions arama", () => {
  const input = { locationCode: 2792, languageCode: "tr", limit: 20, tag: "q1" };
  it("istek gövdeleri", () => {
    expect(mentionsBody({ kind: "KEYWORD", keyword: "şömine fiyatları" }, input)).toEqual({
      target: [{ keyword: "şömine fiyatları", search_scope: ["question"], match_type: "word_match" }],
      platform: "google",
      location_code: 2792,
      language_code: "tr",
      order_by: ["ai_search_volume,desc"],
      limit: 20,
      tag: "q1",
    });
    expect(mentionsBody({ kind: "BRAND", keyword: "Bifire" }, input).target).toEqual([{ keyword: "Bifire", search_scope: ["answer"], match_type: "word_match" }]);
    expect(mentionsBody({ kind: "DOMAIN", domain: "https://www.bifiresomine.com" }, input).target).toEqual([{ domain: "bifiresomine.com", search_scope: ["sources"], include_subdomains: true }]);
  });

  it("öğeleri ayıklar (rank/position farkına dayanıklı, bozuk öğe atlanır)", () => {
    const items = mentionItems([
      { question: " şömine nasıl seçilir ", answer: "Bifire gibi üreticiler…", ai_search_volume: 320, last_response_at: "2026-11-30 10:11:12 +00:00", sources: [{ rank: 1, domain: "bifiresomine.com", url: "https://www.bifiresomine.com/a", title: "A" }, { position: 2, url: null }] },
      { question: "", answer: "" },
      { question: 5 },
    ]);
    expect(items).toEqual([
      { question: "şömine nasıl seçilir", answer: "Bifire gibi üreticiler…", aiSearchVolume: 320, lastResponseAt: new Date("2026-11-30T10:11:12Z"), sources: [{ domain: "bifiresomine.com", url: "https://www.bifiresomine.com/a", title: "A" }] },
    ]);
  });

  it("canlı arama: sonuç, sonuç yok (40102) ve görev hatası ücreti", async () => {
    let sent: unknown;
    const ok = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return json({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.102, result: [{ total_count: 57, items_count: 2, items: [{ question: "q", answer: "a" }, { question: "q2", answer: "a2" }] }] }] });
    }) as unknown as typeof fetch;
    const r = await searchMentions(creds, { kind: "KEYWORD", keyword: "şömine" }, input, { fetchImpl: ok });
    expect(Array.isArray(sent) && (sent as unknown[]).length).toBe(1);
    expect(r).toMatchObject({ total: 57, costUsd: 0.102 });
    expect(r.items).toHaveLength(2);
    const empty = (async () => json({ status_code: 20000, tasks: [{ status_code: 40102, status_message: "No Search Results.", cost: 0.1 }] })) as unknown as typeof fetch;
    expect(await searchMentions(creds, { kind: "BRAND", keyword: "Bifire" }, input, { fetchImpl: empty })).toEqual({ items: [], total: 0, costUsd: 0.1 });
    const bad = (async () => json({ status_code: 20000, tasks: [{ status_code: 40501, status_message: "Invalid Field", cost: 0 }] })) as unknown as typeof fetch;
    await expect(searchMentions(creds, { kind: "BRAND", keyword: "Bifire" }, input, { fetchImpl: bad })).rejects.toMatchObject({ name: "MentionsTaskError", costUsd: 0 });
  });

  it("tahmin üst sınırı", () => {
    expect(estimateMentions(12, 20)).toBe(1.44);
    expect(estimateMentions(1, 0)).toBe(0.1);
  });
});
