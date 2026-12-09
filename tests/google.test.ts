import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

const g = await import("@/lib/providers/google");
const { dateWindows, completedWeeks, landingPath, ymd } = await import("@/lib/services/google");
const { stageFor } = await import("@/lib/services/content-plan");
const { totals, change, inspectionLabel } = await import("@/lib/services/google-stats");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const saJson = JSON.stringify({ type: "service_account", client_email: "seo@proje.iam.gserviceaccount.com", private_key: pem, private_key_id: "k1", project_id: "proje" });

describe("hizmet hesabı anahtarı", () => {
  it("geçerli anahtar okunur", () => {
    expect(g.parseServiceAccount(saJson).client_email).toBe("seo@proje.iam.gserviceaccount.com");
  });
  it("JSON değil / yanlış tür / bozuk anahtar reddedilir", () => {
    expect(() => g.parseServiceAccount("{bozuk")).toThrow(/JSON/);
    expect(() => g.parseServiceAccount(JSON.stringify({ type: "authorized_user", client_email: "a@b.co", private_key: "x PRIVATE KEY" }))).toThrow(/hizmet hesabı/);
    expect(() => g.parseServiceAccount(JSON.stringify({ type: "service_account", client_email: "a@b.co", private_key: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----" }))).toThrow(/okunamadı/);
  });
  it("JWT RS256 imzası açık anahtarla doğrulanır, alanlar doğru", () => {
    const jwt = g.signJwt(g.parseServiceAccount(saJson), g.SCOPES, 1_700_000_000);
    const [h, c, sig] = jwt.split(".");
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(claims).toMatchObject({ iss: "seo@proje.iam.gserviceaccount.com", aud: "https://oauth2.googleapis.com/token", iat: 1_700_000_000, exp: 1_700_003_600 });
    expect(claims.scope).toContain("webmasters.readonly");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toMatchObject({ alg: "RS256", kid: "k1" });
  });
});

/** URL'ye göre yanıt veren sahte fetch; çağrıları kaydeder. */
function fakeFetch(handler: (url: string, body: unknown) => { status?: number; json: unknown }) {
  const calls: { url: string; body: unknown; auth: string | null }[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const raw = init?.body;
    const body = typeof raw === "string" ? (raw.startsWith("{") ? JSON.parse(raw) : raw) : raw instanceof URLSearchParams ? Object.fromEntries(raw) : undefined;
    calls.push({ url, body, auth: new Headers(init?.headers).get("authorization") });
    const r = handler(url, body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { f, calls };
}

describe("Google API çağrıları", () => {
  // Her testte farklı anahtar kimliği: belirteç önbelleği testler arasında karışmasın.
  const sa = (id: string) => ({ ...g.parseServiceAccount(saJson), private_key_id: id });

  it("belirteç alınır, önbelleğe alınır, Search Console 25.000 satırda sayfalanır", async () => {
    let page = 0;
    const { f, calls } = fakeFetch((url) => {
      if (url.includes("oauth2")) return { json: { access_token: "tok", expires_in: 3600 } };
      page++;
      const n = page === 1 ? 25_000 : 3;
      return { json: { rows: Array.from({ length: n }, (_, i) => ({ keys: ["2026-11-01", `https://www.bifiresomine.com/s${i}`], clicks: 1, impressions: 2, ctr: 0.5, position: 3 })) } };
    });
    const rows = await g.gscQuery(sa("t1"), "sc-domain:bifiresomine.com", { startDate: "2026-11-01", endDate: "2026-11-30", dimensions: ["date", "page"] }, { fetchImpl: f });
    expect(rows).toHaveLength(25_003);
    const api = calls.filter((c) => !c.url.includes("oauth2"));
    expect(api).toHaveLength(2);
    expect(api[0].url).toContain("sites/sc-domain%3Abifiresomine.com/searchAnalytics/query");
    expect(api[1].body).toMatchObject({ startRow: 25_000, rowLimit: 25_000, dataState: "final", type: "web" });
    expect(api[0].auth).toBe("Bearer tok");
    expect(calls.filter((c) => c.url.includes("oauth2"))).toHaveLength(1);
    expect((calls[0].body as Record<string, string>).grant_type).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
  });

  it("403 → erişim hatası (hizmet hesabı mülke eklenmemiş), 429 → kota", async () => {
    const mk = (status: number) => fakeFetch((url) => (url.includes("oauth2") ? { json: { access_token: "tok" } } : { status, json: { error: { message: "User does not have sufficient permission" } } })).f;
    await expect(g.listGscSites(sa("t2"), { fetchImpl: mk(403) })).rejects.toMatchObject({ code: "permission" });
    await expect(g.listGscSites(sa("t3"), { fetchImpl: mk(429) })).rejects.toMatchObject({ code: "quota" });
  });

  it("belirteç reddedilirse auth hatası", async () => {
    const { f } = fakeFetch(() => ({ status: 400, json: { error: "invalid_grant", error_description: "Invalid JWT Signature." } }));
    await expect(g.getAccessToken(sa("t4"), { fetchImpl: f })).rejects.toMatchObject({ code: "auth" });
  });

  it("URL Denetimi sonucu sadeleşir", async () => {
    const { f, calls } = fakeFetch((url) =>
      url.includes("oauth2")
        ? { json: { access_token: "tok" } }
        : { json: { inspectionResult: { indexStatusResult: { verdict: "PASS", coverageState: "Gönderildi ve dizine eklendi", lastCrawlTime: "2026-11-30T10:00:00Z", googleCanonical: "https://www.bifiresomine.com/a" } } } },
    );
    const r = await g.inspectUrl(sa("t5"), "sc-domain:bifiresomine.com", "https://www.bifiresomine.com/a", { fetchImpl: f });
    expect(r).toMatchObject({ verdict: "PASS", coverageState: "Gönderildi ve dizine eklendi", robotsTxtState: null });
    expect(r.lastCrawlTime?.toISOString()).toBe("2026-11-30T10:00:00.000Z");
    expect(calls.at(-1)?.body).toMatchObject({ inspectionUrl: "https://www.bifiresomine.com/a", siteUrl: "sc-domain:bifiresomine.com", languageCode: "tr-TR" });
  });

  it("GA4 raporu organik kanala süzülür ve sayıya çevrilir", async () => {
    const { f, calls } = fakeFetch((url) =>
      url.includes("oauth2") ? { json: { access_token: "tok" } } : { json: { rows: [{ dimensionValues: [{ value: "20261101" }, { value: "/somine-modelleri" }], metricValues: [{ value: "12" }, { value: "8" }, { value: "1.5" }] }] } },
    );
    const rows = await g.ga4OrganicReport(sa("t6"), "412345678", { startDate: "2026-11-01", endDate: "2026-11-30", dimensions: ["date", "landingPage"], metrics: ["sessions", "engagedSessions", "keyEvents"] }, { fetchImpl: f });
    expect(rows).toEqual([{ dims: ["20261101", "/somine-modelleri"], values: [12, 8, 1.5] }]);
    expect(calls.at(-1)?.url).toContain("properties/412345678:runReport");
    expect(calls.at(-1)?.body).toMatchObject({ dimensionFilter: { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { value: "Organic Search" } } } });
    expect(g.ga4Date("20261101")?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(g.ga4Date("(other)")).toBeNull();
  });
});

describe("PageSpeed yanıtı", () => {
  it("skorlar 0–100, saha verisi URL'den, yoksa site genelinden", () => {
    const base = {
      lighthouseResult: {
        categories: { performance: { score: 0.87 }, accessibility: { score: 1 }, "best-practices": { score: 0.96 }, seo: { score: 0.92 } },
        audits: { "largest-contentful-paint": { numericValue: 2512.4 }, "total-blocking-time": { numericValue: 130.2 }, "cumulative-layout-shift": { numericValue: 0.0123 } },
      },
    };
    const url = g.parsePsi({ ...base, loadingExperience: { overall_category: "AVERAGE", metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2900 }, INTERACTION_TO_NEXT_PAINT: { percentile: 180 }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5 } } } });
    expect(url).toMatchObject({ performance: 87, accessibility: 100, bestPractices: 96, seo: 92, labLcpMs: 2512, labTbtMs: 130, labCls: 0.012, fieldLcpMs: 2900, fieldInpMs: 180, fieldCls: 0.05, fieldCategory: "AVERAGE", fieldScope: "url" });
    const origin = g.parsePsi({ ...base, loadingExperience: { id: "x" }, originLoadingExperience: { overall_category: "FAST", metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 1800 } } } });
    expect(origin).toMatchObject({ fieldLcpMs: 1800, fieldInpMs: null, fieldScope: "origin" });
    expect(g.parsePsi({})).toMatchObject({ performance: null, fieldScope: null });
  });
});

describe("tarih ve yol yardımcıları", () => {
  it("aralık parçalara bölünür, uçlar dahil", () => {
    const w = dateWindows(new Date("2026-11-01"), new Date("2026-11-25"), 10);
    expect(w.map((x) => [ymd(x.start), ymd(x.end)])).toEqual([
      ["2026-11-01", "2026-11-10"],
      ["2026-11-11", "2026-11-20"],
      ["2026-11-21", "2026-11-25"],
    ]);
  });
  it("tamamlanmış pazartesi–pazar haftaları", () => {
    // 2026-12-03 perşembe → son tamam hafta 23–29 Kasım.
    expect(completedWeeks(new Date("2026-12-03"), 2).map(ymd)).toEqual(["2026-11-23", "2026-11-16"]);
    // 2026-11-29 pazar → o hafta tamam.
    expect(completedWeeks(new Date("2026-11-29"), 1).map(ymd)).toEqual(["2026-11-23"]);
  });
  it("GA4 açılış sayfası envanter yoluna", () => {
    expect(landingPath("/somine-modelleri/?gclid=x")).toBe("/somine-modelleri");
    expect(landingPath("/")).toBe("/");
    expect(landingPath("(not set)")).toBe("(not set)");
  });
});

describe("takvim aşaması Google sinyalleriyle", () => {
  it("indeks ve trafik", () => {
    expect(stageFor("PUBLISHED", "PUBLISHED", { indexed: true, traffic: false })).toBe("INDEXED");
    expect(stageFor("PUBLISHED", "PUBLISHED", { indexed: null, traffic: true })).toBe("TRAFFIC");
    expect(stageFor("INDEXED", "PUBLISHED", { indexed: false, traffic: false })).toBe("PUBLISHED");
    expect(stageFor("TRAFFIC", "PUBLISHED", { indexed: true, traffic: false })).toBe("INDEXED");
    expect(stageFor("TRAFFIC", "PUBLISHED", { indexed: null, traffic: null })).toBe("TRAFFIC");
    expect(stageFor("TRAFFIC", "DRAFT", { indexed: true, traffic: true })).toBe("WRITTEN");
  });
});

describe("özet hesapları", () => {
  it("CTR ve gösterim ağırlıklı konum", () => {
    expect(totals([{ clicks: 10, impressions: 100, position: 2 }, { clicks: 0, impressions: 300, position: 10 }])).toEqual({ clicks: 10, impressions: 400, ctr: 0.025, position: 8 });
    expect(totals([])).toEqual({ clicks: 0, impressions: 0, ctr: null, position: null });
    expect(change(120, 100)).toBeCloseTo(0.2);
    expect(change(5, 0)).toBeNull();
  });
  it("indeks durumu etiketi", () => {
    expect(inspectionLabel(null)[0]).toBe("Denetlenmedi");
    expect(inspectionLabel({ verdict: "PASS", coverageState: null })[0]).toBe("İndekste");
    expect(inspectionLabel({ verdict: "NEUTRAL", coverageState: "Tarandı - şu anda dizine eklenmiş değil" })[0]).toBe("İndekste değil");
  });
});
