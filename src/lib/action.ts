import { unstable_rethrow } from "next/navigation";
import { z } from "@/lib/zod";

/** Server action'ların tek tip dönüşü. Alan hataları formda ilgili alanın altında gösterilir. */
export type ActionState = {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** Yalnızca bir kez gösterilecek değer (ör. davet bağlantısı). */
  reveal?: string;
  /**
   * Doğrulama hatasında gönderilen (gizli olmayan) değerler. React 19 form eylemden sonra sıfırlandığı için
   * formlar defaultValue'yu buradan alır; böylece kullanıcı yazdığını kaybetmez. Şifre/sır alanları asla konmaz.
   */
  values?: Record<string, string>;
};

export const initialState: ActionState = {};

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    out[key] ??= issue.message;
  }
  return out;
}

export function formObject(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}

/** Bilinen iş kuralı hatalarını kullanıcıya göster, beklenmeyenleri gizleyip logla. */
export function failure(e: unknown): ActionState {
  // Next'in yönlendirme/404 sinyalleri hata değildir (ör. 2FA'sız yönetici Hesabım'a yönlenir): olduğu gibi geçer.
  unstable_rethrow(e);
  if (e instanceof Error && (e.name === "ForbiddenError" || e.name === "RuleError")) return { ok: false, message: e.message };
  console.error("[action]", e);
  return { ok: false, message: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin." };
}
