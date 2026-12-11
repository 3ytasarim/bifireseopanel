import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { csvCell, csvText } from "@/lib/export/csv";
import { buildXlsx, columnName, crc32, sheetNames, xmlEscape } from "@/lib/export/xlsx";
import { classifySource, dataStatusSection, type SourceInput } from "@/lib/reports/data-status";
import type { DocSection } from "@/lib/reports/doc";
import { excelValue, sectionsToTables, tablesToCsv, tablesToSheets, weeklyCoreSections } from "@/lib/reports/export";
import { unavailableText } from "@/lib/reports/format";
import { monthlySections, type MonthlyReport } from "@/lib/reports/monthly";
import { guideSection, issueResolution, pageGroupsSection, topPages } from "@/lib/reports/monthly-extra";
import type { WeeklyReport } from "@/lib/reports/weekly";

/** ZIP içindeki dosyaları (ad → metin) çözer: yerel başlıklar üzerinden. */
function unzip(buf: Buffer) {
  const out = new Map<string, string>();
  let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const size = buf.readUInt32LE(o + 18);
    const nameLen = buf.readUInt16LE(o + 26);
    const extra = buf.readUInt16LE(o + 28);
    const name = buf.subarray(o + 30, o + 30 + nameLen).toString("utf8");
    const data = buf.subarray(o + 30 + nameLen + extra, o + 30 + nameLen + extra + size);
    const raw = inflateRawSync(data);
    expect(crc32(raw)).toBe(buf.readUInt32LE(o + 14));
    out.set(name, raw.toString("utf8"));
    o += 30 + nameLen + extra + size;
  }
  return out;
}

describe("XLSX yazıcısı", () => {
  it("CRC32 ve sütun adları", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
  });
  it("sayfa adları: yasak karakter, 31 sınırı, benzersiz", () => {
    const n = sheetNames(["Teknik: sorunlar / açık", "Özet", "özet", "x".repeat(40), "x".repeat(40), ""]);
    expect(n[0]).toBe("Teknik sorunlar açık");
    expect(n[2]).toBe("özet 2");
    expect(n[3]).toHaveLength(31);
    expect(n[4]).toHaveLength(31);
    expect(n[3]).not.toBe(n[4]);
    expect(n[5]).toBe("Sayfa");
  });
  it("XML kaçışı ve geçersiz kontrol karakteri", () => {
    expect(xmlEscape('a<b & "c"\u0001')).toBe("a&lt;b &amp; &quot;c&quot;");
  });
  it("geçerli bir paket üretir: sayılar sayı, metin satır içi, başlık kalın, formül yok", () => {
    const file = buildXlsx([{ name: "Özet", head: ["Ad", "Değer", "Pay"], rows: [["=CMD()", 1234, { pct: 0.125 }], ["Şömine <&>", null, ""]] }]);
    const files = unzip(file);
    expect([...files.keys()]).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain('<c r="B2"><v>1234</v></c>');
    expect(sheet).toContain('<c r="C2" s="2"><v>0.125</v></c>');
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1">');
    expect(sheet).toContain("=CMD()</t>");
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain("Şömine &lt;&amp;&gt;");
    expect(files.get("xl/workbook.xml")).toContain('name="Özet"');
    // Aynı içerik aynı bayt.
    expect(buildXlsx([{ name: "Özet", head: ["Ad", "Değer", "Pay"], rows: [["=CMD()", 1234, { pct: 0.125 }], ["Şömine <&>", null, ""]] }]).equals(file)).toBe(true);
  });
  it("boş girişte tek sayfa", () => {
    expect(unzip(buildXlsx([])).get("xl/workbook.xml")).toContain('name="Boş"');
  });
});

describe("CSV", () => {
  it("formül enjeksiyonu ve ayırıcı", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell('a;"b"')).toBe('"a;""b"""');
    expect(csvCell(new Date("2026-12-11T10:00:00Z"))).toBe("2026-12-11");
    expect(csvCell(null)).toBe("");
    expect(csvText(["A", "B"], [[1, "x"]])).toBe("﻿A;B\r\n1;x");
  });
});

