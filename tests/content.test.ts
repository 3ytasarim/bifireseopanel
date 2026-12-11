import { describe, expect, it, vi } from "vitest";
import { guessPlatform, isPrivateAddress, linksComplete, opportunityReasons, parseApproach, parseExternalPage, productGroup, toSiteUrl, updatedAt } from "@/lib/content/core";
import { parsePlanCsv } from "@/lib/site/plan-csv";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
const { fetchExternal, parseTargetLines, planLinkChanges } = await import("@/lib/services/external");

const SITE = "https://www.bifiresomine.com";
const D = (s: string) => new Date(s);

describe("tüketici yaklaşımı", () => {
  it("kod, sıra ve Türkçe adın başı tanınır", () => {
    expect(parseApproach("PRICE")).toBe("PRICE");
    expect(parseApproach("3")).toBe("FIT");
    expect(parseApproach("Fiyat")).toBe("PRICE");
    expect(parseApproach("güvenlik")).toBe("SAFETY");
    expect(parseApproach("Güvenilirlik")).toBe("TRUST");
    expect(parseApproach("firma")).toBe("TRUST");
    expect(parseApproach("TAVSİYE")).toBe("COMPARE");
    expect(parseApproach("Evime uygunluk")).toBe("FIT");
  });
  it("boş null, tanınmayan undefined", () => {
    expect(parseApproach("")).toBeNull();
    expect(parseApproach("  ")).toBeNull();
    expect(parseApproach("xyz")).toBeUndefined();
    expect(parseApproach("9")).toBeUndefined();
  });
  it("takvim CSV'sinde yaklaşım sütunu okunur, hatalı değer satırı reddeder", () => {
    const r = parsePlanCsv("No;Başlık;Yaklaşım\n132;A;Fiyat\n133;B;\n134;C;bilinmez\n");
    expect(r.rows.map((x) => [x.no, x.approach])).toEqual([
      [132, "PRICE"],
      [133, null],
    ]);
    expect(r.errors[0].message).toContain("yaklaşım");
  });
});

describe("ürün grubu", () => {
  it("yol ve kategoriden türetilir", () => {
    expect(productGroup("/urun/duz-odunlu-somine/bf-d-01-140x55", "Düz Odunlu Şömine")).toBe("ODUNLU");
    expect(productGroup("/somine-modelleri/odunlu-somineler", null)).toBe("ODUNLU");
    expect(productGroup("/urun/u-tipi-odunlu-somine", "U Tipi Şömineler")).toBe("ODUNLU");
    expect(productGroup("/elektrikli-somineler/3-boyutlu-somineler/alya", "3 Boyutlu Şömineler")).toBe("ELEKTRIKLI");
    expect(productGroup("/urun/elektrikli-somine", "Elektrikli Şömineler")).toBe("ELEKTRIKLI");
    expect(productGroup("/urun/bioethanol-somine", "Bioethanol Şömineler")).toBe("DIGER");
    expect(productGroup("/barbeku-modelleri/gazli-barbeku", "Barbekü Modelleri")).toBe("DIGER");
    expect(productGroup("/somine-modelleri", null)).toBe("GENEL");
    expect(productGroup("/urunler/somine-odunluklar", "Şömine Aksesuarları")).toBe("DIGER");
  });
});

describe("ayrı durum işaretleri", () => {
  it("Güncellendi: yayından 1 gün sonra ve panelin ilk görmesinden sonra", () => {
    const firstSeenAt = D("2026-12-05T00:00:00Z");
    expect(updatedAt({ publishedAt: D("2026-10-22T00:00:00Z"), siteUpdatedAt: D("2026-10-26T00:00:00Z"), firstSeenAt })).toBeNull();
    expect(updatedAt({ publishedAt: D("2026-10-22T00:00:00Z"), siteUpdatedAt: D("2026-12-08T00:00:00Z"), firstSeenAt })).toEqual(D("2026-12-08T00:00:00Z"));
    expect(updatedAt({ publishedAt: D("2026-12-07T10:00:00Z"), siteUpdatedAt: D("2026-12-07T12:00:00Z"), firstSeenAt })).toBeNull();
    expect(updatedAt({ publishedAt: null, siteUpdatedAt: null, firstSeenAt })).toBeNull();
  });
  it("Bağlantılar tamam: hepsi uygulandıysa; planlı bağlantı yoksa null", () => {
    expect(linksComplete([])).toBeNull();
    expect(linksComplete([{ appliedAt: D("2026-12-01") }, { appliedAt: null }])).toBe(false);
    expect(linksComplete([{ appliedAt: D("2026-12-01") }])).toBe(true);
  });
});

