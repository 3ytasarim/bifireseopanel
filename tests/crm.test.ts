import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bySource, crmOrigin, crmRange, istanbulDay, isWebsiteSource, mergeRows, normalizePath, sourceLabel } from "@/lib/crm/core";
import { CrmError, fetchCrmSummary } from "@/lib/providers/crm";
import { leadPagesSection, leadsSection, type LeadsBlock } from "@/lib/reports/crm-sections";

describe("CRM çekirdek", () => {
  it("İstanbul günü ve 35 günlük pencere", () => {
    expect(istanbulDay(new Date("2026-12-05T22:30:00Z"))).toBe("2026-12-06");
    expect(istanbulDay(new Date("2026-12-05T20:59:00Z"))).toBe("2026-12-05");
    expect(crmRange(new Date("2026-12-06T05:00:00Z"))).toEqual({ from: "2026-11-02", to: "2026-12-06" });
    expect(crmRange(new Date("2026-12-06T05:00:00Z"), 7)).toEqual({ from: "2026-11-30", to: "2026-12-06" });
  });

  it("yol sadeleştirme", () => {
    expect(normalizePath("/somine/")).toBe("/somine");
    expect(normalizePath("/a?b=1#c")).toBe("/a");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("")).toBe("");
    expect(normalizePath("somine")).toBe("");
  });

  it("satırları birleştirir, sıfırları atar", () => {
    const rows = mergeRows([
      { day: "2026-12-01", source: "WEBSITE_QUOTE", formType: "Quote", path: "/teklif/", count: 1 },
      { day: "2026-12-01", source: "WEBSITE_QUOTE", formType: "quote", path: "/teklif", count: 2 },
      { day: "2026-12-01", source: "PHONE", formType: "", path: "", count: 0 },
    ]);
    expect(rows).toEqual([{ day: "2026-12-01", source: "WEBSITE_QUOTE", formType: "quote", path: "/teklif", count: 3 }]);
  });

  it("kaynak etiketleri ve dağılım", () => {
    expect(isWebsiteSource("WEBSITE_CONTACT")).toBe(true);
    expect(isWebsiteSource("WHATSAPP")).toBe(false);
    expect(sourceLabel("WHATSAPP")).toBe("WhatsApp");
    expect(sourceLabel("YENI_KANAL")).toBe("YENI_KANAL");
    expect(bySource([{ source: "WHATSAPP", count: 2 }, { source: "WEBSITE_QUOTE", count: 5 }, { source: "WHATSAPP", count: 4 }])).toEqual([
      { source: "WHATSAPP", label: "WhatsApp", website: false, count: 6 },
      { source: "WEBSITE_QUOTE", label: "Site · teklif formu", website: true, count: 5 },
    ]);
  });

  it("CRM adresi: https zorunlu, yerelde http", () => {
    expect(crmOrigin("https://crm.ornek.com/panel?x=1", "production")).toBe("https://crm.ornek.com");
    expect(crmOrigin("http://crm.ornek.com", "development")).toBeNull();
    expect(crmOrigin("http://localhost:3720", "development")).toBe("http://localhost:3720");
    expect(crmOrigin("http://localhost:3720", "production")).toBeNull();
    expect(crmOrigin("ftp://localhost", "development")).toBeNull();
    expect(crmOrigin("bozuk", "development")).toBeNull();
    expect(crmOrigin(null, "development")).toBeNull();
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const secret = "s".repeat(40);
const ok = { version: 1, from: "2026-11-30", to: "2026-12-06", timezone: "Europe/Istanbul", generatedAt: "2026-12-06T05:00:00Z", totals: { leads: 3 }, rows: [{ day: "2026-12-01", source: "WEBSITE_QUOTE", formType: "quote", path: "/teklif", count: 3 }] };

describe("CRM istemcisi", () => {
  it("CRM'in beklediği biçimde imzalar ve yanıtı okur", async () => {
    let url = "";
    let headers: Record<string, string> = {};
    const f = (async (u: string, init: RequestInit) => {
      url = u;
      headers = init.headers as Record<string, string>;
      return json(ok);
    }) as unknown as typeof fetch;
    const r = await fetchCrmSummary("https://crm.ornek.com", secret, { from: "2026-11-30", to: "2026-12-06" }, { fetchImpl: f });
    expect(url).toBe("https://crm.ornek.com/api/v1/seo/summary?from=2026-11-30&to=2026-12-06");
    // CRM tarafı: computeSignature(secret, ts, nonce, "GET " + yol+sorgu)
    const expected = "v1=" + createHmac("sha256", secret).update(`${headers["X-Bifire-Timestamp"]}.${headers["X-Bifire-Nonce"]}.GET /api/v1/seo/summary?from=2026-11-30&to=2026-12-06`).digest("hex");
    expect(headers["X-Bifire-Signature"]).toBe(expected);
    expect(headers["X-Bifire-Nonce"]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(r.totals.leads).toBe(3);
    expect(r.rows[0].path).toBe("/teklif");
  });

  it("hata kodlarını açıklar", async () => {
    const at = (status: number) => fetchCrmSummary("https://x", secret, { from: "2026-12-01", to: "2026-12-02" }, { fetchImpl: (async () => json({ error: {} }, status)) as unknown as typeof fetch });
    await expect(at(404)).rejects.toMatchObject({ code: "disabled" });
    await expect(at(503)).rejects.toMatchObject({ code: "disabled" });
    await expect(at(401)).rejects.toMatchObject({ code: "auth" });
    await expect(at(500)).rejects.toMatchObject({ code: "http" });
    const bad = fetchCrmSummary("https://x", secret, { from: "2026-12-01", to: "2026-12-02" }, { fetchImpl: (async () => json({ version: 2 })) as unknown as typeof fetch });
    await expect(bad).rejects.toBeInstanceOf(CrmError);
    const down = fetchCrmSummary("https://x", secret, { from: "2026-12-01", to: "2026-12-02" }, { fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
    await expect(down).rejects.toMatchObject({ code: "network" });
  });
});

describe("rapor bölümleri", () => {
  const block: LeadsBlock = {
    state: "ok",
    syncedAt: "2026-12-06T04:50:00Z",
    all: 10,
    website: 6,
    sources: [{ label: "Site · teklif formu", website: true, count: 6 }, { label: "WhatsApp", website: false, count: 4 }],
    byType: [{ type: "Ürün", leads: 4, clicks: 200 }, { type: "Sayfa bilinmiyor", leads: 2, clicks: null }],
    topPages: [{ path: "/urun/a", title: "Ürün A", type: "Ürün", leads: 4 }],
  };
  it("aylık: KPI + tür tablosu", () => {
    const s = leadsSection(block, "Bu ay");
    expect(s?.blocks[0]).toMatchObject({ kind: "kpis", items: [{ value: "6" }, { value: "10", sub: "%60 siteden" }, { value: "3", sub: "200 tıklama" }] });
    expect(s?.blocks[1]).toMatchObject({ kind: "table", rows: [["Ürün", "4", "200", "2"], ["Sayfa bilinmiyor", "2", "—", "—"]] });
    expect(leadsSection({ state: "none", note: "yok" })?.blocks[0]).toEqual({ kind: "box", text: "yok" });
    expect(leadsSection(undefined)).toBeNull();
  });
  it("genel analiz: sayfa tablosu", () => {
    expect(leadPagesSection(block)?.blocks[0]).toMatchObject({ kind: "table", rows: [["Ürün A (/urun/a)", "Ürün", "4"]] });
    expect(leadPagesSection(undefined)).toBeNull();
  });
});
