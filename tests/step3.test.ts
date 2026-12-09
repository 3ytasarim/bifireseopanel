import { describe, expect, it, vi } from "vitest";
import { bingDate, bingQueryStats, BingError, bingLinkCounts, matchBingSite } from "@/lib/providers/bing";
import { detectMapping, parseCitationCsv, parseDay, parseNumber } from "@/lib/ai/citations-csv";
import { brandToken, estimateLabs, findOpportunities } from "@/lib/labs/core";
import { rankedKeywords } from "@/lib/providers/dataforseo-labs";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Bing sağlayıcısı", () => {
  it("/Date(…)/ biçimi saat dilimindeki güne çevrilir", () => {
    expect(bingDate("/Date(1316156400000-0700)/")?.toISOString()).toBe("2011-09-16T00:00:00.000Z");
    expect(bingDate("/Date(1764460800000)/")?.toISOString()).toBe("2025-11-30T00:00:00.000Z");
    expect(bingDate("2026-01-01")).toBeNull();
    expect(bingDate(null)).toBeNull();
  });

  it("istek biçimi, d sarmalı, konum 0 = yok", async () => {
    const f = vi.fn(async () => json({ d: [{ __type: "QueryStats", Query: "şömine", Date: "/Date(1764460800000)/", Clicks: 3, Impressions: 40, AvgClickPosition: 0, AvgImpressionPosition: 4.2 }, { Query: "", Date: "/Date(1764460800000)/" }] }));
    const rows = await bingQueryStats("KEY", "https://www.bifiresomine.com/", { fetchImpl: f as unknown as typeof fetch, baseUrl: "http://mock" });
    expect(rows).toEqual([{ key: "şömine", date: new Date("2025-11-30T00:00:00Z"), clicks: 3, impressions: 40, avgClickPosition: null, avgImpressionPosition: 4.2 }]);
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toBe("/GetQueryStats");
    expect(url.searchParams.get("siteUrl")).toBe("https://www.bifiresomine.com/");
  });

  it("hata kodu Türkçe açıklanır, anahtar mesaja girmez", async () => {
    const f = vi.fn(async () => json({ ErrorCode: 3, Message: "InvalidApiKey" }, 400));
    const p = bingQueryStats("GIZLI-ANAHTAR", "https://x.com/", { fetchImpl: f as unknown as typeof fetch });
    await expect(p).rejects.toBeInstanceOf(BingError);
    const err = (await bingQueryStats("GIZLI-ANAHTAR", "https://x.com/", { fetchImpl: f as unknown as typeof fetch }).catch((e: Error) => e)) as BingError;
    expect(err.code).toBe(3);
    expect(err.message).toMatch(/API anahtarı geçersiz/);
    expect(err.message).not.toMatch(/GIZLI/);
  });

  it("bağlantı sayıları sayfalı okunur, sınırda durur", async () => {
    const f = vi.fn(async (u: string) => {
      const page = Number(new URL(u).searchParams.get("page"));
      return json({ d: { Links: [{ Url: `https://x.com/${page}`, Count: page + 1 }], TotalPages: 5 } });
    });
    const r = await bingLinkCounts("K", "https://x.com/", 3, { fetchImpl: f as unknown as typeof fetch });
    expect(f).toHaveBeenCalledTimes(3);
    expect(r.totalPages).toBe(5);
    expect(r.links.map((l) => l.count)).toEqual([1, 2, 3]);
  });

  it("doğrulanmış site eşleşmesi (www ve / önemsiz)", () => {
    const sites = [
      { url: "https://baska.com/", verified: true },
      { url: "https://bifiresomine.com/", verified: false },
      { url: "https://www.bifiresomine.com/", verified: true },
    ];
    expect(matchBingSite(sites, "https://www.bifiresomine.com")).toBe("https://www.bifiresomine.com/");
    expect(matchBingSite([{ url: "https://bifiresomine.com/", verified: true }], "https://www.bifiresomine.com")).toBe("https://bifiresomine.com/");
    expect(matchBingSite(sites.slice(0, 2), "https://www.bifiresomine.com")).toBeNull();
  });
});

