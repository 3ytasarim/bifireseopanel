import { describe, expect, it } from "vitest";
import {
  domainMatches,
  estimateRunCost,
  isMarketplace,
  mapsCoordinate,
  mapsTaskCost,
  normalizeDomain,
  normalizeKeyword,
  organicTaskCost,
  parseBulkKeywords,
  parseSerp,
  rankBand,
  rankDelta,
} from "@/lib/serp/core";
import { getSerpTask, liveSerp, postSerpTasks, tasksReady } from "@/lib/providers/dataforseo-serp";
import type { SerpResult } from "@/lib/providers/dataforseo-serp";

const creds = { login: "user@example.com", password: "api-pass" };

describe("kelime normalleştirme", () => {
  it("Türkçe küçük harf ve tek boşluk", () => {
    expect(normalizeKeyword("  İSTANBUL   ŞÖMİNE ")).toBe("istanbul şömine");
    expect(normalizeKeyword("IŞIKLI Şömine")).toBe("ışıklı şömine");
    expect(normalizeKeyword("“bioetanol şömine”")).toBe("bioetanol şömine");
  });

  it("toplu yapıştırma: tekrar, geçersiz ve ayıraçlar", () => {
    const r = parseBulkKeywords("şömine\nŞÖMİNE\n\nx\nbarbekü; elektrikli şömine\t<script>\n");
    expect(r.valid.map((v) => v.normalized)).toEqual(["şömine", "barbekü", "elektrikli şömine"]);
    expect(r.duplicatesInInput).toBe(1);
    expect(r.invalid).toHaveLength(2);
    expect(r.tooMany).toBe(false);
  });

  it("500 satır sınırı", () => {
    const r = parseBulkKeywords(Array.from({ length: 501 }, (_, i) => `kelime ${i}`).join("\n"));
    expect(r.tooMany).toBe(true);
    expect(r.valid).toHaveLength(500);
  });
});

describe("alan adları", () => {
  it("www, şema ve yol atılır", () => {
    expect(normalizeDomain("https://www.Bifiresomine.com/somine")).toBe("bifiresomine.com");
    expect(normalizeDomain("www2.ornek.com.tr")).toBe("ornek.com.tr");
    expect(normalizeDomain("geçersiz")).toBeNull();
    expect(normalizeDomain("")).toBeNull();
  });

  it("alt alan adı eşleşir, benzer ad eşleşmez", () => {
    expect(domainMatches("blog.bifiresomine.com", "bifiresomine.com")).toBe(true);
    expect(domainMatches("www.bifiresomine.com", "bifiresomine.com")).toBe(true);
    expect(domainMatches("notbifiresomine.com", "bifiresomine.com")).toBe(false);
  });

  it("pazar yeri işareti", () => {
    expect(isMarketplace("trendyol.com")).toBe(true);
    expect(isMarketplace("tr.wikipedia.org")).toBe(true);
    expect(isMarketplace("somineci.com")).toBe(false);
  });
});

const organic: SerpResult = {
  keyword: "şömine",
  check_url: "https://www.google.com.tr/search?q=%C5%9F%C3%B6mine",
  items_count: 7,
  items: [
    { type: "paid", rank_group: 1, rank_absolute: 1, domain: "www.rakip1.com", url: "https://www.rakip1.com/r", title: "Reklam" },
    { type: "featured_snippet", rank_group: 1, rank_absolute: 2, domain: "www.bifiresomine.com", url: "https://www.bifiresomine.com/x", title: "Snippet" },
    { type: "organic", rank_group: 1, rank_absolute: 3, domain: "www.trendyol.com", url: "https://www.trendyol.com/somine", title: "Trendyol" },
    { type: "organic", rank_group: 2, rank_absolute: 4, domain: "www.rakip1.com", url: "https://www.rakip1.com/a", title: "Rakip 1 A" },
    { type: "local_pack", rank_group: 1, rank_absolute: 5, domain: null, url: null, title: "Yerel" },
    { type: "organic", rank_group: 3, rank_absolute: 6, domain: "www.bifiresomine.com", url: "https://www.bifiresomine.com/somine-modelleri", title: "Bifire" },
    { type: "organic", rank_group: 4, rank_absolute: 7, domain: "rakip1.com", url: "https://rakip1.com/b", title: "Rakip 1 B" },
  ],
};

