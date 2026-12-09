import { describe, expect, it } from "vitest";
import { balanceSchema, resolveSetting, SETTING_DEFS } from "@/lib/settings-schema";

describe("ayar şeması", () => {
  it("kayıt yoksa varsayılanlar: Türkiye / Türkçe / mobil+masaüstü / İstanbul", () => {
    const m = resolveSetting("measurement", undefined);
    expect(m.locationCode).toBe(2792);
    expect(m.languageCode).toBe("tr");
    expect(m.devices).toEqual(["mobile", "desktop"]);
    expect(m.mapsLabel).toBe("İstanbul");
  });

  it("eksik alan varsayılanla tamamlanır, bozuk kayıt varsayılana düşer", () => {
    expect(resolveSetting("balance", { warnBelowUsd: 20 }).warnBelowUsd).toBe(20);
    expect(resolveSetting("balance", { warnBelowUsd: 20 }).pausePaidBelowUsd).toBe(2);
    expect(resolveSetting("balance", { warnBelowUsd: "abc" })).toEqual(SETTING_DEFS.balance.defaults);
  });

  it("duraklatma eşiği uyarı eşiğinden büyük olamaz", () => {
    const r = balanceSchema.safeParse({ warnBelowUsd: 5, pausePaidBelowUsd: 8, maxCostPerRunUsd: 3 });
    expect(r.success).toBe(false);
  });

  it("formdan gelen metin sayıya çevrilir", () => {
    const r = balanceSchema.parse({ warnBelowUsd: "10", pausePaidBelowUsd: "2.5", maxCostPerRunUsd: "3" });
    expect(r.pausePaidBelowUsd).toBe(2.5);
  });

  it("en az bir cihaz zorunlu", () => {
    const r = SETTING_DEFS.measurement.schema.safeParse({ ...SETTING_DEFS.measurement.defaults, devices: [] });
    expect(r.success).toBe(false);
  });
});