describe("rapor → tablo", () => {
  it("biçimli Türkçe sayılar Excel değerine döner, diğerleri metin kalır", () => {
    expect(excelValue("1.234")).toBe(1234);
    expect(excelValue("12,5")).toBe(12.5);
    expect(excelValue("−3")).toBe(-3);
    expect(excelValue("+12")).toBe(12);
    expect(excelValue("%12")).toEqual({ pct: 0.12 });
    expect(excelValue("−%4,5")).toEqual({ pct: -0.045 });
    for (const t of ["11 Ara 2026", "100+", "2026-11", "/rehber/a", "—", "1.2.3", "12,"]) expect(excelValue(t)).toBe(t);
  });
  it("göstergeler Özet'e, öneriler Öneriler'e, tablolar ayrı sayfaya", () => {
    const sections: DocSection[] = [
      { title: "Öncelikler", blocks: [{ kind: "actions", items: [{ title: "Düzelt", why: "Çünkü", items: ["/a", "/b"] }], empty: "" }] },
      { title: "Arama", blocks: [{ kind: "kpis", items: [{ label: "Tıklama", value: "1.234", delta: { text: "+%5", dir: "up" } }] }, { kind: "box", text: "Not metni" }, { kind: "table", title: "Sayfalar", head: ["Sayfa", "Tık"], widths: [50, 50], rows: [["/a", { text: "12", bold: true }]] }] },
    ];
    const t = sectionsToTables(sections);
    expect(t.map((x) => x.name)).toEqual(["Özet", "Öneriler", "Arama – Sayfalar"]);
    expect(t[0].rows).toEqual([
      ["Arama", "Tıklama", "1.234", "+%5", ""],
      ["Arama", "Not", "Not metni", "", ""],
    ]);
    expect(t[1].rows[0]).toEqual(["Düzelt", "Çünkü", "/a · /b"]);
    expect(tablesToSheets(t)[2]).toMatchObject({ name: "Sayfalar", rows: [["/a", 12]] });
    expect(tablesToCsv(t).split("\r\n").slice(0, 3)).toEqual(["﻿Özet", "Bölüm;Gösterge;Değer;Değişim;Not", "Arama;Tıklama;1.234;'+%5;"]);
  });
});

describe("veri durumu", () => {
  const base: SourceInput = { source: "Search Console", configured: true, rows: 0, total: null, lastDay: null, failures: 0, successes: 0, integrationError: false };
  it("bağlı değil / veri yok / API hatası / sıfır / veri var", () => {
    expect(classifySource({ ...base, configured: false }).state).toBe("not_connected");
    expect(classifySource(base).state).toBe("no_data");
    expect(classifySource({ ...base, failures: 2 }).state).toBe("error");
    expect(classifySource({ ...base, integrationError: true }).state).toBe("error");
    // Başarılı iş de varsa (veri dönemde yok) hata sayılmaz.
    expect(classifySource({ ...base, failures: 1, successes: 1 }).state).toBe("no_data");
    expect(classifySource({ ...base, rows: 7, total: 0 }).state).toBe("zero");
    expect(classifySource({ ...base, rows: 7, total: 40, failures: 1 })).toMatchObject({ state: "ok", failures: 1 });
    // Eskiden bağlıyken gelmiş veri, anahtar silinse de "veri var".
    expect(classifySource({ ...base, configured: false, rows: 3, total: 5 }).state).toBe("ok");
  });
  it("tablo ve kutu metni", () => {
    const s = dataStatusSection([classifySource({ ...base, failures: 1 })])!;
    expect(s.blocks[0]).toMatchObject({ kind: "table" });
    expect(dataStatusSection([])).toBeNull();
    expect(unavailableText({ state: "error", note: "İlk senkron." }, "GA4")).toBe("GA4 verisi alınamadı: son istek hata verdi (API Control Center › Kayıtlar). İlk senkron.");
    expect(unavailableText({ state: "no_data" }, "GA4")).toBe("GA4 verisi yok.");
    expect(unavailableText({ state: "not_connected" }, "PageSpeed", "Anahtar yok.")).toBe("Anahtar yok.");
  });
});

