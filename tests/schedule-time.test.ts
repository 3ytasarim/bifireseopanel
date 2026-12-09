import { describe, expect, it } from "vitest";
import { describeSchedule, nextRunAt } from "@/lib/jobs/schedule-time";

// İstanbul = UTC+3. "2026-12-07T05:00:00Z" = Pazartesi 08:00 İstanbul.
const iso = (d: Date) => d.toISOString();

describe("nextRunAt", () => {
  it("günlük: bugünkü saat geçmediyse bugün, geçtiyse yarın", () => {
    const spec = { kind: "DAILY" as const, hour: 6, minute: 0 };
    expect(iso(nextRunAt(spec, new Date("2026-12-05T02:00:00Z")))).toBe("2026-12-05T03:00:00.000Z"); // 05:00 → 06:00
    expect(iso(nextRunAt(spec, new Date("2026-12-05T03:00:00Z")))).toBe("2026-12-06T03:00:00.000Z"); // tam 06:00 → ertesi gün
  });

  it("günlük: UTC gece yarısını geçen İstanbul saatinde doğru gün", () => {
    // UTC 22:30 = İstanbul 01:30 (ertesi gün). 03:30 hedefi aynı İstanbul günü 03:30 = UTC 00:30.
    const r = nextRunAt({ kind: "DAILY", hour: 3, minute: 30 }, new Date("2026-12-05T22:30:00Z"));
    expect(iso(r)).toBe("2026-12-06T00:30:00.000Z");
  });

  it("haftalık: pazartesi 08:00", () => {
    const spec = { kind: "WEEKLY" as const, weekday: 1, hour: 8, minute: 0 };
    // Cumartesi 2026-12-05 → Pazartesi 2026-12-07 08:00 İstanbul
    expect(iso(nextRunAt(spec, new Date("2026-12-05T10:00:00Z")))).toBe("2026-12-07T05:00:00.000Z");
    // Pazartesi tam 08:00'da → bir sonraki pazartesi
    expect(iso(nextRunAt(spec, new Date("2026-12-07T05:00:00Z")))).toBe("2026-12-14T05:00:00.000Z");
    // Pazartesi 07:59 → aynı gün
    expect(iso(nextRunAt(spec, new Date("2026-12-07T04:59:00Z")))).toBe("2026-12-07T05:00:00.000Z");
  });

  it("aylık: ayın 1'i ve kısa ay düzeltmesi", () => {
    expect(iso(nextRunAt({ kind: "MONTHLY", dayOfMonth: 1, hour: 8, minute: 0 }, new Date("2026-12-05T00:00:00Z")))).toBe("2027-01-01T05:00:00.000Z");
    // 31 seçildi, şubatta son gün (28)
    expect(iso(nextRunAt({ kind: "MONTHLY", dayOfMonth: 31, hour: 8, minute: 0 }, new Date("2027-02-01T00:00:00Z")))).toBe("2027-02-28T05:00:00.000Z");
  });

  it("aralık: dakika ekler", () => {
    expect(iso(nextRunAt({ kind: "INTERVAL", intervalMinutes: 90 }, new Date("2026-12-05T00:00:00Z")))).toBe("2026-12-05T01:30:00.000Z");
  });
});

describe("describeSchedule", () => {
  it("okunur açıklama", () => {
    expect(describeSchedule({ kind: "WEEKLY", weekday: 1, hour: 8, minute: 0 })).toBe("Her pazartesi 08:00");
    expect(describeSchedule({ kind: "DAILY", hour: 6, minute: 15 })).toBe("Her gün 06:15");
    expect(describeSchedule({ kind: "MONTHLY", dayOfMonth: 1, hour: 8, minute: 0 })).toBe("Her ayın 1. günü 08:00");
    expect(describeSchedule({ kind: "INTERVAL", intervalMinutes: 120 })).toBe("Her 2 saatte bir");
  });
});
