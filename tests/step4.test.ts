import { describe, expect, it } from "vitest";
import { assess, faz3Actions, generalSections, planCollection, planTotal, rankBuckets, type GeneralReport } from "@/lib/reports/general";
import { aiChanges, aiWeekSection, backlinkMonthsSection, backlinkWeekSection, monthTotals } from "@/lib/reports/faz3-sections";
import { sectionsHtml, sectionsText } from "@/lib/reports/doc-html";
import { weeklyExtraSections } from "@/lib/reports/weekly-sections";
import { monthlySections, type MonthlyReport } from "@/lib/reports/monthly";
import type { WeeklyReport } from "@/lib/reports/weekly";

const now = new Date("2026-12-06T10:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

describe("Genel analiz: tahmin ve tazelik", () => {
  const base = {
    now,
    configured: true,
    backlinks: { lastAt: daysAgo(3), estimatedUsd: 0.12, tracked: 4 },
    labs: { lastAt: daysAgo(40), estimatedUsd: 0.4, tracked: 4 },
    ai: { lastAt: null, estimatedUsd: 1.2, prompts: 30, remainingUsd: 10 },
  };

  it("eski ya da hiç olmayan ölçüm işaretli gelir, güncel olan gelmez", () => {
    const items = planCollection(base);
    expect(items.map((i) => [i.key, i.available, i.refresh])).toEqual([
      ["backlinks", true, false],
      ["labs", true, true],
      ["ai", true, true],
    ]);
    expect(items[0].reason).toMatch(/3 gün önce; güncel/);
    expect(items[1].reason).toMatch(/40 gün önce \(30 günden eski\)/);
    expect(planTotal(items)).toBeCloseTo(1.6, 6);
  });

  it("kimlik yok, rakip yok, soru yok, tavan yetmiyor → kullanılamaz ve ücret 0", () => {
    expect(planCollection({ ...base, configured: false }).every((i) => !i.available && !i.refresh && i.estimatedUsd === 0)).toBe(true);
    const x = planCollection({ ...base, labs: { ...base.labs, tracked: 0 }, ai: { ...base.ai, remainingUsd: 0.5 } });
    expect(x[1]).toMatchObject({ available: false, refresh: false, reason: "Aktif rakip yok." });
    expect(x[2].available).toBe(false);
    expect(x[2].reason).toMatch(/kalan AI tavanı/);
    expect(planTotal(x)).toBe(0);
  });

  it("sıra dağılımı: 100+ ayrı kova", () => {
    expect(rankBuckets([1, 3, 4, 10, 11, 25, 99, null, null])).toEqual([
      { label: "1–3", count: 2 },
      { label: "4–10", count: 2 },
      { label: "11–20", count: 1 },
      { label: "21–50", count: 1 },
      { label: "51–100", count: 1 },
      { label: "100+ (yok)", count: 2 },
    ]);
  });
});

function sample(over: Partial<GeneralReport> = {}): Omit<GeneralReport, "assessment" | "actions"> {
  return {
    kind: "general",
    version: 1,
    project: { name: "Bifire", siteUrl: "https://www.bifiresomine.com" },
    period: { start: "2026-12-06", end: "2026-12-06" },
    generatedAt: now.toISOString(),
    cost: { estimatedUsd: 1.6, actualUsd: 0.91, items: [{ key: "labs", label: "Kelime fırsatları (Labs)", mode: "fresh", estimatedUsd: 0.4, actualUsd: 0.06, at: now.toISOString(), status: "tamam" }] },
    health: {
      pages: { published: 220, drafts: 3, byType: [{ group: "Rehber", count: 131 }] },
      issues: { open: { CRITICAL: 0, HIGH: 2, MEDIUM: 5, LOW: 1 }, top: [{ label: "Eksik başlık", severity: "HIGH", count: 2 }], lastCrawl: now.toISOString() },
      alerts: 1,
      index: { inspected: 100, indexed: 70 },
      psi: { measured: 10, avgMobile: 64, slow: 2 },
      bingIssues: 3,
    },
    search: {
      gsc: { state: "ok", range: { start: "2026-11-05", end: "2026-12-02" }, cur: { clicks: 1200, impressions: 40000, ctr: 0.03, position: 12.4 }, prev: { clicks: 1000, impressions: 38000, ctr: 0.026, position: 13 } },
      bing: { state: "not_connected" },
    },
    rankings: {
      state: "ok",
      lastAt: now.toISOString(),
      measured: 80,
      buckets: rankBuckets([1, 5, 30, null]),
      competitors: [
        { name: "Bifire", top3: 4, top10: 12, ahead: 0 },
        { name: "Alev Şömine", top3: 9, top10: 20, ahead: 31 },
      ],
      groups: [{ group: "Bioetanol", keywords: 10, self: 2, bestCompetitor: { name: "Alev Şömine", top10: 6 } }],
    },
    opportunities: { state: "ok", at: now.toISOString(), total: 45, rows: [{ keyword: "bioetanol şömine", volume: 900, difficulty: 22, competitors: 2, bestRank: 3 }] },
    backlinks: {
      state: "ok",
      at: now.toISOString(),
      rows: [
        { name: "Bifire", self: true, rank: 120, referringDomains: 80, backlinks: 900, dofollowShare: 0.7, net12: -4 },
        { name: "Alev Şömine", self: false, rank: 200, referringDomains: 300, backlinks: 5000, dofollowShare: 0.6, net12: 12 },
        { name: "Ateşçi", self: false, rank: 150, referringDomains: 150, backlinks: 2000, dofollowShare: 0.5, net12: 3 },
      ],
      gaps: [{ domain: "rehber.com.tr", rank: 300, competitors: 2 }],
      gapTotal: 14,
      gapAt: now.toISOString(),
    },
    ai: {
      state: "ok",
      at: now.toISOString(),
      prompts: 30,
      platforms: [
        { platform: "ChatGPT", answered: 30, mentioned: 4, cited: 1 },
        { platform: "Gemini", answered: 30, mentioned: 0, cited: 0 },
      ],
      share: [
        { name: "Alev Şömine", self: false, total: 12, cited: 5 },
        { name: "Bifire", self: true, total: 4, cited: 1 },
      ],
    },
    aiCitations: { citations: 18, prev: 10, lastDay: "2026-11-30" },
    ...over,
  };
}

describe("Genel analiz: değerlendirme ve eylemler", () => {
  it("güçlü/zayıf yönler rakamlardan, kurala göre", () => {
    const a = assess(sample());
    expect(a.strengths.some((s) => /Google tıklamaları .* %20 arttı/.test(s))).toBe(true);
    expect(a.weaknesses).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Alev Şömine ilk 10'da 20 kelimeyle önde/),
        expect.stringMatching(/ortancasının \(300\) altında|ortancasının \(150\) altında/),
        expect.stringMatching(/net 4 referans alan adı kaybedildi/),
        expect.stringMatching(/Gemini yanıtlarında Bifire anılmadı/),
        expect.stringMatching(/Alev Şömine 12 yanıtta anıldı, Bifire 4/),
        expect.stringMatching(/2 kritik\/yüksek/),
        expect.stringMatching(/yalnız %70/),
        expect.stringMatching(/Mobilde yavaş 2 sayfa/),
        expect.stringMatching(/45 kelimede/),
      ]),
    );
  });

  it("veri yoksa o konu yazılmaz", () => {
    const a = assess(sample({ backlinks: { state: "none", note: "yok" }, ai: { state: "none", note: "yok" }, rankings: { state: "not_measured", note: "yok" }, opportunities: { state: "none", note: "yok" } }));
    expect([...a.strengths, ...a.weaknesses].join(" ")).not.toMatch(/referans|AI testinde|ilk 10|Labs/);
  });

  it("Faz 3 önerileri: kelime boşluğu, bağlantı fırsatı, AI", () => {
    const xs = faz3Actions(sample());
    expect(xs.map((x) => x.title)).toEqual([expect.stringMatching(/45 kelimeden/), expect.stringMatching(/14 bağlantı fırsatını/), "Yapay zekâ yanıtlarında görünürlüğü artırın"]);
    expect(xs[2].items).toEqual(["Gemini: 30 yanıtın hiçbirinde anılmadı", "En çok anılan rakip: Alev Şömine (12 yanıt)"]);
  });

  it("bölümler HTML ve düz metne çizilir; maliyet tahmin/gerçek yan yana", () => {
    const base = sample();
    const r: GeneralReport = { ...base, assessment: assess(base), actions: faz3Actions(base) };
    const sections = generalSections(r);
    expect(sections.map((s) => s.title)).toEqual([
      "Maliyet",
      "Güçlü ve zayıf yönler",
      "Öncelikli eylem listesi",
      "Teknik sağlık ve içerik envanteri",
      "Arama performansı (son 28 gün)",
      "Sıralama dağılımı",
      "Kelime boşlukları",
      "Backlink profili",
      "Yapay zekâ görünürlüğü",
    ]);
    const html = sectionsHtml(sections);
    expect(html).toContain("bioetanol şömine");
    expect(html).toContain("rehber.com.tr");
    const text = sectionsText(sections);
    expect(text).toMatch(/Tahmini/);
    expect(text).toMatch(/Gerçek/);
    expect(text).toMatch(/Bing AI Performance \(örneklem\): son 4 haftada 18 alıntı/);
  });
});

