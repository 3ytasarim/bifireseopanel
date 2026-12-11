import { describe, expect, it, vi } from "vitest";
import { conversionKpi } from "@/lib/reports/conversion";
import { resolveSetting } from "@/lib/settings-schema";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
const { segmentRows } = await import("@/lib/services/google");
const { countryName } = await import("@/lib/services/source-views");

describe("dönüşüm göstergesi", () => {
  const base = { keyEvents: 12, prevKeyEvents: 10 };
  it("eski rapor (alan yok) eski etiketle açılır", () => {
    expect(conversionKpi(base)).toEqual({ label: "Dönüşüm", value: 12, prev: 10, note: null });
  });
  it("seçim yoksa temel etkinlik, doğrulanmamış notuyla", () => {
    const k = conversionKpi({ ...base, verified: null });
    expect(k.label).toBe("GA4 temel etkinlik");
    expect(k.value).toBe(12);
    expect(k.note).toContain("Doğrulanmamış");
  });
  it("seçim varsa yalnız seçili olaylar", () => {
    const k = conversionKpi({ ...base, verified: { events: ["whatsapp_click", "phone_click"], count: 7, prevCount: 4 } });
    expect(k).toEqual({ label: "Doğrulanmış dönüşüm", value: 7, prev: 4, note: "Sayılan olaylar: whatsapp_click, phone_click" });
  });
  it("ayar: boş liste varsayılan, 20'den fazla olay geçersiz", () => {
    expect(resolveSetting("conversions", undefined).events).toEqual([]);
    expect(resolveSetting("conversions", { events: Array.from({ length: 21 }, (_, i) => `e${i}`) }).events).toEqual([]);
  });
});

describe("GSC kırılımı", () => {
  it("aynı anahtar/cihaz/ülke satırlarını birleştirir, konum gösterim ağırlıklı", () => {
    const w = new Date("2026-11-30");
    const rows = segmentRows("p", w, [
      { kind: "page", key: "https://x.com/a", device: "mobile", country: "TUR", clicks: 2, impressions: 10, position: 4 },
      { kind: "page", key: "https://x.com/a", device: "MOBILE", country: "tur", clicks: 1, impressions: 30, position: 8 },
      { kind: "query", key: "şömine", device: "DESKTOP", country: "deu", clicks: 1, impressions: 5, position: 3 },
    ]);
    expect(rows).toHaveLength(2);
    const a = rows.find((r) => r.kind === "page")!;
    expect(a).toMatchObject({ device: "MOBILE", country: "tur", clicks: 3, impressions: 40 });
    expect(a.position).toBeCloseTo(7);
  });
  it("ülke adı Türkçe, bilinmeyen kod büyük harf", () => {
    expect(countryName("tur")).toBe("Türkiye");
    expect(countryName("deu")).toBe("Almanya");
    expect(countryName("zzz")).toBe("Bilinmiyor");
    expect(countryName("abc")).toBe("ABC");
  });
});
