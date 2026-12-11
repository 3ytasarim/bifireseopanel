"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { audit } from "@/lib/audit";
import { failure, fieldErrors, type ActionState } from "@/lib/action";
import { assertAdmin } from "@/lib/auth/guard";
import { getProject } from "@/lib/project";
import { putSetting } from "@/lib/settings";

/** GA4'te dönüşüm sayılacak olaylar: listeden işaretlenenler + elle yazılanlar (virgülle). */
export async function saveConversions(_: ActionState, fd: FormData): Promise<ActionState> {
  const picked = fd.getAll("events").map(String);
  const typed = String(fd.get("extra") ?? "")
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
  const events = [...new Set([...picked, ...typed])];
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    try {
      await putSetting(project.id, "conversions", { events }, actor.id);
    } catch (e) {
      if (e instanceof z.ZodError) return { ok: false, message: "En fazla 20 olay, her biri en fazla 100 karakter.", errors: fieldErrors(e), values: { extra: typed.join(", ") } };
      throw e;
    }
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "conversions", after: { events } });
    revalidatePath("/kaynaklar", "layout");
    revalidatePath("/");
    return { ok: true, message: events.length ? `${events.length} olay dönüşüm olarak sayılacak.` : "Seçim kaldırıldı: raporlar GA4 temel etkinliği “doğrulanmamış” olarak gösterir." };
  } catch (e) {
    return failure(e);
  }
}
