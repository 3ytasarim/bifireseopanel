"use server";

import { revalidatePath } from "next/cache";
import { failure, fieldErrors, formObject, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { RuleError } from "@/lib/errors";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { z } from "@/lib/zod";
import { confirmProfile, lookupProfile, removeProfile, requestGbpNow } from "@/lib/services/gbp";
import { DataForSeoNotConfigured, RunRefused } from "@/lib/services/serp";

async function guard(key: string, limit = 30) {
  const actor = await assertAdmin();
  const rl = await rateLimit(`gbp-${key}:${actor.id}`, limit, 3600);
  if (!rl.ok) throw new RuleError("Çok sık işlem yapıldı. Biraz sonra tekrar deneyin.");
  return { actor, project: await getProject() };
}

function refresh() {
  revalidatePath("/yerel", "layout");
}

const lookupSchema = z.object({
  target: z.string().trim().min(1, "Kimin profili olduğunu seçin."),
  query: z.string().trim().min(3, "İşletme adı + şehir, Haritalar bağlantısı, cid ya da place_id girin.").max(700),
});

/** Profil arar (ücretli, ~0,0054 USD) ve onaya sunar. */
export async function lookupGbpProfile(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard("lookup", 20);
    const p = lookupSchema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const competitorId = p.data.target === "own" ? null : p.data.target;
    const profile = await lookupProfile(project.id, { competitorId, query: p.data.query }, actor.id);
    await audit({ actorId: actor.id, action: "gbp_profile_found", entityType: "gbp_profile", entityId: profile.id, summary: `Bulunan: ${profile.title ?? "?"}` });
    refresh();
    return { ok: true, message: `Bulundu: ${profile.title}${profile.address ? ` — ${profile.address}` : ""}. Doğru işletmeyse aşağıdan onaylayın.` };
  } catch (e) {
    if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) return { ok: false, message: e.message, values };
    return { ...failure(e), values };
  }
}

export async function confirmGbpProfile(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("confirm");
    await confirmProfile(project.id, id);
    await audit({ actorId: actor.id, action: "gbp_profile_confirmed", entityType: "gbp_profile", entityId: id, summary: "Profil onaylandı" });
    refresh();
    return { ok: true, message: "Onaylandı. Her pazar 06:00'da güncellenir." };
  } catch (e) {
    return failure(e);
  }
}

export async function removeGbpProfile(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("remove");
    await removeProfile(project.id, id);
    await audit({ actorId: actor.id, action: "gbp_profile_removed", entityType: "gbp_profile", entityId: id, summary: "Profil kaldırıldı" });
    refresh();
    return { ok: true, message: "Kaldırıldı." };
  } catch (e) {
    return failure(e);
  }
}

export async function requestGbpNowAction(_: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard("now", 6);
    const est = await requestGbpNow(project.id, actor.id);
    await audit({ actorId: actor.id, action: "gbp_requested", entityType: "gbp_profile", summary: `${est.profiles} profil, ~${est.estimatedUsd.toFixed(4)} USD` });
    refresh();
    return { ok: true, message: `Sıraya alındı: ${est.profiles} profil. Profil bilgileri birkaç dakikada, yorumlar 5–30 dakikada gelir.` };
  } catch (e) {
    if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) return { ok: false, message: e.message };
    return failure(e);
  }
}
