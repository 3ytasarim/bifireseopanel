import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PageType } from "@prisma/client";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

const { normalizeUrl, pathOf, guessPageType, sameOrigin } = await import("@/lib/site/url");
const { parseCsv, parsePlanCsv, parsePlanDate, normalizeLinkTarget } = await import("@/lib/site/plan-csv");
const { extractPage, parseRobots } = await import("@/lib/site/extract");
const { evaluateIssues } = await import("@/lib/site/issues");
const { signRequest, fetchSiteExport, SiteError } = await import("@/lib/providers/site");
const { diffPage } = await import("@/lib/services/inventory");
const { stageFor } = await import("@/lib/services/content-plan");
const { sitemapDrop, sslSeverity } = await import("@/lib/services/checks");

type Measured = import("@/lib/site/issues").MeasuredPage;

describe("URL normalleştirme", () => {
  it("host küçük harf, parça atılır, sondaki / atılır, kök çıplak köken", () => {
    expect(normalizeUrl("HTTPS://WWW.Bifiresomine.com/")).toBe("https://www.bifiresomine.com");
    expect(normalizeUrl("https://www.bifiresomine.com/somine-modelleri/#x")).toBe("https://www.bifiresomine.com/somine-modelleri");
    expect(normalizeUrl("/a/b/?s=2", "https://x.com/c")).toBe("https://x.com/a/b?s=2");
    expect(normalizeUrl("mailto:a@b.c")).toBeNull();
    expect(normalizeUrl("::bozuk")).toBeNull();
  });
  it("yol ve köken", () => {
    expect(pathOf("https://x.com")).toBe("/");
    expect(pathOf("https://x.com/a?b=1")).toBe("/a?b=1");
    expect(sameOrigin("https://X.com/a", "https://x.com/b")).toBe(true);
    expect(sameOrigin("https://x.com", "https://y.com")).toBe(false);
  });
  it("sayfa türü yoldan tahmin edilir", () => {
    const cases: [string, PageType][] = [
      ["/", "HOME"],
      ["/somine-rehberi", "GUIDE_HUB"],
      ["/somine-rehberi/kategori/bakim", "GUIDE_HUB"],
      ["/somine-rehberi/etiket/bioetanol", "TAG"],
      ["/somine-rehberi/somine-nasil-temizlenir", "GUIDE"],
      ["/urun/x", "PRODUCT"],
      ["/urun/x/y", "MODEL"],
      ["/hizmet-bolgeleri/istanbul-somine", "PROVINCE"],
      ["/hizmet-bolgeleri/kadikoy-somine", "DISTRICT"],
    ];
    for (const [p, t] of cases) expect(guessPageType(p), p).toBe(t);
  });
});

describe("içerik takvimi CSV", () => {
  it("noktalı virgül ve tırnaklı alan, BOM", () => {
    expect(parseCsv('﻿a;b\n"x;1";"y ""z"""\n')).toEqual([
      ["a", "b"],
      ["x;1", 'y "z"'],
    ]);
  });
  it("tarih biçimleri ve geçersiz tarih", () => {
    expect(parsePlanDate("15.01.2027")?.toString()).toBe(new Date(Date.UTC(2027, 0, 15)).toString());
    expect(parsePlanDate("2027-01-15")).toEqual(new Date(Date.UTC(2027, 0, 15)));
    expect(parsePlanDate("31.02.2027")).toBe("invalid");
    expect(parsePlanDate("")).toBeNull();
  });
  it("bağlantı hedefi: rehber no veya yol", () => {
    expect(normalizeLinkTarget("056")).toBe("no:56");
    expect(normalizeLinkTarget("https://www.bifiresomine.com/somine-modelleri/")).toBe("/somine-modelleri");
    expect(normalizeLinkTarget(" ")).toBeNull();
  });
  it("Türkçe başlıklar, bağlantı listesi, satır hataları", () => {
    const csv = "No;Başlık;Hedef Kelime;Hedef URL;Plan tarihi;İç bağlantılar\n132;Yazı A;kelime;/somine-rehberi/a;15.01.2027;056|/x/\n133;;k;;;\n134;Yazı C;;;99.99.2027;\n132;Tekrar;;;;";
    const r = parsePlanCsv(csv);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ no: 132, title: "Yazı A", targetKeyword: "kelime", targetPath: "/somine-rehberi/a", links: ["no:56", "/x"] });
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5]);
  });
  it("zorunlu sütun yoksa dosya reddedilir", () => {
    expect(parsePlanCsv("Başlık;Not\nA;B").errors[0].message).toMatch(/no/);
  });
  it("aşama envanterden türetilir, ölçülen aşama korunur", () => {
    expect(stageFor("PLANNED", "DRAFT")).toBe("WRITTEN");
    expect(stageFor("WRITTEN", "PUBLISHED")).toBe("PUBLISHED");
    expect(stageFor("TRAFFIC", "PUBLISHED")).toBe("TRAFFIC");
    expect(stageFor("PUBLISHED", "REMOVED")).toBe("PLANNED");
    expect(stageFor("PUBLISHED", null)).toBe("PLANNED");
  });
});

