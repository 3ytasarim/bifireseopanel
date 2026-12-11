import "server-only";
import { decrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { matchTotp } from "./totp";

/**
 * Kayıtlı 2FA anahtarıyla kodu doğrular ve adımı "kullanıldı" olarak işaretler. Güncelleme koşulludur
 * (mfaLastStep < adım): aynı kod iki istekte aynı anda gelse de yalnız biri kabul edilir.
 */
export async function consumeTotp(userId: string, code: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { mfaSecretEnc: true, mfaLastStep: true } });
  if (!user?.mfaSecretEnc) return false;
  const step = matchTotp(decrypt(user.mfaSecretEnc, env().DATA_ENCRYPTION_KEY), code, user.mfaLastStep);
  if (step === null) return false;
  const r = await prisma.user.updateMany({ where: { id: userId, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] }, data: { mfaLastStep: step } });
  return r.count === 1;
}

/**
 * Bekleyen (yeni) anahtarla kodu doğrular. Yeni anahtarın kodu hiç kullanılmamıştır; bu yüzden yenilemeyi başlatan
 * kodla aynı 30 sn içinde girilse de kabul edilir. Dönen `lastStep` onayda yazılır: bu adım ve öncesi girişte
 * yeniden kullanılamaz.
 */
export async function matchPendingTotp(userId: string, code: string): Promise<{ lastStep: number; secretEnc: string } | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { mfaPendingSecretEnc: true, mfaLastStep: true } });
  if (!user?.mfaPendingSecretEnc) return null;
  const step = matchTotp(decrypt(user.mfaPendingSecretEnc, env().DATA_ENCRYPTION_KEY), code);
  return step === null ? null : { lastStep: Math.max(step, user.mfaLastStep ?? step), secretEnc: user.mfaPendingSecretEnc };
}
