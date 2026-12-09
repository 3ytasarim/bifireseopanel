import type { ScheduleKind } from "@prisma/client";

/**
 * Zamanlayıcı saat hesabı (saf). Türkiye 2016'dan beri yaz saati uygulamıyor: Europe/Istanbul = sabit UTC+3.
 * Bu yüzden ayrı bir saat dilimi kütüphanesine gerek yok; ofset tek yerde tutulur.
 */
export const ISTANBUL_OFFSET_MIN = 180;

export type ScheduleSpec = {
  kind: ScheduleKind;
  intervalMinutes?: number | null;
  hour?: number | null;
  minute?: number | null;
  /** 1 = Pazartesi … 7 = Pazar */
  weekday?: number | null;
  dayOfMonth?: number | null;
};

/** UTC anını İstanbul "duvar saati" bileşenlerine çevirir. */
function toLocal(d: Date) {
  const l = new Date(d.getTime() + ISTANBUL_OFFSET_MIN * 60_000);
  return { y: l.getUTCFullYear(), m: l.getUTCMonth(), d: l.getUTCDate(), dow: ((l.getUTCDay() + 6) % 7) + 1 };
}

function fromLocal(y: number, m: number, d: number, hour: number, minute: number) {
  return new Date(Date.UTC(y, m, d, hour, minute) - ISTANBUL_OFFSET_MIN * 60_000);
}

/** `after` anından SONRAKİ ilk çalışma zamanı (UTC Date). */
export function nextRunAt(spec: ScheduleSpec, after: Date): Date {
  const hour = spec.hour ?? 0;
  const minute = spec.minute ?? 0;
  switch (spec.kind) {
    case "INTERVAL": {
      const mins = Math.max(1, spec.intervalMinutes ?? 60);
      return new Date(after.getTime() + mins * 60_000);
    }
    case "DAILY": {
      const { y, m, d } = toLocal(after);
      const today = fromLocal(y, m, d, hour, minute);
      return today > after ? today : fromLocal(y, m, d + 1, hour, minute);
    }
    case "WEEKLY": {
      const target = Math.min(7, Math.max(1, spec.weekday ?? 1));
      const { y, m, d, dow } = toLocal(after);
      let delta = (target - dow + 7) % 7;
      let at = fromLocal(y, m, d + delta, hour, minute);
      if (at <= after) {
        delta += 7;
        at = fromLocal(y, m, d + delta, hour, minute);
      }
      return at;
    }
    case "MONTHLY": {
      // 29–31 seçilirse kısa aylarda ayın son gününe çekilir.
      const want = Math.min(31, Math.max(1, spec.dayOfMonth ?? 1));
      const { y, m } = toLocal(after);
      for (let i = 0; i < 3; i++) {
        const lastDay = new Date(Date.UTC(y, m + i + 1, 0)).getUTCDate();
        const at = fromLocal(y, m + i, Math.min(want, lastDay), hour, minute);
        if (at > after) return at;
      }
      throw new Error("Aylık zamanlama hesaplanamadı");
    }
  }
}

const DAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Her pazartesi 08:00" gibi okunur açıklama. */
export function describeSchedule(spec: ScheduleSpec): string {
  const time = `${pad(spec.hour ?? 0)}:${pad(spec.minute ?? 0)}`;
  switch (spec.kind) {
    case "INTERVAL": {
      const mins = spec.intervalMinutes ?? 60;
      return mins % 60 === 0 ? `Her ${mins / 60} saatte bir` : `Her ${mins} dakikada bir`;
    }
    case "DAILY":
      return `Her gün ${time}`;
    case "WEEKLY":
      return `Her ${DAYS[Math.min(7, Math.max(1, spec.weekday ?? 1)) - 1].toLocaleLowerCase("tr-TR")} ${time}`;
    case "MONTHLY":
      return `Her ayın ${spec.dayOfMonth ?? 1}. günü ${time}`;
  }
}
