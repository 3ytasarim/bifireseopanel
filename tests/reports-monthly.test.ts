import { describe, expect, it } from "vitest";
import { renderMonthlyEmail } from "@/lib/reports/monthly-email";
import { lastCompletedMonth, monthBounds, monthlySections, monthName, type MonthlyReport } from "@/lib/reports/monthly";
import { biggestMovers, classifyMove, competitorTable, countTop, groupTop10, overtakes, significantMoves, type KeywordPair } from "@/lib/reports/rankings";
import { buildActions, type ActionSignals, type WeeklyReport } from "@/lib/reports/weekly";
import { renderWeeklyEmail } from "@/lib/reports/weekly-email";
import { weeklyExtraSections } from "@/lib/reports/weekly-sections";
import { volumeEligible, volumeRecords } from "@/lib/serp/volume";

const m = (self: number | null, comps: Record<string, number> = {}, at = "2026-11-29T03:00:00.000Z") => ({ at, self, comps });
const pair = (keyword: string, prev: number | null | undefined, cur: number | null, opts: { group?: string; comps?: Record<string, number>; prevComps?: Record<string, number> } = {}): KeywordPair => ({
  keyword,
  group: opts.group ?? null,
  cur: m(cur, opts.comps),
  prev: prev === undefined ? null : m(prev, opts.prevComps, "2026-11-22T03:00:00.000Z"),
});

describe("sıralama hareketleri", () => {
  it("ilk 10 sınırı ve 5 sıra eşiği", () => {
    expect(classifyMove(12, 9)).toBe("enter10");
    expect(classifyMove(null, 4)).toBe("enter10");
    expect(classifyMove(10, 11)).toBe("exit10");
    expect(classifyMove(8, null)).toBe("exit10");
    expect(classifyMove(30, 24)).toBe("up");
    expect(classifyMove(24, 30)).toBe("down");
    expect(classifyMove(30, 27)).toBeNull();
    expect(classifyMove(null, null)).toBeNull();
  });
  it("önce ilk 10'a giren/çıkan, sonra büyüklük; tek ölçümlü kelime atlanır", () => {
    const moves = significantMoves([pair("a", 40, 20), pair("b", 12, 8), pair("c", 9, 15), pair("d", undefined, 3), pair("e", 60, 30)]);
    expect(moves.map((x) => [x.keyword, x.kind])).toEqual([
      ["b", "enter10"],
      ["c", "exit10"],
      ["e", "up"],
      ["a", "up"],
    ]);
  });
  it("en çok yükselen/düşen: değişmeyen elenir, 100+ = 101", () => {
    const r = biggestMovers([pair("a", 50, 10), pair("b", 5, 5), pair("c", 3, null), pair("d", 20, 18)]);
    expect(r.up.map((x) => [x.keyword, x.delta])).toEqual([
      ["a", 40],
      ["d", 2],
    ]);
    expect(r.down.map((x) => [x.keyword, x.delta])).toEqual([["c", -98]]);
  });
  it("önümüze geçen rakip: önceden gerideydi ya da yoktu", () => {
    const names = { r1: "Rakip A", r2: "Rakip B" };
    const xs = overtakes(
      [
        pair("şömine", 3, 5, { comps: { r1: 2, r2: 9 }, prevComps: { r1: 6 } }),
        pair("soba", 4, 6, { comps: { r2: 1 }, prevComps: { r2: 1 } }), // zaten öndeydi
        pair("baca", 8, null, { comps: { r1: 40 } }), // biz yokuz, rakip yeni girdi
      ],
      names,
    );
    expect(xs).toEqual([
      { keyword: "şömine", competitor: "Rakip A", competitorPos: 2, selfPos: 5 },
      { keyword: "baca", competitor: "Rakip A", competitorPos: 40, selfPos: null },
    ]);
  });
  it("ilk 3/10 sayımı, rakip tablosu ve grup özeti", () => {
    const pairs = [pair("a", 1, 2, { group: "Şömine", comps: { r1: 1 } }), pair("b", 9, 12, { group: "Şömine", comps: { r1: 5 } }), pair("c", 30, 8, { group: "Soba" })];
    expect(countTop(pairs.map((p) => p.cur))).toEqual({ top3: 1, top10: 2, top50: 3, measured: 3 });
    expect(competitorTable(pairs, { r1: "Rakip A" })).toEqual([
      { name: "Bifire", top3: 1, top10: 2, ahead: 0 },
      { name: "Rakip A", top3: 1, top10: 2, ahead: 2 },
    ]);
    expect(groupTop10(pairs, { r1: "Rakip A" })).toEqual([
      { group: "Şömine", keywords: 2, self: 1, bestCompetitor: { name: "Rakip A", top10: 2 } },
      { group: "Soba", keywords: 1, self: 1, bestCompetitor: null },
    ]);
  });
});