describe("Bing AI Performance CSV", () => {
  it("sayı ve tarih biçimleri", () => {
    expect(parseNumber("1,234")).toBe(1234);
    expect(parseNumber("1.234")).toBe(1234);
    expect(parseNumber("12")).toBe(12);
    expect(parseNumber("%4,5")).toBe(4.5);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("abc")).toBeNaN();
    expect(parseDay("11/30/2026")?.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(parseDay("30/11/2026")?.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(parseDay("30.11.2026")?.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(parseDay("2026-11-30T00:00:00")?.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(parseDay("2026-02-30")).toBeNull();
  });

  it("başlıklar esnek eşlenir; elle eşleme önceliklidir", () => {
    expect(detectMapping(["Date", "Citations"]).mapping).toEqual({ date: "Date", citations: "Citations" });
    expect(detectMapping(["Grounding Query", "Total citations", "Intent"]).mapping).toEqual({ query: "Grounding Query", citations: "Total citations" });
    expect(detectMapping(["Gün", "Adet"], { citations: "adet" }).mapping).toEqual({ date: "Gün", citations: "Adet" });
    expect(detectMapping(["A"], { citations: "Yok" }).missing).toEqual(["Yok"]);
  });

  it("günlük dosya: geçersiz satır ayrılır, dosya içi tekrar sayılır", () => {
    const r = parseCitationCsv("﻿Date,Citations\n11/29/2026,5\n11/30/2026,\"1,200\"\nbozuk,3\n11/30/2026,1200\n12/01/2026,x\n");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.view).toBe("DAILY");
    expect(r.rows.map((x) => [x.key, x.citations])).toEqual([
      ["2026-11-29||", 5],
      ["2026-11-30||", 1200],
    ]);
    expect(r.invalid.map((i) => i.line)).toEqual([4, 6]);
    expect(r.duplicatesInFile).toBe(1);
  });

  it("sorgu listesi dönem ister; anahtar dönem + katlanmış sorgu; diğer sütunlar extra", () => {
    const csv = "Grounding Query;Citations;Intent\nŞömine Fiyatları;12;Commercial\n";
    const noPeriod = parseCitationCsv(csv);
    expect(noPeriod.ok).toBe(false);
    const r = parseCitationCsv(csv, { period: { start: new Date("2026-06-01T00:00:00Z"), end: new Date("2026-11-30T00:00:00Z") } });
    expect(r.ok && r.view).toBe("QUERIES");
    if (!r.ok) return;
    expect(r.rows[0]).toMatchObject({ key: "2026-06-01~2026-11-30|somine fiyatlari", citations: 12, extra: { Intent: "Commercial" } });
  });

  it("alıntı sütunu yoksa sütunlar listelenir", () => {
    const r = parseCitationCsv("Page,Something\n/a,1\n");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.columns).toEqual(["Page", "Something"]);
  });
});

describe("Labs kelime fırsatları", () => {
  it("maliyet üst sınırı ve marka parçası", () => {
    expect(estimateLabs(5)).toBeCloseTo(0.492, 3);
    expect(brandToken("www.rakip-somine.com.tr")).toBe("rakipsomine");
    expect(brandToken("abc.com")).toBeNull();
  });

  it("Bifire'ın listesinde olanlar, ilk 20 dışı ve rakip markası elenir; çok rakipliler önce", () => {
    const kw = (keyword: string, rank: number, searchVolume: number | null = 100) => ({ keyword, rank, searchVolume, difficulty: 30, cpc: 1, url: null });
    const opps = findOpportunities(
      [kw("şömine", 5)],
      [
        { id: "c1", domain: "alevsomine.com", rows: [kw("Şömine", 3), kw("bioetanol şömine", 4, 500), kw("alev şömine modelleri", 1), kw("uzak", 35), kw("barbekü", 9, 900)] },
        { id: "c2", domain: "atesci.com.tr", rows: [kw("bioetanol şömine", 12, 500), kw("bioetanol  şömine", 2, 500)] },
      ],
    );
    expect(opps.map((o) => o.normalized)).toEqual(["bioetanol şömine", "barbekü"]);
    expect(opps[0]).toMatchObject({ competitorIds: ["c1", "c2"], bestRank: 2, ranks: { c1: { rank: 4 }, c2: { rank: 2 } } });
  });

  it("istek gövdesi ve satır ayrıştırma", async () => {
    const f = vi.fn(async () =>
      json({
        status_code: 20000,
        tasks: [
          {
            id: "t",
            status_code: 20000,
            cost: 0.0132,
            result: [{ total_count: 2, items: [{ keyword_data: { keyword: "şömine", keyword_info: { search_volume: 1000, cpc: 0.4 }, keyword_properties: { keyword_difficulty: 22 } }, ranked_serp_element: { serp_item: { rank_group: 7, url: "https://r.com/a" } } }, { keyword_data: { keyword: "x" }, ranked_serp_element: null }] }],
          },
        ],
      }),
    );
    const r = await rankedKeywords({ login: "a", password: "b" }, "r.com", { maxRank: 20, limit: 500, locationCode: 2792, languageCode: "tr" }, { fetchImpl: f as unknown as typeof fetch, baseUrl: "http://mock" });
    expect(r.costUsd).toBe(0.0132);
    expect(r.rows).toEqual([{ keyword: "şömine", searchVolume: 1000, difficulty: 22, cpc: 0.4, rank: 7, url: "https://r.com/a" }]);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://mock/v3/dataforseo_labs/google/ranked_keywords/live");
    expect(JSON.parse(String(init.body))[0]).toMatchObject({ target: "r.com", location_code: 2792, language_code: "tr", limit: 500, filters: [["ranked_serp_element.serp_item.rank_group", "<=", 20]] });
  });
});
