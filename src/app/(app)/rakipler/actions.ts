"use server";

import { revalidatePath } from "next/cache";
import { failure, fieldErrors, formObject, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { assertAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { RuleError } from "@/lib/errors";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { isMarketplace, normalizeDomain } from "@/lib/serp/core";
import { z } from "@/lib/zod";
import { requestBacklinksNow } from "@/lib/services/backlinks";
import { addOpportunityKeyword, addOpportunityPlan, requestLabsNow } from "@/lib/services/labs";
import { DataForSeoNotConfigured, RunRefused } from "@/lib/services/serp";
import { ANALYSIS_LABEL, requestAnalysis } from "@/lib/services/analysis-runs";
import { EndpointDisabled } from "@/lib/services/dataforseo-client";
import type { AnalysisKind } from "@prisma/client";

const COMPETITOR_MAX = 30;

async function guard(limit = 60) {
  const actor = await assertAdmin();
  const rl = await rateLimit(`competitor:${actor.id}`, limit, 3600);
  if (!rl.ok) throw new RuleError("Çok sık işlem yapıldı. Biraz sonra tekrar deneyin.");
  return { actor, project: await getProject() };
}

function refresh() {
  revalidatePath("/rakipler");
  revalidatePath("/anahtar-kelimeler");
  revalidatePath("/yerel");
}

const schema = z.object({
  domain: z.string().trim().min(1, "Alan adı girin.").max(200),
  name: z.string().trim().max(60).optional(),
  mapsName: z.string().trim().max(80).optional(),
});

async function create(projectId: string, actorId: string, raw: { domain: string; name?: string; mapsName?: string }) {
  const domain = normalizeDomain(raw.domain);
  if (!domain) return { error: "Geçerli bir alan adı girin (ör. ornek.com)." };
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { siteUrl: true } });
  if (domain === normalizeDomain(project.siteUrl)) return { error: "Bu Bifire'nin kendi alan adı." };
  if (await prisma.competitor.findUnique({ where: { projectId_domain: { projectId, domain } } })) return { error: "Bu rakip zaten listede." };
  if ((await prisma.competitor.count({ where: { projectId } })) >= COMPETITOR_MAX) return { error: `En fazla ${COMPETITOR_MAX} rakip eklenebilir.` };
  const c = await prisma.competitor.create({
    data: { projectId, domain, name: raw.name || domain, mapsName: raw.mapsName || null, isMarketplace: isMarketplace(domain) },
  });
  await audit({ actorId, action: "competitor_added", entityType: "competitor", entityId: c.id, summary: `Rakip eklendi: ${domain}` });
  return { competitor: c };
}

export async function addCompetitor(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard();
    const p = schema.safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    const r = await create(project.id, actor.id, p.data);
    if (r.error !== undefined) return { ok: false, errors: { domain: r.error }, values };
    refresh();
    return { ok: true, message: `${r.competitor!.domain} eklendi. Rakiplerin sırası aynı arama sonucundan okunur, ek ücret yoktur.${r.competitor!.isMarketplace ? " Not: pazar yeri / genel platform olarak işaretlendi." : ""}` };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function addSuggestedCompetitor(domain: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard();
    const r = await create(project.id, actor.id, { domain });
    if (r.error !== undefined) throw new RuleError(r.error);
    refresh();
    return { ok: true, message: `${r.competitor!.domain} eklendi.` };
  } catch (e) {
    return failure(e);
  }
}

export async function updateCompetitor(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const { actor, project } = await guard();
    const c = await prisma.competitor.findFirst({ where: { id, projectId: project.id } });
    if (!c) throw new RuleError("Rakip bulunamadı.");
    const p = z.object({ name: z.string().trim().min(1, "Ad girin.").max(60), mapsName: z.string().trim().max(80).optional() }).safeParse(values);
    if (!p.success) return { ok: false, errors: fieldErrors(p.error), values };
    await prisma.competitor.update({ where: { id }, data: { name: p.data.name, mapsName: p.data.mapsName || null } });
    await audit({ actorId: actor.id, action: "competitor_updated", entityType: "competitor", entityId: id, summary: `Rakip düzenlendi: ${c.domain}` });
    refresh();
    return { ok: true, message: "Kaydedildi. İşletme adı değişikliği bir sonraki harita ölçümünde uygulanır." };
  } catch (e) {
    return { ...failure(e), values };
  }
}

export async function setCompetitorActive(id: string, active: boolean, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard(200);
    const c = await prisma.competitor.findFirst({ where: { id, projectId: project.id } });
    if (!c) throw new RuleError("Rakip bulunamadı.");
    await prisma.competitor.update({ where: { id }, data: { active } });
    await audit({ actorId: actor.id, action: active ? "competitor_activated" : "competitor_deactivated", entityType: "competitor", entityId: id, summary: `${c.domain} ${active ? "aktif" : "pasif"}` });
    refresh();
    return { ok: true, message: active ? "Aktif." : "Pasif: geçmiş korunur." };
  } catch (e) {
    return failure(e);
  }
}