describe("HTML çıkarımı", () => {
  const html = `<!doctype html><html><head><title> Şömine  Rehberi </title>
    <meta name="description" content="Açıklama"><meta name="robots" content="index,follow">
    <link rel="canonical" href="/somine-rehberi/"></head>
    <body><nav><a href="/">Ana</a><a href="/iletisim">İletişim</a></nav>
    <main><h1>Başlık</h1><p>Bir iki üç dört.</p><img src="a.jpg"><img src="b.jpg" alt=""><img src="c.jpg" alt="C">
    <a href="/somine-modelleri#x">Modeller</a><a href="/somine-modelleri"></a><a href="https://baska.com/">Dış</a>
    <a href="tel:+90">Ara</a><a href="/dosya.pdf">PDF</a><a href="/somine-rehberi">Kendisi</a><a rel="nofollow" href="/giris"><img alt="Giriş"></a></main></body></html>`;
  const x = extractPage(html, "https://www.bifiresomine.com/somine-rehberi");
  it("başlık, açıklama, canonical, robots, H1", () => {
    expect(x.title).toBe("Şömine Rehberi");
    expect(x.metaDescription).toBe("Açıklama");
    expect(x.canonical).toBe("https://www.bifiresomine.com/somine-rehberi");
    expect(x.robots).toBe("index,follow");
    expect(x.h1Count).toBe(1);
    expect(x.h1).toBe("Başlık");
  });
  it("yalnız alt özelliği hiç olmayan görsel eksik sayılır", () => {
    expect(x.imagesMissingAlt).toBe(1);
  });
  it("iç bağlantılar: tekil, dış/tel/dosya/kendisi hariç, metin yoksa görsel alt", () => {
    const urls = x.internalLinks.map((l) => l.url.replace("https://www.bifiresomine.com", ""));
    expect(urls.sort()).toEqual(["", "/giris", "/iletisim", "/somine-modelleri"].sort());
    expect(x.internalLinks.find((l) => l.url.endsWith("/somine-modelleri"))?.anchor).toBe("Modeller");
    expect(x.internalLinks.find((l) => l.url.endsWith("/giris"))).toMatchObject({ anchor: "Giriş", nofollow: true });
  });
  it("kelime sayısı main içinden", () => {
    expect(x.wordCount).toBeGreaterThanOrEqual(5);
  });
});

describe("robots.txt", () => {
  const r = parseRobots("User-agent: *\nDisallow: /admin\nAllow: /admin/acik\nDisallow: /*.json$\n\nUser-agent: Googlebot\nDisallow: /");
  it("en uzun eşleşen kural kazanır", () => {
    expect(r.allowed("/")).toBe(true);
    expect(r.allowed("/admin/x")).toBe(false);
    expect(r.allowed("/admin/acik/y")).toBe(true);
    expect(r.allowed("/veri.json")).toBe(false);
    expect(r.allowed("/veri.json?x")).toBe(true);
    expect(r.blocksAll).toBe(false);
  });
  it("siteyi tamamen kapatan robots", () => {
    expect(parseRobots("User-agent: *\nDisallow: /").blocksAll).toBe(true);
    expect(parseRobots("").allowed("/x")).toBe(true);
  });
});

