import { describe, expect, it } from "vitest";
import { change, fmtRange, positionChange } from "@/lib/reports/format";
import { buildActions, lastCompletedWeek, movers, typeGroup, ymd, type ActionSignals, type WeeklyReport } from "@/lib/reports/weekly";
import { esc, renderWeeklyEmail } from "@/lib/reports/weekly-email";

const empty: ActionSignals = { openAlerts: [], seriousIssues: [], lowCtr: [], striking: [], overdue: [], notIndexed: [], slowMobile: [], orphans: [] };

function report(over: Partial<WeeklyReport> = {}): WeeklyReport {
  return {
    version: 1,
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
    pending: [{ title: "Rakip karşılaştırması", phase: "Faz 2" }],
    ...over,
  };
}

describe("lastCompletedWeek", () => {
  it("pazartesi 08:00 İstanbul → önceki pazartesi–pazar", () => {
    const w = lastCompletedWeek(new Date("2026-12-07T05:00:00Z")); // Pzt 08:00 +03
    expect(ymd(w.start)).toBe("2026-11-30");
    expect(ymd(w.end)).toBe("2026-12-06");
    expect(w.from.toISOString()).toBe("2026-11-29T21:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-12-06T21:00:00.000Z");
  });
  it("pazar gecesi 23:30 İstanbul (UTC'de hâlâ pazar) içinde bulunulan hafta tamamlanmamış sayılır", () => {
    const w = lastCompletedWeek(new Date("2026-12-06T20:30:00Z"));
    expect(ymd(w.start)).toBe("2026-11-23");
    expect(ymd(w.end)).toBe("2026-11-29");
  });
  it("pazartesi 00:30 İstanbul (UTC'de pazar) yeni haftaya geçmiştir", () => {
    const w = lastCompletedWeek(new Date("2026-12-06T21:30:00Z"));
    expect(ymd(w.start)).toBe("2026-11-30");
  });
});

describe("typeGroup ve movers", () => {
  it("türleri rapor gruplarına toplar", () => {
    expect(typeGroup("GUIDE")).toBe("Rehber");
    expect(typeGroup("TAG")).toBe("Rehber");
    expect(typeGroup("MODEL")).toBe("Ürün");
    expect(typeGroup("DISTRICT")).toBe("Bölge");
    expect(typeGroup(undefined)).toBe("Diğer");
  });
  it("kazanan/kaybedenleri farka göre sıralar, yeni ve kaybolan anahtarları da sayar", () => {
    const cur = new Map([
      ["a", { clicks: 10, impressions: 100 }],
      ["b", { clicks: 2, impressions: 50 }],
      ["new", { clicks: 5, impressions: 20 }],
    ]);
    const prev = new Map([
      ["a", { clicks: 4, impressions: 90 }],
      ["b", { clicks: 9, impressions: 60 }],
      ["gone", { clicks: 3, impressions: 10 }],
    ]);
    const m = movers(cur, prev);
    expect(m.winners.map((x) => [x.key, x.delta])).toEqual([["a", 6], ["new", 5]]);
    expect(m.losers.map((x) => [x.key, x.delta])).toEqual([["b", -7], ["gone", -3]]);
  });
});

describe("buildActions", () => {
  it("sinyal yoksa öneri yok", () => {
    expect(buildActions(empty)).toEqual([]);
  });
  it("öncelik sırasına uyar ve 3 ile sınırlar", () => {
    const a = buildActions({
      ...empty,
      orphans: ["/x"],
      lowCtr: [{ path: "/p", impressions: 500, ctr: 0.01, position: 4 }],
      openAlerts: [{ title: "Ana sayfa 500", severity: "CRITICAL" }],
      overdue: [{ no: 133, title: "Baca" }],
      striking: [{ path: "/s", impressions: 80, position: 12 }],
    });
    expect(a).toHaveLength(3);
    expect(a[0].title).toContain("kritik uyarı");
    expect(a[1].title).toContain("tıklaması düşük");
    expect(a[2].title).toContain("eşiğindeki");
  });
  it("orta önemli uyarı acil sayılmaz", () => {
    expect(buildActions({ ...empty, openAlerts: [{ title: "x", severity: "MEDIUM" }] })).toEqual([]);
  });
});

describe("biçim", () => {
  it("değişim ve konum yönü", () => {
    expect(change(110, 100)).toEqual({ text: "+%10", dir: "up" });
    expect(change(5, 0)).toEqual({ text: "yeni", dir: "up" });
    expect(change(0, 0)).toEqual({ text: "—", dir: "flat" });
    expect(positionChange(8, 10).dir).toBe("up"); // konum küçüldü = iyileşti
    expect(positionChange(12, 10).dir).toBe("down");
    expect(fmtRange({ start: "2026-11-30", end: "2026-12-06" })).toBe("30 Kas – 06 Ara 2026");
    expect(fmtRange({ start: "2026-12-28", end: "2027-01-03" })).toBe("28 Ara 2026 – 03 Oca 2027");
  });
});

describe("renderWeeklyEmail", () => {
  it("bağlı olmayan kaynak için rakam üretmez, açıkça yazar", () => {
    const m = renderWeeklyEmail(report());
    expect(m.html).toContain("Search Console henüz bağlanmadı.");
    expect(m.html).toContain("GA4 henüz bağlanmadı.");
    expect(m.html).toContain("Rakip karşılaştırması — Faz 2");
    expect(m.subject).toBe("Bifire Şömine haftalık SEO raporu · 30 Kas – 06 Ara 2026");
    expect(m.text).toContain("GOOGLE ARAMA: bağlı değil");
  });
  it("siteden gelen metni kaçışlar", () => {
    const m = renderWeeklyEmail(report({ content: { published: [{ path: "/a?<x>", title: "<script>alert(1)</script>", type: "GUIDE", guideNo: 1 }], publishedTotal: 1, overdue: [], overdueTotal: 0 } }));
    expect(m.html).not.toContain("<script>alert");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.embed).not.toContain("<!doctype");
    expect(esc(`a"b'c&`)).toBe("a&quot;b&#39;c&amp;");
  });
  it("panel görünümünde e-posta alt bilgisi yok", () => {
    expect(renderWeeklyEmail(report(), { inPanel: true }).embed).not.toContain("Panelde aç");
    expect(renderWeeklyEmail(report(), { reportUrl: "https://seo.example/raporlar/1" }).html).toContain("Panelde aç");
  });
});
