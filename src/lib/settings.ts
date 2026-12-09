import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { resolveSetting, SETTING_DEFS, type SettingKey, type SettingValue } from "@/lib/settings-schema";

export async function getSetting<K extends SettingKey>(projectId: string, key: K): Promise<SettingValue<K>> {
  const row = await prisma.setting.findUnique({ where: { projectId_key: { projectId, key } } });
  return resolveSetting(key, row?.value);
}

/** Doğrulanmış değeri yazar. Geçersizse Zod hatası fırlatır (çağıran alan hatası olarak gösterir). */
export async function putSetting<K extends SettingKey>(projectId: string, key: K, value: unknown, updatedById: string | null) {
  const parsed = SETTING_DEFS[key].schema.parse(value) as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { projectId_key: { projectId, key } },
    create: { projectId, key, value: parsed, updatedById },
    update: { value: parsed, updatedById },
  });
  return parsed;
}