describe("tarama sorun kuralları", () => {
  const S = "https://s.com";
  const page = (url: string, over: Partial<Measured> = {}): Measured => ({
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
    links: [],
    isHtml: true,
    ...over,
  });
  const run = (pages: Measured[], listed: [string, PageType][]) => {
    const m = new Map(pages.map((p) => [p.url, p]));
    const l = new Map(listed.map(([u, t]) => [S + u, t] as [string, PageType]));
    return evaluateIssues(m, l).map((i) => `${i.type} ${i.url.replace(S, "")}`).sort();
  };

  it("sağlıklı küçük sitede sorun yok", () => {
    const home = page("", { links: [S + "/a"] });
    const a = page("/a", { links: [S] });
    expect(run([home, a], [["", "HOME"], ["/a", "GUIDE"]])).toEqual([]);
  });
  it("yetim, kırık bağlantı, 4xx, kopya başlık, noindex, canonical", () => {
    const home = page("", { links: [S + "/a", S + "/kirik", S + "/b"] });
    const a = page("/a", { title: "Aynı", robots: "noindex" });
    const b = page("/b", { title: "Aynı", canonical: S + "/a" });
    const c = page("/c", { metaDescription: null, h1Count: 0 });
    const kirik = page("/kirik", { statusCode: 404, isHtml: false });
    expect(run([home, a, b, c, kirik], [["", "HOME"], ["/a", "GUIDE"], ["/b", "GUIDE"], ["/c", "GUIDE"]])).toEqual(
      [
        "broken_links ",
        "canonical_other /b",
        "h1_missing /c",
        "meta_missing /c",
        "noindex_listed /a",
        "orphan /c",
        "title_duplicate /a",
        "title_duplicate /b",
      ].sort(),
    );
  });
  it("yönlendirme ve zincir; ağ hatası kritik", () => {
    const home = page("", { links: [S + "/eski"] });
    const eski = page("/eski", { redirects: [{ url: S + "/eski", status: 301 }, { url: S + "/ara", status: 301 }], finalUrl: S + "/yeni", isHtml: true });
    const down = page("/down", { statusCode: 0, error: "Zaman aşımı" });
    expect(run([home, eski, down], [["", "HOME"], ["/eski", "GUIDE"], ["/down", "GUIDE"]])).toEqual(["http_5xx /down", "redirect_chain /eski", "redirected /eski"]);
  });
});

describe("site dışa aktarım istemcisi", () => {
  it("imza sitenin doğruladığı biçimde", () => {
    const h = signRequest("s".repeat(40), "/api/v1/seo/export/pages", 1_700_000_000, "nonce1");
    const expected = "v1=" + createHmac("sha256", "s".repeat(40)).update("1700000000.nonce1.GET /api/v1/seo/export/pages").digest("hex");
    expect(h["X-Bifire-Signature"]).toBe(expected);
    expect(h["X-Bifire-Timestamp"]).toBe("1700000000");
  });
  it("401 → auth hatası, 404 → kapalı", async () => {
    const f = (status: number) => (async () => new Response("{}", { status })) as unknown as typeof fetch;
    await expect(fetchSiteExport("https://s.com", "s".repeat(40), { fetchImpl: f(401) })).rejects.toMatchObject({ code: "auth" });
    await expect(fetchSiteExport("https://s.com", "s".repeat(40), { fetchImpl: f(404) })).rejects.toBeInstanceOf(SiteError);
  });
});

describe("envanter karşılaştırması", () => {
  const existing = {
    id: "1",
    url: "https://s.com/a",
    status: "PUBLISHED" as const,
    title: "Zengin başlık",
    canonical: null,
    noindex: false,
    type: "GUIDE" as const,
    guideNo: 56,
    category: "Bakım",
    source: "EXPORT" as const,
    publishedAt: new Date("2026-01-01"),
    siteUpdatedAt: new Date("2026-02-01"),
  };
  const incoming = { url: existing.url, status: "PUBLISHED" as const, type: "OTHER" as const, title: null, guideNo: null, category: null, canonical: null, noindex: false, publishedAt: null, siteUpdatedAt: null };
  it("site haritası yedeği zengin alanları ezmez", () => {
    const r = diffPage(existing, incoming, "SITEMAP");
    expect(r.next).toMatchObject({ title: "Zengin başlık", guideNo: 56, type: "GUIDE", source: "EXPORT" });
    expect(r.dirty).toBe(false);
  });
  it("dışa aktarımda başlık değişimi izlenir", () => {
    const r = diffPage(existing, { ...incoming, type: "GUIDE", title: "Yeni", guideNo: 56, category: "Bakım", publishedAt: existing.publishedAt }, "EXPORT");
    expect(r.changes).toEqual(["title"]);
  });
});

describe("kritik kontrol eşikleri", () => {
  it("site haritası düşüşü tabana göre", () => {
    expect(sitemapDrop(569, null, 10)).toMatchObject({ dropped: false, baseline: 569 });
    expect(sitemapDrop(520, 569, 10)).toMatchObject({ dropped: false, baseline: 520 });
    expect(sitemapDrop(400, 569, 10)).toMatchObject({ dropped: true, baseline: 569, percent: 30 });
  });
  it("SSL gün eşikleri", () => {
    expect(sslSeverity(60, 14)).toBeNull();
    expect(sslSeverity(14, 14)).toBe("HIGH");
    expect(sslSeverity(2, 14)).toBe("CRITICAL");
  });
});