describe("arama hacmi", () => {
  it("Google Ads sınırı: 80 karakter, 10 kelime", () => {
    expect(volumeEligible("şömine fiyatları")).toBe(true);
    expect(volumeEligible("a ".repeat(11).trim())).toBe(false);
    expect(volumeEligible("x".repeat(81))).toBe(false);
  });
  it("aylık kayıtlar; CPC ve rekabet yalnız en yeni aya", () => {
    const recs = volumeRecords(
      [
        { keyword: "Şömine Fiyatları", cpc: 0.4, competition: "HIGH", monthly_searches: [{ year: 2026, month: 10, search_volume: 880 }, { year: 2026, month: 11, search_volume: 1000 }] },
        { keyword: "bilinmeyen", monthly_searches: [{ year: 2026, month: 11, search_volume: 10 }] },
      ],
      new Map([["şömine fiyatları", "k1"]]),
    );
    expect(recs).toEqual([
      { keywordId: "k1", month: new Date("2026-10-01T00:00:00.000Z"), volume: 880, cpcUsd: null, competition: null },
      { keywordId: "k1", month: new Date("2026-11-01T00:00:00.000Z"), volume: 1000, cpcUsd: 0.4, competition: "HIGH" },
    ]);
  });
});

describe("öneri kuralları (v2)", () => {
  const empty: ActionSignals = { openAlerts: [], seriousIssues: [], lowCtr: [], striking: [], overdue: [], notIndexed: [], slowMobile: [], orphans: [] };
  it("geciken görev ve ilk 10'dan düşen kelime önerilir; alanlar yoksa eski davranış", () => {
    const a = buildActions({ ...empty, overdueTasks: [{ title: "Canonical düzelt" }], lostTop10: [{ keyword: "şömine", cur: null }] });
    expect(a.map((x) => x.title)).toEqual(["Bitiş tarihi geçen 1 görevi tamamlayın", "İlk 10'dan düşen 1 kelimeyi inceleyin"]);
    expect(a[1].items).toEqual(["şömine · şimdi 100+"]);
    expect(buildActions(empty)).toEqual([]);
  });
});

function weekly(over: Partial<WeeklyReport> = {}): WeeklyReport {
  return {
    version: 2,
    project: { name: "Bifire Şömine", siteUrl: "https://www.bifiresomine.com" },
    period: { start: "2026-11-30", end: "2026-12-06" },
    generatedAt: "2026-12-07T05:00:00.000Z",
    gsc: { state: "not_connected" },
    ga4: { state: "not_connected" },
    index: null,
    content: { published: [], publishedTotal: 0, overdue: [], overdueTotal: 0 },
    issues: { opened: [], resolved: [], open: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 }, lastCrawl: null },
    alerts: [],
    psi: { state: "not_connected" },
    actions: [],
    pending: [],
    ...over,
  };
}

const tasks = { opened: 2, applied: 1, verified: 1, dismissed: 0, open: 3, awaiting: 1, overdue: [{ title: "Başlık <yaz>", dueDate: "2026-12-01", priority: "HIGH" as const }], overdueTotal: 1 };

describe("haftalık rapor v2", () => {
  it("v1 raporda ek bölüm yok (eski düzen)", () => {
    expect(weeklyExtraSections(weekly({ version: 1 }))).toEqual([]);
  });
  it("sıralama, görev ve bakiye bölümleri; metin kaçışlanır", () => {
    const r = weekly({
      rankings: { state: "ok", lastAt: "2026-12-06T00:10:00.000Z", measured: 20, top3: 3, top10: 8, prevTop3: 2, prevTop10: 9, compared: 18, moves: [{ keyword: "şömine", prev: 12, cur: 7, kind: "enter10" }], overtakes: [] },
      tasks,
      balance: { balance: 42.5, takenAt: "2026-12-06T03:00:00.000Z", spent: 1.2, runwayDays: 120 },
    });
    expect(weeklyExtraSections(r).map((s) => s.title)).toEqual(["Anahtar kelime sıralamaları", "Görevler", "DataForSEO bakiyesi"]);
    const html = renderWeeklyEmail(r).html;
    expect(html).toContain("İlk 10&#39;a girdi");
    expect(html).toContain("Başlık &lt;yaz&gt;");
    expect(html).not.toContain("Sonraki fazlarda eklenecek");
  });
  it("ölçüm yoksa rakam üretmez", () => {
    const html = renderWeeklyEmail(weekly({ rankings: { state: "not_measured", note: "Bu hafta sıralama ölçümü yapılmadı." } })).html;
    expect(html).toContain("Bu hafta sıralama ölçümü yapılmadı.");
  });
});

