import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { adminMfaRequired } from "@/lib/env";
import { getCurrentUser, type SessionUser } from "./session";
import { ForbiddenError } from "./permissions";

export type Actor = SessionUser;

/**
 * Oturum açmış aktif kullanıcı. Yoksa girişe yönlendirir.
 * 2FA zorunluysa (production varsayılanı) kurmamış yönetici yalnız 2FA kurulum ekranına girebilir.
 */
export const requireActor = cache(async (opts: { allowMissingMfa?: boolean } = {}): Promise<Actor> => {
  const user = await getCurrentUser();
  if (!user) redirect("/giris");
  if (!opts.allowMissingMfa && user.role === "ADMIN" && !user.mfaEnabled && adminMfaRequired()) redirect("/ayarlar/hesabim?2fa=zorunlu");
  return user;
});

/** Sayfa düzeyinde: yönetici değilse yetkisiz sayfasına. */
export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (actor.role !== "ADMIN") redirect("/yetkisiz");
  return actor;
}

/** Server action için: yönlendirme yerine hata fırlatır. */
export async function assertAdmin(): Promise<Actor> {
  const user = await getCurrentUser();
  if (!user) throw new ForbiddenError("Oturumunuz sona erdi. Lütfen yeniden giriş yapın.");
  if (user.role !== "ADMIN") throw new ForbiddenError();
  if (!user.mfaEnabled && adminMfaRequired()) throw new ForbiddenError("Bu işlem için önce iki adımlı doğrulamayı açın.");
  return user;
}