/** Yalnız hiç sonuçta görülmemiş rakip silinir; görülmüşse geçmişi korumak için pasife alınır. */
export async function deleteCompetitor(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard(100);
    const c = await prisma.competitor.findFirst({ where: { id, projectId: project.id }, include: { _count: { select: { observations: true } } } });
    if (!c) throw new RuleError("Rakip bulunamadı.");
    if (c._count.observations > 0) throw new RuleError("Bu rakibin ölçüm geçmişi var; silinmez. Pasife alın.");
    await prisma.competitor.delete({ where: { id } });
    await audit({ actorId: actor.id, action: "competitor_deleted", entityType: "competitor", entityId: id, summary: `Rakip silindi: ${c.domain}` });
    refresh();
    return { ok: true, message: "Silindi." };
  } catch (e) {
    return failure(e);
  }
}

/** Backlink verisini şimdi çeker (WEEKLY) ya da bağlantı fırsatlarını şimdi hesaplar (GAP). Ücretli; onay istemcide. */
export async function backlinksNow(kind: "WEEKLY" | "GAP", _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard(20);
    let run;
    try {
      run = await requestBacklinksNow(project.id, kind, actor.id);
    } catch (e) {
      if (e instanceof RunRefused || e instanceof DataForSeoNotConfigured) throw new RuleError(e.message);
      throw e;
    }
    await audit({ actorId: actor.id, action: kind === "WEEKLY" ? "backlinks_now" : "backlink_gap_now", entityType: "backlink_run", entityId: run.id, summary: `Backlink ${kind === "WEEKLY" ? "çekimi" : "fırsat hesabı"} (tahmini ${Number(run.estimatedUsd).toFixed(4)} USD)` });
    revalidatePath("/rakipler", "layout");
    return { ok: true, message: `Başladı, tahmini ${Number(run.estimatedUsd).toFixed(4)} USD. Bir dakika içinde biter; sayfayı yenileyin.` };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Kelime fırsatları (Labs) ─────────────────────────────

export async function labsNow(_: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard(20);
    let run;
    try {
      run = await requestLabsNow(project.id, actor.id);
    } catch (e) {
      if (e instanceof RunRefused || e instanceof DataForSeoNotConfigured) throw new RuleError(e.message);
      throw e;
    }
    await audit({ actorId: actor.id, action: "labs_now", entityType: "labs_run", entityId: run.id, summary: `Kelime fırsatı hesabı (tahmini ${Number(run.estimatedUsd).toFixed(4)} USD)` });
    revalidatePath("/rakipler", "layout");
    return { ok: true, message: `Başladı, tahmini en fazla ${Number(run.estimatedUsd).toFixed(4)} USD. Bir dakika içinde biter; sayfayı yenileyin.` };
  } catch (e) {
    return failure(e);
  }
}

/** Tek istekli ücretli analiz (Labs rakip keşfi / ortak kelimeler / marka anılmaları). Onay ekranda istenir. */
export async function analysisNow(kind: AnalysisKind, _: ActionState, fd?: FormData): Promise<ActionState> {
  try {
    const { actor, project } = await guard(20);
    const competitorId = kind === "DOMAIN_INTERSECTION" ? String(fd?.get("competitorId") ?? "") : undefined;
    let run;
    try {
      run = await requestAnalysis(project.id, kind, actor.id, competitorId || undefined);
    } catch (e) {
      if (e instanceof RunRefused || e instanceof DataForSeoNotConfigured || e instanceof EndpointDisabled) throw new RuleError(e.message);
      throw e;
    }
    await audit({ actorId: actor.id, action: "analysis_now", entityType: "analysis_run", entityId: run.id, summary: `${ANALYSIS_LABEL[kind]} (tahmini ${Number(run.estimatedUsd).toFixed(4)} USD)` });
    revalidatePath("/rakipler", "layout");
    revalidatePath("/yerel", "layout");
    return { ok: true, message: `Başladı, tahmini en fazla ${Number(run.estimatedUsd).toFixed(4)} USD. Bir dakika içinde biter; sayfayı yenileyin.` };
  } catch (e) {
    return failure(e);
  }
}

export async function addOpportunityToKeywords(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard();
    const r = await addOpportunityKeyword(project.id, id, actor.id);
    await audit({ actorId: actor.id, action: "opportunity_keyword", entityType: "keyword_opportunity", entityId: id, summary: `Fırsat kelime listesine: ${r.keyword}` });
    revalidatePath("/rakipler/kelime-firsatlari");
    revalidatePath("/anahtar-kelimeler", "layout");
    return { ok: true, message: r.added ? "Takibe eklendi; sonraki haftalık ölçümde sırası görünür." : "Zaten takip ediliyor." };
  } catch (e) {
    return failure(e);
  }
}

export async function addOpportunityToPlan(id: string, _: ActionState): Promise<ActionState> {
  try {
    const { actor, project } = await guard();
    const r = await addOpportunityPlan(project.id, id);
    await audit({ actorId: actor.id, action: "opportunity_plan", entityType: "keyword_opportunity", entityId: id, summary: r.added ? `İçerik takvimine no ${r.no}` : `Takvimde zaten var (no ${r.no})` });
    revalidatePath("/rakipler/kelime-firsatlari");
    revalidatePath("/icerik", "layout");
    return { ok: true, message: r.added ? `Takvime ${r.no} numarayla eklendi.` : `Takvimde zaten var (no ${r.no}).` };
  } catch (e) {
    return failure(e);
  }
}