describe("aylık rapor", () => {
  it("son tamamlanmış ay (İstanbul saatine göre)", () => {
    const a = lastCompletedMonth(new Date("2026-12-01T06:00:00.000Z"));
    expect([a.start.toISOString().slice(0, 10), a.end.toISOString().slice(0, 10)]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(a.from.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    // 1 Ocak 01:00 İstanbul = 31 Aralık 22:00 UTC → önceki ay Aralık
    const b = lastCompletedMonth(new Date("2026-12-31T22:00:00.000Z"));
    expect(b.start.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(monthBounds(new Date("2028-02-01T00:00:00.000Z")).daysInMonth).toBe(29);
    expect(monthName("2026-11")).toBe("Kasım 2026");
  });

  const monthly = (over: Partial<MonthlyReport> = {}): MonthlyReport => ({
    kind: "monthly",
    version: 1,
    project: { name: "Bifire Şömine", siteUrl: "https://www.bifiresomine.com" },
    period: { start: "2026-11-01", end: "2026-11-30" },
    generatedAt: "2026-12-01T06:00:00.000Z",
    gsc: { state: "not_connected" },
    ga4: { state: "not_connected" },
    content: { planned: 4, published: 2, indexed: 1, traffic: 0, overdue: [], overdueTotal: 0 },
    rankings: { state: "not_measured", note: "Henüz sıralama ölçümü yapılmadı (DataForSEO)." },
    tasks,
    balance: null,
    priorities: [],
    pending: [{ title: "Backlink kazanımı ve kaybı", phase: "Faz 3" }],
    ...over,
  });

  it("bağlı olmayan kaynak ve ölçülmemiş sıralama açıkça yazılır", () => {
    const v = renderMonthlyEmail(monthly());
    expect(v.subject).toBe("Bifire Şömine aylık SEO raporu · Kasım 2026");
    expect(v.html).toContain("Search Console henüz bağlanmadı.");
    expect(v.html).toContain("Henüz sıralama ölçümü yapılmadı (DataForSEO).");
    expect(v.html).toContain("Henüz ücretli ölçüm yapılmadı.");
    expect(v.html).toContain("Backlink kazanımı ve kaybı — Faz 3");
    expect(v.text).toContain("İÇERİK TAKVİMİ GERÇEKLEŞMESİ");
  });

  it("üç aylık eğilim, eksik gün notu ve rakip bölümü", () => {
    const t = (clicks: number) => ({ clicks, impressions: clicks * 20, ctr: 0.05, position: 12.3 });
    const r = monthly({
      gsc: {
        state: "ok",
        months: [
          { month: "2026-09", range: { start: "2026-09-01", end: "2026-09-30" }, totals: t(100), days: 30, daysInMonth: 30 },
          { month: "2026-10", range: { start: "2026-10-01", end: "2026-10-31" }, totals: t(120), days: 31, daysInMonth: 31 },
          { month: "2026-11", range: { start: "2026-11-01", end: "2026-11-30" }, totals: t(150), days: 28, daysInMonth: 30 },
        ],
        byType: [{ group: "Rehber", clicks: 90, prevClicks: 60, impressions: 2000, share: 0.6 }],
      },
      rankings: {
        state: "ok",
        lastAt: "2026-11-29T03:00:00.000Z",
        prevAt: "2026-10-25T03:00:00.000Z",
        measured: 10,
        compared: 10,
        top3: 2,
        top10: 5,
        prevTop3: 1,
        prevTop10: 5,
        up: [{ keyword: "şömine", prev: 20, cur: 6, delta: 14 }],
        down: [],
        competitors: [
          { name: "Bifire", top3: 2, top10: 5, ahead: 0 },
          { name: "Rakip A", top3: 3, top10: 6, ahead: 4 },
        ],
        groups: [{ group: "Şömine", keywords: 6, self: 3, bestCompetitor: { name: "Rakip A", top10: 4 } }],
        overtakes: [],
      },
    });
    const titles = monthlySections(r).map((s) => s.title);
    expect(titles.slice(0, 6)).toEqual(["Gelecek ay öncelikleri", "Google arama performansı", "Sayfa türü katkısı", "İçerik takvimi gerçekleşmesi", "Anahtar kelime sıralamaları", "Rakip karşılaştırması"]);
    const html = renderMonthlyEmail(r).html;
    expect(html).toContain("Kasım 2026 (28/30 gün)");
    expect(html).toContain("+%25"); // 150 / 120
    expect(html).toContain("Rakip A (4)");
    expect(html).toContain("En çok düşen 5 kelime");
    expect(html).toContain("Düşen kelime yok.");
  });
});
