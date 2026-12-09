import { describe, expect, it } from "vitest";
import { balanceState, exceedsRunCap, paidAllowed, runwayDays } from "@/lib/balance";

describe("bakiye durumu", () => {
  it("eşiklere göre durum", () => {
    expect(balanceState(null, 10, 2)).toBe("unknown");
    expect(balanceState(50, 10, 2)).toBe("ok");
    expect(balanceState(9.99, 10, 2)).toBe("warn");
    expect(balanceState(1.5, 10, 2)).toBe("paused");
    expect(balanceState(2, 10, 2)).toBe("warn"); // eşiğe eşit = duraklatılmaz
  });

  it("ücretli iş izni: bakiye bilinmiyorsa çalışmaz", () => {
    expect(paidAllowed(null, 2)).toBe(false);
    expect(paidAllowed(1.99, 2)).toBe(false);
    expect(paidAllowed(2, 2)).toBe(true);
  });

  it("kalan gün: en az 7 günlük kayıt gerekir", () => {
    expect(runwayDays(40, 10, 3)).toBeNull();
    expect(runwayDays(40, 0, 30)).toBeNull();
    expect(runwayDays(null, 10, 30)).toBeNull();
    expect(runwayDays(0, 10, 30)).toBe(0);
    // 30 günde 10 USD → günde 0,333 → 40 USD ≈ 120 gün
    expect(runwayDays(40, 10, 30)).toBe(120);
    // 10 günlük kayıtta 5 USD → günde 0,5 → 40 USD = 80 gün
    expect(runwayDays(40, 5, 10)).toBe(80);
  });

  it("tek çalıştırma üst sınırı", () => {
    expect(exceedsRunCap(3.01, 3)).toBe(true);
    expect(exceedsRunCap(3, 3)).toBe(false);
  });
});
