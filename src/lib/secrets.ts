import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { decrypt, encrypt } from "@/lib/crypto";

/**
 * Şifreli sır deposu. Değerler AES-256-GCM ile şifrelenir (anahtar: DATA_ENCRYPTION_KEY).
 * Düz metin yalnız sunucu belleğinde, kullanıldığı an çözülür; tarayıcıya, loglara veya denetim kaydına yazılmaz.
 */
export function hintFor(value: string) {
  return value.length >= 12 ? `…${value.slice(-4)}` : null;
}

export async function setSecret(projectId: string, key: string, value: string, updatedById: string | null) {
  const valueEnc = encrypt(value, env().DATA_ENCRYPTION_KEY);
  const hint = hintFor(value);
  await prisma.secret.upsert({
    where: { projectId_key: { projectId, key } },
    create: { projectId, key, valueEnc, hint, updatedById },
    update: { valueEnc, hint, updatedById },
  });
}

export async function getSecret(projectId: string, key: string): Promise<string | null> {
  const row = await prisma.secret.findUnique({ where: { projectId_key: { projectId, key } }, select: { valueEnc: true } });
  return row ? decrypt(row.valueEnc, env().DATA_ENCRYPTION_KEY) : null;
}

export async function deleteSecrets(projectId: string, keys: string[]) {
  await prisma.secret.deleteMany({ where: { projectId, key: { in: keys } } });
}

/** Arayüz için: hangi sırlar kayıtlı (değer olmadan). */
export async function listSecretMeta(projectId: string) {
  return prisma.secret.findMany({ where: { projectId }, select: { key: true, hint: true, updatedAt: true } });
}