describe("içerik fırsatları", () => {
  const now = D("2026-12-10T00:00:00Z");
  const base = { isGuide: true, impressions: 500, prevImpressions: 500, position: 5, lastUpdate: D("2026-11-01") };
  it("gösterim düşüşü eşiği", () => {
    expect(opportunityReasons({ ...base, impressions: 350 }, now)).toEqual(["DROP"]);
    expect(opportunityReasons({ ...base, impressions: 351 }, now)).toEqual([]);
    expect(opportunityReasons({ ...base, impressions: 10, prevImpressions: 99 }, now)).toEqual([]);
  });
  it("ilk sayfaya yakın 11–20 ve en az 50 gösterim", () => {
    expect(opportunityReasons({ ...base, position: 12.3 }, now)).toEqual(["NEAR_FIRST_PAGE"]);
    expect(opportunityReasons({ ...base, position: 12.3, impressions: 40, prevImpressions: 40 }, now)).toEqual([]);
    expect(opportunityReasons({ ...base, position: 21 }, now)).toEqual([]);
  });
  it("eski rehber yalnız rehberde; GSC yoksa yalnız bu kural", () => {
    const old = { ...base, impressions: null, prevImpressions: null, position: null, lastUpdate: D("2025-11-01") };
    expect(opportunityReasons(old, now)).toEqual(["STALE"]);
    expect(opportunityReasons({ ...old, isGuide: false }, now)).toEqual([]);
  });
});

describe("dış yayın ayrıştırma", () => {
  it("site adresine çevirme: www, şema, utm ve sondaki eğik çizgi yok sayılır", () => {
    expect(toSiteUrl("http://bifiresomine.com/somine-modelleri/?utm_source=blog&x=1#a", "https://ornek.blogspot.com/p", SITE)).toBe(`${SITE}/somine-modelleri?x=1`);
    expect(toSiteUrl("/yol", SITE, SITE)).toBe(`${SITE}/yol`);
    expect(toSiteUrl("https://baska.com/x", SITE, SITE)).toBeNull();
    expect(toSiteUrl("mailto:a@b.c", SITE, SITE)).toBeNull();
  });
  it("bağlantı, rel, noindex ve canonical çıkarılır; takip edilen bağlantı öncelikli", () => {
    const html = `<html><head><meta name="robots" content="noindex,follow"><link rel="canonical" href="/asil"></head><body>
      <a href="https://www.bifiresomine.com/somine-rehberi/baca" rel="nofollow ugc">baca rehberi</a>
      <a href="https://bifiresomine.com/somine-rehberi/baca/">Baca çekişi</a>
      <a href="https://www.bifiresomine.com/urun/elektrikli-somine" rel="sponsored noopener"><img alt="Elektrikli"></a>
      <a href="https://baska.com">dış</a></body></html>`;
    const r = parseExternalPage(html, "https://ornek.blogspot.com/2026/12/yazi.html", SITE);
    expect(r.noindex).toBe(true);
    expect(r.canonical).toBe("https://ornek.blogspot.com/asil");
    expect(r.links.size).toBe(2);
    expect(r.links.get(`${SITE}/somine-rehberi/baca`)).toEqual({ anchor: "Baca çekişi", rel: null });
    expect(r.links.get(`${SITE}/urun/elektrikli-somine`)).toEqual({ anchor: "Elektrikli", rel: "sponsored" });
  });
  it("X-Robots-Tag başlığı da noindex sayılır", () => {
    expect(parseExternalPage("<p>x</p>", "https://a.com", SITE, "noindex").noindex).toBe(true);
  });
  it("platform tahmini", () => {
    expect(guessPlatform("https://bifire.blogspot.com/x")).toBe("BLOGGER");
    expect(guessPlatform("https://medium.com/@bifire/x")).toBe("MEDIUM");
    expect(guessPlatform("https://bifire.substack.com/p/x")).toBe("SUBSTACK");
    expect(guessPlatform("https://bifire.tumblr.com/post/1")).toBe("TUMBLR");
    expect(guessPlatform("https://bifire.wordpress.com/2026/x")).toBe("WORDPRESS");
    expect(guessPlatform("https://bifire.com.tr")).toBe("OTHER");
  });
  it("hedef satırları: site dışı satır reddedilir, metin isteğe bağlı", () => {
    const m = parseTargetLines("/a | A metni\nhttps://bifiresomine.com/b/\n\n", SITE);
    expect([...m]).toEqual([
      [`${SITE}/a`, "A metni"],
      [`${SITE}/b`, null],
    ]);
    expect(() => parseTargetLines("https://baska.com/x", SITE)).toThrow(/Bifire adresi değil/);
  });
});