describe("aylık rapor ekleri", () => {
  const from = new Date("2026-10-31T21:00:00Z");
  const to = new Date("2026-11-30T21:00:00Z");
  const d = (s: string) => new Date(s);
  it("sorun çözülme oranı", () => {
    const r = issueResolution(
      [
        { severity: "HIGH", firstSeenAt: d("2026-10-01"), resolvedAt: null }, // ay başında açık, hâlâ açık
        { severity: "HIGH", firstSeenAt: d("2026-10-01"), resolvedAt: d("2026-11-11") }, // ay başında açık, çözüldü (41 gün)
        { severity: "LOW", firstSeenAt: d("2026-11-05"), resolvedAt: d("2026-11-06") }, // açıldı, çözüldü (1 gün)
        { severity: "LOW", firstSeenAt: d("2026-11-20"), resolvedAt: null }, // açıldı, açık
        { severity: "CRITICAL", firstSeenAt: d("2026-09-01"), resolvedAt: d("2026-10-02") }, // ay öncesinde kapandı
        { severity: "CRITICAL", firstSeenAt: d("2026-12-02"), resolvedAt: null }, // aydan sonra
      ],
      from,
      to,
    );
    expect(r).toMatchObject({ openAtStart: 2, opened: 2, resolved: 2, openAtEnd: 2, rate: 0.5, avgDays: 21 });
    expect(r.bySeverity.map((s) => s.severity)).toEqual(["HIGH", "LOW"]);
    expect(issueResolution([], from, to).rate).toBeNull();
  });
  it("en iyi sayfalar: grup, tıklama sırası, önceki ayda tıklanan dahil", () => {
    const cur = new Map([
      ["u1", { clicks: 5, impressions: 50 }],
      ["u2", { clicks: 9, impressions: 20 }],
      ["u4", { clicks: 99, impressions: 1 }],
    ]);
    const prev = new Map([["u3", { clicks: 4, impressions: 9 }]]);
    const pages = [
      { url: "u1", path: "/k/a", title: "A", group: "Kategori" as const },
      { url: "u2", path: "/k/b", title: null, group: "Kategori" as const },
      { url: "u3", path: "/k/c", title: "C", group: "Kategori" as const },
      { url: "u5", path: "/k/d", title: "D", group: "Kategori" as const },
      { url: "u4", path: "/u/x", title: "X", group: "Ürün" as const },
    ];
    const t = topPages(cur, prev, pages, "Kategori", 2);
    expect(t.total).toBe(3);
    expect(t.rows.map((r) => r.path)).toEqual(["/k/b", "/k/a"]);
    expect(topPages(cur, prev, pages, "Kategori").rows.at(-1)).toMatchObject({ path: "/k/c", clicks: 0, prevClicks: 4 });
  });
  it("bölümler: yok/hata kutusu ve tablo", () => {
    expect(pageGroupsSection({ state: "error" })!.blocks[0]).toMatchObject({ kind: "box", text: expect.stringContaining("hata") });
    expect(guideSection(undefined)).toBeNull();
    const g = guideSection({ state: "ok", clicks: 10, prevClicks: 5, impressions: 100, share: 0.25, live: 40, withClicks: 3, top: [], newGuides: [], ga4: { sessions: 7, keyEvents: 1 } })!;
    expect(g.blocks[0]).toMatchObject({ kind: "kpis" });
    expect((g.blocks[0] as { items: unknown[] }).items).toHaveLength(4);
  });

  const monthly = (over: Partial<MonthlyReport> = {}): MonthlyReport => ({
    kind: "monthly",
    version: 4,
    project: { name: "Bifire", siteUrl: "https://www.bifiresomine.com" },
    period: { start: "2026-11-01", end: "2026-11-30" },
    generatedAt: "2026-12-01T05:00:00Z",
    gsc: { state: "not_connected" },
    ga4: { state: "no_data" },
    content: { planned: 0, published: 0, indexed: 0, traffic: 0, overdue: [], overdueTotal: 0 },
    rankings: { state: "not_measured", note: "Ölçüm yok." },
    tasks: { opened: 0, applied: 0, verified: 0, dismissed: 0, open: 0, awaiting: 0, overdue: [], overdueTotal: 0 },
    balance: null,
    priorities: [],
    pending: [],
    ...over,
  });
  it("eski (v4) rapor yeni bölümler olmadan aynı açılır; v5 bölümleri eklenir", () => {
    const old = monthlySections(monthly()).map((s) => s.title);
    expect(old).not.toContain("Teknik sorun çözülme oranı");
    const v5 = monthlySections(
      monthly({
        version: 5,
        issues: issueResolution([], from, to),
        sources: [classifySource({ source: "GA4", configured: true, rows: 0, total: null, lastDay: null, failures: 1, successes: 0, integrationError: false })],
        pageGroups: { state: "not_connected" },
      }),
    ).map((s) => s.title);
    expect(v5).toEqual(expect.arrayContaining(["Kategori ve ürün performansı", "Teknik sorun çözülme oranı", "Veri kaynakları"]));
    expect(v5.at(-1)).toBe("Veri kaynakları");
  });
  it("ilk 50 bandı göstergesi yalnız v5 verisinde", () => {
    const rankings = { state: "ok" as const, lastAt: "2026-11-30T10:00:00Z", prevAt: null, measured: 10, compared: 0, top3: 1, top10: 3, prevTop3: 0, prevTop10: 0, up: [], down: [], competitors: [], groups: [], overtakes: [] };
    const kpis = (r: MonthlyReport) => (monthlySections(r).find((s) => s.title === "Anahtar kelime sıralamaları")!.blocks[0] as { items: { label: string }[] }).items.map((i) => i.label);
    expect(kpis(monthly({ rankings }))).toEqual(["İlk 3", "İlk 10"]);
    expect(kpis(monthly({ rankings: { ...rankings, top50: 7, prevTop50: 0 } }))).toEqual(["İlk 3", "İlk 10", "İlk 50"]);
  });
});

