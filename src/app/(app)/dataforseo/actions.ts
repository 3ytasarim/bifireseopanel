"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { failure, type ActionState } from "@/lib/action";
import { assertAdmin } from "@/lib/auth/guard";
import { RuleError } from "@/lib/errors";
import { getProject } from "@/lib/project";
import { FAMILIES, FAMILY_KEY, defaultEnabled, endpointById, familyById } from "@/lib/dataforseo/catalog";

/** Aile ya da uç için etkin/pasif kararı. Varsayılana dönen karar kaydı silinir (yalnız farklı olanlar saklanır). */
export async function setDataForSeoState(key: string, enabled: boolean, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const fam = FAMILIES.find((f) => FAMILY_KEY(f.id) === key);
    const ep = fam ? null : endpointById(key);
    if (!fam && !ep) throw new RuleError("Bilinmeyen DataForSEO ailesi ya da ucu.");
    if (ep && !ep.wired) throw new RuleError("Bu uç panelde henüz kullanılmıyor; etkinleştirilemez.");
    const label = fam ? fam.label : `${familyById(ep!.family).label} › ${ep!.label}`;

    const where = { projectId_key: { projectId: project.id, key } };
    if (enabled === defaultEnabled(key)) await prisma.dfsEndpointState.deleteMany({ where: { projectId: project.id, key } });
    else await prisma.dfsEndpointState.upsert({ where, create: { projectId: project.id, key, enabled, updatedById: actor.id }, update: { enabled, updatedById: actor.id } });

    await audit({ actorId: actor.id, action: "dataforseo_state_changed", entityType: "dataforseo", entityId: key, summary: `${label}: ${enabled ? "etkin" : "pasif"}`, after: { enabled } });
    revalidatePath("/dataforseo", "layout");
    return { ok: true, message: enabled ? `${label} etkin. Ücretli çağrılar bakiye ve tutar korumalarıyla çalışır.` : `${label} pasif. Bu uca ücretli çağrı yapılmaz; ilgili işler "atlandı" olarak kaydedilir.` };
  } catch (e) {
    return failure(e);
  }
}