describe("dış yayın kontrolü", () => {
  const now = D("2026-12-10T06:30:00Z");
  const row = (o: Partial<{ id: string; targetUrl: string; expected: boolean; status: "UNCHECKED" | "FOUND" | "MISSING"; firstFoundAt: Date | null; missingSince: Date | null }>) => ({
    id: "l1",
    targetUrl: `${SITE}/a`,
    expected: true,
    status: "UNCHECKED" as const,
    firstFoundAt: null,
    missingSince: null,
    ...o,
  });
  const parsed = (links: [string, { anchor: string | null; rel: string | null }][]) => ({ noindex: false, canonical: null, links: new Map(links) });

  it("Var'dan Yok'a düşen bağlantı kayıp sayılır; ilk kontrolde Yok kayıp değildir", () => {
    const { changes } = planLinkChanges([row({ status: "FOUND", firstFoundAt: D("2026-11-01") }), row({ id: "l2", targetUrl: `${SITE}/b` })], parsed([]), now);
    expect(changes).toMatchObject([
      { id: "l1", lost: true, data: { status: "MISSING", missingSince: now } },
      { id: "l2", lost: false, data: { status: "MISSING" } },
    ]);
  });
  it("geri gelen bağlantı bulundu sayılır, ilk görülme korunur; keşfedilen yeni bağlantı eklenir", () => {
    const first = D("2026-11-01");
    const r = planLinkChanges([row({ status: "MISSING", firstFoundAt: first, missingSince: D("2026-12-03") })], parsed([[`${SITE}/a`, { anchor: "A", rel: null }], [`${SITE}/yeni`, { anchor: "Y", rel: "nofollow" }]]), now);
    expect(r.changes[0]).toMatchObject({ found: true, data: { status: "FOUND", firstFoundAt: first, missingSince: null } });
    expect(r.discovered).toEqual([{ targetUrl: `${SITE}/yeni`, anchor: "Y", rel: "nofollow" }]);
  });
  it("artık görülmeyen keşfedilen bağlantı silinir (uyarı yok)", () => {
    const { changes } = planLinkChanges([row({ expected: false, status: "FOUND" })], parsed([]), now);
    expect(changes).toEqual([{ id: "l1", remove: true }]);
  });

  it("özel adresler", () => {
    for (const ip of ["127.0.0.1", "10.2.3.4", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "142.250.1.1", "2606:4700::1111"]) expect(isPrivateAddress(ip)).toBe(false);
  });
  it("özel ağa ve yönlendirmeyle özel ağa istek atılmaz", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://internal.example/x" } }));
    const resolve = async (h: string) => (h === "internal.example" ? ["10.0.0.5"] : ["93.184.216.34"]);
    const r = await fetchExternal("https://ornek.com/yazi", { fetchImpl: fetchImpl as unknown as typeof fetch, resolve });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ html: null, status: 0, error: "Özel ağ adresi kontrol edilmez." });
    const r2 = await fetchExternal("http://127.0.0.1/", { fetchImpl: fetchImpl as unknown as typeof fetch, resolve });
    expect(r2.error).toBe("Özel ağ adresi kontrol edilmez.");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("HTML dışı ya da hatalı yanıtta sayfa okunmadı sayılır", async () => {
    const resolve = async () => ["93.184.216.34"];
    const r = await fetchExternal("https://ornek.com/y", { fetchImpl: (async () => new Response("x", { status: 403, headers: { "content-type": "text/html" } })) as unknown as typeof fetch, resolve });
    expect(r).toMatchObject({ html: null, status: 403, error: "HTTP 403" });
    const ok = await fetchExternal("https://ornek.com/y", { fetchImpl: (async () => new Response("<a href='https://bifiresomine.com/a'>a</a>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })) as unknown as typeof fetch, resolve });
    expect(ok.html).toContain("bifiresomine");
  });
});