describe("Haftalık v3 / aylık v2 bölümleri", () => {
  it("3 aylık toplam: ay sınırı ve yıl dönüşü", () => {
    const series = [
      { date: "2026-10-27", newDomains: 2, lostDomains: 1 },
      { date: "2026-11-03", newDomains: 3, lostDomains: 0 },
      { date: "2026-12-01", newDomains: 9, lostDomains: 9 },
      { date: "2026-09-29", newDomains: 1, lostDomains: 4 },
    ];
    expect(monthTotals(series, "2026-11")).toEqual([
      { month: "2026-09", newDomains: 1, lostDomains: 4 },
      { month: "2026-10", newDomains: 2, lostDomains: 1 },
      { month: "2026-11", newDomains: 3, lostDomains: 0 },
    ]);
    expect(monthTotals([], "2026-01").map((m) => m.month)).toEqual(["2025-11", "2025-12", "2026-01"]);
  });

  it("AI değişimi yalnız iki testte de yanıtlanmış hücrede", () => {
    const r = aiChanges(
      [
        { key: "p1|C", prompt: "en iyi şömine", platform: "ChatGPT", mentioned: true },
        { key: "p2|C", prompt: "bioetanol", platform: "ChatGPT", mentioned: false },
        { key: "p3|C", prompt: "yeni soru", platform: "ChatGPT", mentioned: true },
        { key: "p4|C", prompt: "aynı", platform: "ChatGPT", mentioned: true },
      ],
      [
        { key: "p1|C", mentioned: false },
        { key: "p2|C", mentioned: true },
        { key: "p4|C", mentioned: true },
      ],
    );
    expect(r).toEqual({ gained: [{ prompt: "en iyi şömine", platform: "ChatGPT" }], lost: [{ prompt: "bioetanol", platform: "ChatGPT" }] });
  });

  it("eski raporlar: alan yoksa bölüm çizilmez", () => {
    expect(backlinkWeekSection(undefined)).toBeNull();
    expect(aiWeekSection(undefined)).toBeNull();
    expect(backlinkMonthsSection(undefined)).toBeNull();
    const v2 = { rankings: undefined, tasks: undefined, balance: undefined } as unknown as WeeklyReport;
    expect(weeklyExtraSections(v2)).toEqual([]);
  });

  it("yeni haftalık: backlink ve AI bölümü, veri yoksa not", () => {
    const r = {
      backlinks: { state: "ok", at: now.toISOString(), prevAt: daysAgo(7).toISOString(), referringDomains: 80, delta: -2, rank: 120, fresh: [{ domain: "yeni.com", rank: 50 }], freshTotal: 1, lost: [], lostTotal: 0 },
      ai: { state: "none", note: "AI görünürlüğü testi henüz yapılmadı." },
    } as unknown as WeeklyReport;
    const xs = weeklyExtraSections(r);
    expect(xs.map((s) => s.title)).toEqual(["Backlink kazanımı ve kaybı", "Yapay zekâ yanıtlarında görünürlük"]);
    const text = sectionsText(xs);
    expect(text).toContain("yeni.com");
    expect(text).toContain("AI görünürlüğü testi henüz yapılmadı.");
  });

  it("aylık v1 rapor: Faz 3 bölümleri yok, bekleyenler listesi kalır", () => {
    const v1 = {
      kind: "monthly",
      version: 1,
      project: { name: "Bifire", siteUrl: "https://x" },
      period: { start: "2026-10-01", end: "2026-10-31" },
      generatedAt: now.toISOString(),
      gsc: { state: "not_connected" },
      ga4: { state: "not_connected" },
      content: { planned: 0, published: 0, indexed: 0, traffic: 0, overdue: [], overdueTotal: 0 },
      rankings: { state: "not_measured", note: "yok" },
      tasks: { opened: 0, done: 0, verified: 0, open: 0, overdue: [], openHigh: 0 },
      balance: null,
      priorities: [],
      pending: [{ title: "Backlink kazanımı ve kaybı", phase: "Faz 3" }],
    } as unknown as MonthlyReport;
    const titles = monthlySections(v1).map((s) => s.title);
    expect(titles).toContain("Sonraki fazlarda eklenecek");
    expect(titles).not.toContain("Backlink eğilimi (3 ay)");
  });
});