describe("haftalık rapor dışa aktarımı", () => {
  const weekly: WeeklyReport = {
    version: 5,
    project: { name: "Bifire", siteUrl: "https://www.bifiresomine.com" },
    period: { start: "2026-11-30", end: "2026-12-06" },
    generatedAt: "2026-12-07T05:00:00Z",
    gsc: { state: "error", note: "İlk senkron henüz tamamlanmadı." },
    ga4: { state: "not_connected" },
    index: null,
    content: { published: [{ path: "/rehber/x", title: "X", type: "GUIDE", guideNo: 1 }], publishedTotal: 1, overdue: [], overdueTotal: 0 },
    issues: { opened: [{ type: "http_4xx", label: "4xx", severity: "HIGH", count: 2 }], resolved: [], open: { CRITICAL: 0, HIGH: 2, MEDIUM: 0, LOW: 0 }, lastCrawl: null },
    alerts: [],
    psi: { state: "no_data", note: "Son 14 günde ölçüm yok." },
    actions: [],
    pending: [],
  };
  it("ana gövde tablolara ve özete dönüşür; API hatası ayrı yazılır", () => {
    const t = sectionsToTables(weeklyCoreSections(weekly));
    const summary = t.find((x) => x.name === "Özet")!;
    expect(summary.rows.find((r) => r[0] === "Google arama performansı")![2]).toContain("hata verdi");
    expect(summary.rows.find((r) => r[0] === "Organik ziyaret ve dönüşüm (GA4)")![2]).toBe("GA4 henüz bağlanmadı.");
    expect(t.map((x) => x.name)).toEqual(expect.arrayContaining(["İçerik – Bu hafta yayına girenler", "Teknik sağlık – Yeni çıkan sorunlar"]));
    expect(t.find((x) => x.name === "Teknik sağlık – Yeni çıkan sorunlar")!.rows).toEqual([["4xx", "Yüksek", "2"]]);
  });
});