describe("SERP ayrıştırma", () => {
  it("organik: yalnız organik sonuçlar sayılır, rakibin ilk sırası alınır", () => {
    const p = parseSerp("organic", organic, {
      siteDomain: "bifiresomine.com",
      competitors: [
        { competitorId: "c1", domain: "rakip1.com" },
        { competitorId: "c2", domain: "yok.com" },
        { competitorId: "self", domain: "bifiresomine.com" },
      ],
    });
    expect(p.self).toMatchObject({ position: 3, absPosition: 6, url: "https://www.bifiresomine.com/somine-modelleri" });
    expect(p.competitors).toEqual([{ competitorId: "c1", position: 2, absPosition: 4, url: "https://www.rakip1.com/a", title: "Rakip 1 A" }]);
    expect(p.features).toEqual(["paid", "featured_snippet", "local_pack"]);
    expect(p.items.map((i) => i.d)).toEqual(["trendyol.com", "rakip1.com", "bifiresomine.com", "rakip1.com"]);
    expect(p.topDomains).toEqual(["trendyol.com", "rakip1.com", "bifiresomine.com"]);
  });

  it("organik: Bifire yoksa satır yine döner, sıra boş", () => {
    const p = parseSerp("organic", { items: organic.items!.filter((i) => !i.domain?.includes("bifire")) }, { siteDomain: "bifiresomine.com", competitors: [] });
    expect(p.self).toEqual({ competitorId: null, position: null, absPosition: null, url: null, title: null });
  });

  it("maps: alan adı yoksa işletme adıyla eşleşir", () => {
    const maps: SerpResult = {
      items: [
        { type: "maps_search", rank_group: 1, rank_absolute: 1, domain: null, url: null, title: "Ateş Şömine Dekorasyon" },
        { type: "maps_search", rank_group: 2, rank_absolute: 2, domain: "rakip2.com", url: "https://rakip2.com", title: "Rakip 2" },
      ],
    };
    const p = parseSerp("maps", maps, {
      siteDomain: "bifiresomine.com",
      siteName: "Bifire",
      competitors: [
        { competitorId: "a", domain: "atessomine.com", mapsName: "ateş şömine" },
        { competitorId: "b", domain: "rakip2.com" },
      ],
    });
    expect(p.self.position).toBeNull();
    expect(p.competitors.map((c) => [c.competitorId, c.position])).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
});

describe("maliyet", () => {
  it("organik derinlik ve Maps birimleri", () => {
    expect(organicTaskCost(10)).toBeCloseTo(0.0006, 6);
    expect(organicTaskCost(100)).toBeCloseTo(0.00105, 6);
    expect(organicTaskCost(200)).toBeCloseTo(0.0015, 6);
    expect(mapsTaskCost(100)).toBeCloseTo(0.0006, 6);
    expect(organicTaskCost(100, true)).toBeCloseTo(0.0035, 6);
  });

  it("çalıştırma tahmini: 50 kelime × 2 cihaz + Maps ≈ 0,135 USD", () => {
    expect(estimateRunCost({ keywords: 50, organicDevices: 2, maps: true })).toBeCloseTo(0.135, 6);
    expect(estimateRunCost({ keywords: 0, organicDevices: 2, maps: true })).toBe(0);
  });

  it("Maps koordinatı", () => {
    expect(mapsCoordinate(41.0082, 28.9784, 11)).toBe("41.0082,28.9784,11z");
  });
});

describe("sıra bantları ve değişim", () => {
  it("bantlar", () => {
    expect([1, 3, 4, 10, 11, 20, 21, null].map(rankBand)).toEqual(["top3", "top3", "top10", "top10", "top20", "top20", "top100", "none"]);
  });
  it("değişim", () => {
    expect(rankDelta(12, 8)).toEqual({ kind: "up", by: 4 });
    expect(rankDelta(3, 5)).toEqual({ kind: "down", by: 2 });
    expect(rankDelta(null, 5).kind).toBe("new");
    expect(rankDelta(5, null).kind).toBe("lost");
  });
});

// ───────────── İstemci ─────────────

type Seen = { url: string; method: string; body: unknown }[];
function fake(handler: (url: string, body: unknown) => { status?: number; body: unknown }, seen: Seen = []) {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    seen.push({ url: String(url), method: init?.method ?? "GET", body });
    const r = handler(String(url), body);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

describe("DataForSEO SERP istemcisi", () => {
  it("task_post: görev başına sonuç ve gerçek maliyet; organikte location_code, Maps'te koordinat", async () => {
    const seen: Seen = [];
    const fetchImpl = fake(
      (_u, body) => ({
        body: {
          status_code: 20000,
          tasks: (body as { tag: string }[]).map((t, i) =>
            i === 1 ? { id: "x", status_code: 40501, status_message: "Invalid Field", cost: 0, data: { tag: t.tag } } : { id: `id-${t.tag}`, status_code: 20100, cost: 0.00105, data: { tag: t.tag } },
          ),
        },
      }),
      seen,
    );
    const r = await postSerpTasks(
      creds,
      "organic",
      [
        { tag: "a", keyword: "şömine", device: "mobile", depth: 100, languageCode: "tr", locationCode: 2792 },
        { tag: "b", keyword: "barbekü", device: "desktop", depth: 100, languageCode: "tr", locationCode: 2792 },
      ],
      { baseUrl: "http://fake", fetchImpl },
    );
    expect(seen[0].url).toBe("http://fake/v3/serp/google/organic/task_post");
    expect(seen[0].body).toEqual([
      { keyword: "şömine", language_code: "tr", device: "mobile", depth: 100, tag: "a", location_code: 2792 },
      { keyword: "barbekü", language_code: "tr", device: "desktop", depth: 100, tag: "b", location_code: 2792 },
    ]);
    expect(r[0]).toEqual({ tag: "a", providerTaskId: "id-a", costUsd: 0.00105, ok: true, error: null });
    expect(r[1]).toMatchObject({ tag: "b", ok: false });

    const seenMaps: Seen = [];
    await postSerpTasks(creds, "maps", [{ tag: "m", keyword: "şömine", device: "desktop", depth: 100, languageCode: "tr", locationCoordinate: "41.0082,28.9784,11z" }], {
      baseUrl: "http://fake",
      fetchImpl: fake(() => ({ body: { status_code: 20000, tasks: [{ id: "m1", status_code: 20100, cost: 0.0006, data: { tag: "m" } }] } }), seenMaps),
    });
    expect(seenMaps[0].body).toEqual([{ keyword: "şömine", language_code: "tr", device: "desktop", depth: 100, tag: "m", location_coordinate: "41.0082,28.9784,11z" }]);
  });

  it("100'den fazla görev parçalanır", async () => {
    const seen: Seen = [];
    const tasks = Array.from({ length: 150 }, (_, i) => ({ tag: `t${i}`, keyword: `k${i}`, device: "desktop" as const, depth: 100, languageCode: "tr", locationCode: 2792 }));
    const r = await postSerpTasks(creds, "organic", tasks, {
      fetchImpl: fake((_u, body) => ({ body: { status_code: 20000, tasks: (body as { tag: string }[]).map((t) => ({ id: t.tag, status_code: 20100, cost: 0.001, data: { tag: t.tag } })) } }), seen),
    });
    expect(seen.map((s) => (s.body as unknown[]).length)).toEqual([100, 50]);
    expect(r.filter((x) => x.ok)).toHaveLength(150);
  });

  it("tasks_ready ve task_get: hazır, beklemede, hata", async () => {
    const ready = await tasksReady(creds, "maps", {
      fetchImpl: fake(() => ({ body: { status_code: 20000, tasks: [{ status_code: 20000, result: [{ id: "r1", tag: "t1" }, { id: "r2" }] }] } })),
    });
    expect(ready).toEqual([
      { id: "r1", tag: "t1" },
      { id: "r2", tag: null },
    ]);

    const seen: Seen = [];
    const got = await getSerpTask(creds, "organic", "r1", { baseUrl: "http://fake", fetchImpl: fake(() => ({ body: { status_code: 20000, tasks: [{ status_code: 20000, cost: 0, result: [organic] }] } }), seen) });
    expect(seen[0].url).toBe("http://fake/v3/serp/google/organic/task_get/advanced/r1");
    expect(got.state).toBe("ready");

    const pending = await getSerpTask(creds, "organic", "r1", { fetchImpl: fake(() => ({ body: { status_code: 20000, tasks: [{ status_code: 40602, result: null }] } })) });
    expect(pending.state).toBe("pending");

    const failed = await getSerpTask(creds, "organic", "r1", { fetchImpl: fake(() => ({ body: { status_code: 20000, tasks: [{ status_code: 40210, status_message: "balance" }] } })) });
    expect(failed).toMatchObject({ state: "failed", code: 40210 });
  });

  it("live: sonuç ve maliyet; üst düzey hata fırlatılır", async () => {
    const r = await liveSerp(creds, "organic", { tag: "l", keyword: "şömine", device: "mobile", depth: 100, languageCode: "tr", locationCode: 2792 }, {
      fetchImpl: fake(() => ({ body: { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.0035, result: [organic] }] } })),
    });
    expect(r).toMatchObject({ state: "ready", costUsd: 0.0035 });
    await expect(liveSerp(creds, "organic", { tag: "l", keyword: "x", device: "mobile", depth: 10, languageCode: "tr", locationCode: 2792 }, { fetchImpl: fake(() => ({ body: { status_code: 40100 } })) })).rejects.toMatchObject({
      code: 40100,
    });
  });
});
