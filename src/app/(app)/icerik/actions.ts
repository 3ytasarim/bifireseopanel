"use server";

import { revalidatePath } from "next/cache";
import type { ConsumerApproach, ExternalPlatform } from "@prisma/client";
import { failure, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { APPROACH_IDS, PLATFORM_LABEL } from "@/lib/content/core";
import { prisma } from "@/lib/db";
import { getProject } from "@/lib/project";
import { checkPublication, deletePublication, ExternalInputError, savePublication } from "@/lib/services/external";

const approachOf = (v: FormDataEntryValue | null): ConsumerApproach | null | undefined => {
  const s = String(v ?? "");
  if (s === "" || s === "NONE") return null;
  return (APPROACH_IDS as string[]).includes(s) ? (s as ConsumerApproach) : undefined;
};

/** Sayfalara yaklaşım etiketi (toplu ya da tek sayfa). Boş seçim etiketi kaldırır. */
export async function setPageApproach(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const ids = [...new Set(fd.getAll("pageId").map(String).filter(Boolean))].slice(0, 500);
    const approach = approachOf(fd.get("approach"));
    if (approach === undefined) return { ok: false, message: "Geçersiz yaklaşım." };
    if (!ids.length) return { ok: false, message: "Önce en az bir sayfa işaretleyin." };
    const r = await prisma.page.updateMany({ where: { projectId: project.id, id: { in: ids } }, data: { approach } });
    await audit({ actorId: actor.id, action: "content_approach_set", entityType: "page", entityId: ids.length === 1 ? ids[0] : undefined, after: { approach, pages: r.count } });
    revalidatePath("/icerik", "layout");
    revalidatePath("/sayfalar", "layout");
    return { ok: true, message: approach ? `${r.count} sayfa etiketlendi.` : `${r.count} sayfanın etiketi kaldırıldı.` };
  } catch (e) {
    return failure(e);
  }
}

const PLATFORMS: ExternalPlatform[] = ["BLOGGER", "WORDPRESS", "MEDIUM", "TUMBLR", "SUBSTACK", "OTHER"];

/** Dış yayın ekle / düzenle (id varsa düzenler). */
export async function savePublicationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = Object.fromEntries(["url", "platform", "title", "publishedOn", "approach", "note", "links"].map((k) => [k, String(fd.get(k) ?? "")]));
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const id = String(fd.get("id") ?? "") || undefined;
    const errors: Record<string, string> = {};
    const platform = values.platform as ExternalPlatform;
    if (!PLATFORMS.includes(platform)) errors.platform = "Platform seçin.";
    const approach = approachOf(values.approach);
    if (approach === undefined) errors.approach = "Geçersiz yaklaşım.";
    let publishedOn: Date | null = null;
    if (values.publishedOn) {
      publishedOn = /^\d{4}-\d{2}-\d{2}$/.test(values.publishedOn) ? new Date(`${values.publishedOn}T00:00:00Z`) : null;
      if (!publishedOn || Number.isNaN(publishedOn.getTime())) errors.publishedOn = "Tarih anlaşılamadı.";
    }
    if (values.title.length > 300) errors.title = "En fazla 300 karakter.";
    if (values.note.length > 2000) errors.note = "En fazla 2000 karakter.";
    if (!values.url.trim()) errors.url = "Yayın adresi zorunlu.";
    if (Object.keys(errors).length) return { ok: false, message: "Formu kontrol edin.", errors, values };
    const pub = await savePublication(
      project.id,
      { url: values.url, platform, title: values.title.trim() || null, publishedOn, approach: approach ?? null, note: values.note.trim() || null, links: values.links },
      actor.id,
      id,
    );
    await audit({ actorId: actor.id, action: id ? "external_publication_updated" : "external_publication_created", entityType: "external_publication", entityId: pub.id, after: { url: pub.url, platform: PLATFORM_LABEL[platform] } });
    revalidatePath("/icerik", "layout");
    return { ok: true, message: id ? "Yayın güncellendi." : "Yayın eklendi. Bağlantılar bir sonraki kontrolde (ya da “Şimdi kontrol et” ile) denetlenir." };
  } catch (e) {
    if (e instanceof ExternalInputError) return { ok: false, message: e.message, errors: { [e.field]: e.message }, values };
    return failure(e);
  }
}

export async function deletePublicationAction(id: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const pub = await prisma.externalPublication.findFirst({ where: { id, projectId: project.id }, select: { url: true } });
    if (!pub) return { ok: false, message: "Yayın bulunamadı." };
    await deletePublication(project.id, id);
    await audit({ actorId: actor.id, action: "external_publication_deleted", entityType: "external_publication", entityId: id, before: { url: pub.url } });
    revalidatePath("/icerik", "layout");
    return { ok: true, message: "Yayın silindi." };
  } catch (e) {
    return failure(e);
  }
}

/** Tek yayını hemen kontrol eder (ücretsiz, tek istek). */
export async function checkPublicationAction(id: string, _: ActionState): Promise<ActionState> {
  try {
    await assertAdmin();
    const project = await getProject();
    const pub = await prisma.externalPublication.findFirst({ where: { id, projectId: project.id }, select: { id: true } });
    if (!pub) return { ok: false, message: "Yayın bulunamadı." };
    const r = await checkPublication(id);
    revalidatePath("/icerik", "layout");
    if (!r.reachable) return { ok: false, message: "Sayfa okunamadı; ayrıntı satırda." };
    return { ok: true, message: `Kontrol edildi${r.lost ? `, ${r.lost} bağlantı kayıp` : ""}${r.discovered ? `, ${r.discovered} yeni Bifire bağlantısı görüldü` : ""}.` };
  } catch (e) {
    return failure(e);
  }
}
