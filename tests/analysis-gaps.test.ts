import { describe, expect, it } from "vitest";
import type { PageType } from "@prisma/client";
import { activeExtras, locationKey, locationLabel, organicCoordinate } from "@/lib/serp/locations";
import { estimateRunCost } from "@/lib/serp/core";
import { fingerprint, hamming, similarPairs } from "@/lib/site/fingerprint";
import { evaluateIssues, type MeasuredPage } from "@/lib/site/issues";
import { extractPage } from "@/lib/site/extract";
import { competitorRows, estimateAnalysis, intersectionBody, intersectionRows, mentionRows, serpCompetitorsBody } from "@/lib/providers/dataforseo-analysis";
import { aiTotals, importantRankChanges, sortPriorityTasks } from "@/lib/overview/core";
import { listingSchema, listingStale } from "@/lib/local/listings";

describe("ek konumlar", () => {
  it("Türkçe addan anahtar üretir, çakışmada sayı ekler", () => {
    expect(locationKey("Sarıyer")).toBe("sariyer");
    expect(locationKey("Çekmeköy Merkez")).toBe("cekmekoy-merkez");
    expect(locationKey("Tuzla", ["tuzla"])).toBe("tuzla-2");
    expect(locationKey("!!!")).toBe("konum");
  });
  it("organik koordinatı enlem,boylam,yarıçap biçiminde", () => {
    expect(organicCoordinate(40.8162, 29.3006)).toBe("40.8162,29.3006,5000");
  });
  it("yalnız aktif ve en az bir türü açık konumlar ölçülür", () => {
    const base = { lat: 1, lng: 1, zoom: 13 };
    const list = [
      { ...base, key: "a", label: "A", organic: true, maps: false, active: true },
      { ...base, key: "b", label: "B", organic: true, maps: true, active: false },
      { ...base, key: "c", label: "C", organic: false, maps: false, active: true },
    ];
    expect(activeExtras({ list }).map((l) => l.key)).toEqual(["a"]);
    expect(locationLabel("", { list }, "Ana")).toBe("Ana");
    expect(locationLabel("a", { list })).toBe("A");
  });
  it("maliyet konum sayısıyla çarpılır; ek konumun kendi tür seçimi geçerli", () => {
    const one = estimateRunCost({ keywords: 50, organicDevices: 2, maps: true });
    expect(estimateRunCost({ keywords: 50, organicDevices: 2, maps: true, extras: [{ organic: true, maps: true }] })).toBeCloseTo(one * 2, 6);
    const organicOnly = estimateRunCost({ keywords: 50, organicDevices: 2, maps: false });
    expect(estimateRunCost({ keywords: 50, organicDevices: 2, maps: true, extras: [{ organic: true, maps: false }] })).toBeCloseTo(one + organicOnly, 6);
    // Harita ucu kapalıysa ek konumun harita seçimi maliyete eklenmez.
    expect(estimateRunCost({ keywords: 10, organicDevices: 2, maps: false, extras: [{ organic: false, maps: true }] })).toBeCloseTo(estimateRunCost({ keywords: 10, organicDevices: 2, maps: false }), 6);
  });
});

const words = (n: number, seed: string) => Array.from({ length: n }, (_, i) => `${seed}${i % 37} kelime${i % 11} şömine${i % 7}`).join(" ");

