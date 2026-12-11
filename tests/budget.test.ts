import { describe, expect, it } from "vitest";
import { budgetDecision, crossedThresholds, fingerprint, monthKey, remainingReserved, usedPercent } from "@/lib/budget";
import { resolveSetting } from "@/lib/settings-schema";
import { connState } from "@/lib/services/control-center-state";

const zero = { spentUsd: 0, reservedUsd: 0 };

describe("aylık bütçe kararı", () => {
  it("sınır 0 ise her zaman izin verir", () => {
    expect(budgetDecision(50, { spentUsd: 100, reservedUsd: 10 }, zero, { monthlyUsd: 0, familyUsd: 0 }, "SERP API").ok).toBe(true);
  });

  it("ayrılan tutarı da hesaba katar", () => {
    const d = budgetDecision(1, { spentUsd: 8, reservedUsd: 1.5 }, zero, { monthlyUsd: 10, familyUsd: 0 }, "SERP API");
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.scope).toBe("monthly");
    expect(budgetDecision(0.5, { spentUsd: 8, reservedUsd: 1.5 }, zero, { monthlyUsd: 10, familyUsd: 0 }, "SERP API").ok).toBe(true);
  });

  it("aile tavanı genel tavandan önce reddeder", () => {
    const d = budgetDecision(2, { spentUsd: 1, reservedUsd: 0 }, { spentUsd: 1, reservedUsd: 0 }, { monthlyUsd: 100, familyUsd: 2.5 }, "Backlinks API");
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.scope).toBe("family");
      expect(d.reason).toContain("Backlinks API");
    }
  });
});

describe("eşikler", () => {
  it("geçilen eşikleri sırayla döner", () => {
    expect(crossedThresholds(6.9, 10)).toEqual([]);
    expect(crossedThresholds(7, 10)).toEqual([70]);
    expect(crossedThresholds(9.5, 10)).toEqual([70, 80, 90]);
    expect(crossedThresholds(12, 10)).toEqual([70, 80, 90, 100]);
    expect(crossedThresholds(5, 0)).toEqual([]);
  });

  it("kullanım yüzdesi", () => {
    expect(usedPercent(2.5, 10)).toBe(25);
    expect(usedPercent(1, 0)).toBeNull();
  });
});

describe("rezervasyon ve parmak izi", () => {
  it("kalan ayrılan tutar eksiye düşmez", () => {
    expect(remainingReserved(1, 0.4)).toBeCloseTo(0.6);
    expect(remainingReserved(1, 1.3)).toBe(0);
  });

  it("parmak izi girdi sırasından bağımsız, girdi değişince değişir", () => {
    const a = fingerprint("serp", "standard", { keywords: ["b", "a"], devices: ["mobile", "desktop"], location: 2792 });
    const b = fingerprint("serp", "standard", { location: 2792, devices: ["desktop", "mobile"], keywords: ["a", "b"] });
    expect(a).toBe(b);
    expect(fingerprint("serp", "standard", { keywords: ["a"], devices: ["mobile", "desktop"], location: 2792 })).not.toBe(a);
    expect(fingerprint("serp", "live", { keywords: ["b", "a"], devices: ["mobile", "desktop"], location: 2792 })).not.toBe(a);
  });

  it("ay anahtarı İstanbul saatine göre", () => {
    expect(monthKey(new Date("2026-11-30T21:30:00Z"))).toBe("2026-12");
    expect(monthKey(new Date("2026-11-30T20:30:00Z"))).toBe("2026-11");
  });
});

describe("bütçe ayarı", () => {
  it("eksik aile alanları 0 olur, bozuk değer varsayılana düşer", () => {
    const v = resolveSetting("budget", { monthlyUsd: 25, families: { serp: 10 } });
    expect(v.monthlyUsd).toBe(25);
    expect(v.families.serp).toBe(10);
    expect(v.families.backlinks).toBe(0);
    expect(resolveSetting("budget", { monthlyUsd: -5 }).monthlyUsd).toBe(0);
  });
});

describe("bağlantı durumu", () => {
  it("yetki hatasını ayırır", () => {
    expect(connState(undefined, null)).toBe("unconfigured");
    expect(connState("NOT_CONFIGURED", null)).toBe("unconfigured");
    expect(connState("PAUSED", null)).toBe("passive");
    expect(connState("ERROR", "HTTP 403 Forbidden")).toBe("auth");
    expect(connState("ERROR", "Zaman aşımı")).toBe("error");
    expect(connState("OK", null)).toBe("active");
  });
});

describe("belirsiz ödeme (zaman aşımı)", () => {
  const creds = { login: "x", password: "y" };
  const boom: typeof fetch = async () => {
    throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
  };
  it("ücretli POST yanıtsız kalırsa belirsiz işaretlenir, ücretsiz GET işaretlenmez", async () => {
    const { call } = await import("@/lib/providers/dataforseo-serp");
    const { DataForSeoError } = await import("@/lib/providers/dataforseo");
    const paid = await call(creds, "POST", "/v3/backlinks/summary/live", [{}], { fetchImpl: boom }).catch((e) => e);
    expect(paid).toBeInstanceOf(DataForSeoError);
    expect(paid.uncertain).toBe(true);
    const free = await call(creds, "GET", "/v3/serp/google/organic/tasks_ready", undefined, { fetchImpl: boom }).catch((e) => e);
    expect(free.uncertain).toBe(false);
  });
});
