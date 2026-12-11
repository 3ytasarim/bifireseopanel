import type { IntegrationStatus, JobStatus } from "@prisma/client";
import type { Tone } from "@/components/ui/primitives";

/** API Control Center durum etiketleri (saf modül: test ve görünüm ortak). */
export type ConnState = "active" | "passive" | "error" | "auth" | "unconfigured";
export const CONN_STATE: Record<ConnState, [string, Tone]> = {
  active: ["Aktif", "success"],
  passive: ["Pasif", "neutral"],
  error: ["Hata", "danger"],
  auth: ["Yetki sorunu", "danger"],
  unconfigured: ["Yapılandırılmadı", "warning"],
};

export const JOB_STATUS: Record<JobStatus, [string, Tone]> = {
  PENDING: ["Sırada", "info"],
  PROCESSING: ["Çalışıyor", "info"],
  RETRY: ["Tekrar denenecek", "warning"],
  SUCCESS: ["Başarılı", "success"],
  DEAD_LETTER: ["Başarısız", "danger"],
  VERIFY_PENDING: ["Doğrulama bekliyor", "warning"],
  SKIPPED: ["Atlandı", "neutral"],
};

const AUTH_RE = /401|403|yetki|izin|unauthori[sz]ed|forbidden|permission|invalid[_ ]grant|anahtar(ı)? geçersiz|kimlik/i;

export function connState(status: IntegrationStatus | undefined, lastError: string | null | undefined): ConnState {
  if (!status || status === "NOT_CONFIGURED") return "unconfigured";
  if (status === "PAUSED") return "passive";
  if (status === "ERROR") return lastError && AUTH_RE.test(lastError) ? "auth" : "error";
  return "active";
}

