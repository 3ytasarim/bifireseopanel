import { describe, expect, it } from "vitest";
import { leadPagesSection, leadsSection, type LeadsBlock } from "@/lib/reports/crm-sections";

// CRM entegrasyonu kapsam dışı (Faz 5); bölümler yalnız eskiden üretilmiş raporların aynen açılması için duruyor.
describe("eski raporlardaki CRM bölümleri", () => {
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