describe("kopya / benzer içerik", () => {
  it("aynı metin aynı özet; büyük/küçük harf ve noktalama etkilemez", () => {
    const a = fingerprint("Odunlu şömine, Tuzla'da montaj!");
    const b = fingerprint("odunlu ŞÖMİNE tuzla da montaj");
    expect(a.textHash).toBe(b.textHash);
    expect(a.simhash).toBe(b.simhash);
    expect(fingerprint("").textHash).toBeNull();
  });
  it("yalnız yer adı değişen şablon metin çok benzer, farklı metin uzak", () => {
    const body = words(80, "x");
    const tuzla = fingerprint(`Tuzla şömine montajı ${body}`).simhash!;
    const pendik = fingerprint(`Pendik şömine montajı ${body}`).simhash!;
    const other = fingerprint(words(80, "farkli")).simhash!;
    expect(hamming(tuzla, pendik)).toBeLessThanOrEqual(3);
    expect(hamming(tuzla, other)).toBeGreaterThan(10);
    const pairs = similarPairs([
      { key: "/tuzla", simhash: tuzla },
      { key: "/pendik", simhash: pendik },
      { key: "/baska", simhash: other },
    ]);
    expect(pairs.get("/tuzla")?.map((p) => p.key)).toEqual(["/pendik"]);
    expect(pairs.has("/baska")).toBe(false);
  });
  it("çıkarıcı ana metnin özetini verir", () => {
    const x = extractPage(`<html><head><title>T</title></head><body><nav>menü</nav><main><p>${words(60, "m")}</p></main></body></html>`, "https://s.com/a");
    expect(x.textHash).toMatch(/^[0-9a-f]{16}$/);
    expect(x.simhash).toMatch(/^[0-9a-f]{16}$/);
  });

  const S = "https://s.com";
  const page = (url: string, text: string, over: Partial<MeasuredPage> = {}): MeasuredPage => {
    const f = fingerprint(text);
    return {
      url: S + url,
      statusCode: 200,
      error: null,
      redirects: [],
      finalUrl: null,
      responseMs: 100,
      title: `Başlık ${url}`,
      metaDescription: `Açıklama ${url}`,
      canonical: S + url,
      robots: null,
      h1Count: 1,
      imagesMissingAlt: 0,
      links: [S],
      isHtml: true,
      wordCount: text.split(" ").length,
      ...f,
      ...over,
    };
  };
  const run = (pages: MeasuredPage[]) => {
    const home = page("", "ana sayfa", { links: pages.map((p) => p.url) });
    const m = new Map([home, ...pages].map((p) => [p.url, p]));
    const l = new Map<string, PageType>([[S, "HOME"], ...pages.map((p) => [p.url, "GUIDE"] as [string, PageType])]);
    return evaluateIssues(m, l).filter((i) => i.type.startsWith("content_")).map((i) => `${i.type} ${i.url.replace(S, "")}`).sort();
  };

  it("birebir kopya ve benzer sayfa ayrı kurallarla bulunur", () => {
    const body = words(200, "y");
    expect(run([page("/a", body), page("/b", body), page("/c", `Kartal ${body}`), page("/d", words(200, "z"))])).toEqual([
      "content_duplicate /a",
      "content_duplicate /b",
      // /a ve /b birbirinin kopyası (benzer listesine birbirleri girmez), üçü de /c ile benzer.
      "content_similar /a",
      "content_similar /b",
      "content_similar /c",
    ]);
  });
  it("noindex, başka canonical ve kısa metin dışarıda kalır", () => {
    const body = words(200, "y");
    expect(run([page("/a", body), page("/b", body, { robots: "noindex" })])).toEqual([]);
    expect(run([page("/a", body), page("/b", body, { canonical: `${S}/a` })])).toEqual([]);
    expect(run([page("/a", "kısa metin"), page("/b", "kısa metin")])).toEqual([]);
  });
});

describe("Labs ve Content Analysis ayrıştırma", () => {
  it("istek gövdeleri sınırlı", () => {
    const b = serpCompetitorsBody(Array.from({ length: 300 }, (_, i) => `k${i}`), { locationCode: 2792, languageCode: "tr" });
    expect(b.keywords).toHaveLength(200);
    expect(intersectionBody("bifiresomine.com", "rakip.com", { locationCode: 2792, languageCode: "tr" })).toMatchObject({ target1: "bifiresomine.com", target2: "rakip.com", intersections: true, limit: 100 });
    expect(estimateAnalysis("SERP_COMPETITORS")).toBeGreaterThan(0);
  });
  it("organik rakipler: alan adı normalleşir, kesişen kelimeye göre sıralanır, bozuk satır atlanır", () => {
    const rows = competitorRows([{ domain: "www.A.com", keywords_count: 3, avg_position: 8 }, { domain: "b.com", keywords_count: 9, avg_position: 12.5, etv: 40 }, { nope: 1 }]);
    expect(rows.map((r) => [r.domain, r.keywords])).toEqual([
      ["b.com", 9],
      ["a.com", 3],
    ]);
  });
  it("ortak kelimeler iki alan adının sırasını taşır", () => {
    const rows = intersectionRows([{ keyword_data: { keyword: "odunlu şömine", keyword_info: { search_volume: 1900 } }, first_domain_serp_element: { rank_group: 7, url: "https://www.bifiresomine.com/a" }, second_domain_serp_element: { rank_group: 2, url: "https://r.com/x" } }]);
    expect(rows[0]).toMatchObject({ keyword: "odunlu şömine", volume: 1900, selfRank: 7, compRank: 2 });
  });
  it("anılmalar: kendi alan adı ve tekrarlar çıkar, baskın duygu seçilir", () => {
    const rows = mentionRows(
      [
        { url: "https://www.bifiresomine.com/x", main_domain: "bifiresomine.com" },
        { url: "https://blog.com/a", main_domain: "blog.com", content_info: { main_title: "Bifire incelemesi", connotation_types: { positive: 0.7, negative: 0.1, neutral: 0.2 }, date_published: "2026-11-30 08:00:00 +00:00" } },
        { url: "https://blog.com/a", main_domain: "blog.com" },
        { url: "https://forum.com/t", domain: "forum.com", content_info: { title: "Soru" } },
      ],
      "bifiresomine.com",
    );
    expect(rows.map((r) => [r.domain, r.sentiment])).toEqual([
      ["blog.com", "positive"],
      ["forum.com", null],
    ]);
  });
});

describe("Genel Bakış kuralları", () => {
  const cell = (prev: number | null, position: number | null, hasPrev = true) => ({ prev, position, hasPrev });
  it("önemli değişimler: sınır geçişi önce, küçük oynamalar dışarıda, kelime başına bir satır", () => {
    const out = importantRankChanges([
      { id: "1", text: "küçük", cells: { "ORGANIC:MOBILE": cell(14, 12) } },
      { id: "2", text: "büyük düşüş", cells: { "ORGANIC:MOBILE": cell(20, 32) } },
      { id: "3", text: "ilk 3", cells: { "ORGANIC:MOBILE": cell(5, 2), "ORGANIC:DESKTOP": cell(30, 9) } },
      { id: "4", text: "ilk 10 çıktı", cells: { "ORGANIC:DESKTOP": cell(9, null) } },
      { id: "5", text: "önceki yok", cells: { "ORGANIC:MOBILE": cell(null, 3, false) } },
    ]);
    expect(out.map((c) => [c.text, c.reason])).toEqual([
      ["ilk 3", "İlk 3'e girdi"],
      ["ilk 10 çıktı", "İlk 10'dan çıktı"],
      ["büyük düşüş", "12 sıra düştü"],
    ]);
    expect(out[1].up).toBe(false);
  });
  it("görevler: öncelik, son tarih, en eski", () => {
    const d = (s: string) => new Date(s);
    const t = sortPriorityTasks([
      { id: "a", priority: "MEDIUM" as const, dueDate: null, createdAt: d("2026-12-01") },
      { id: "b", priority: "HIGH" as const, dueDate: null, createdAt: d("2026-12-02") },
      { id: "c", priority: "MEDIUM" as const, dueDate: d("2026-12-20"), createdAt: d("2026-12-03") },
      { id: "e", priority: "HIGH" as const, dueDate: d("2026-12-10"), createdAt: d("2026-12-05") },
    ]);
    expect(t.map((x) => x.id)).toEqual(["e", "b", "c", "a"]);
  });
  it("AI toplamı ve oranlar", () => {
    expect(aiTotals([{ answered: 10, mentioned: 4, cited: 1 }, { answered: 10, mentioned: 2, cited: 1 }])).toMatchObject({ answered: 20, mentionRate: 0.3, citeRate: 0.1 });
    expect(aiTotals([]).mentionRate).toBeNull();
  });
});

describe("Google dışı kayıtlar", () => {
  it("form değerleri dönüştürülür ve doğrulanır", () => {
    const ok = listingSchema.safeParse({ platform: "APPLE_MAPS", name: "Bifire Şömine", url: "", status: "LIVE", napMatch: "no", checkedOn: "2026-12-11", note: "" });
    expect(ok.success && ok.data).toMatchObject({ url: null, napMatch: false, note: null });
    expect(ok.success && ok.data.checkedOn?.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(listingSchema.safeParse({ platform: "X", name: "a", url: "ftp://x", status: "LIVE", napMatch: "", checkedOn: "", note: "" }).success).toBe(false);
  });
  it("90 günden eski ya da boş kontrol yeniden bakılmalı", () => {
    const now = new Date("2026-12-11");
    expect(listingStale(null, now)).toBe(true);
    expect(listingStale(new Date("2026-11-01"), now)).toBe(false);
    expect(listingStale(new Date("2026-08-01"), now)).toBe(true);
  });
});
