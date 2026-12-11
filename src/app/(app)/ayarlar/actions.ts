"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "@/lib/zod";
import type { IntegrationKind, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminMfaRequired, env } from "@/lib/env";
import { audit } from "@/lib/audit";
import { encrypt } from "@/lib/crypto";
import { failure, fieldErrors, formObject, type ActionState } from "@/lib/action";
import { assertAdmin } from "@/lib/auth/guard";
import { ForbiddenError } from "@/lib/auth/permissions";
import { getCurrentUser, getSession, revokeAllSessions } from "@/lib/auth/session";
import { consumeTotp, matchPendingTotp } from "@/lib/auth/mfa";
import { generateTotpSecret } from "@/lib/auth/totp";
import { issueAuthToken } from "@/lib/auth/tokens";
import { RuleError } from "@/lib/errors";
import { integrationDef, secretKey } from "@/lib/integrations/catalog";
import { enqueue } from "@/lib/jobs/queue";
import { sendMail } from "@/lib/mailer";
import { normalizeEmail } from "@/lib/normalize";
import { getProject } from "@/lib/project";
import { rateLimit } from "@/lib/rate-limit";
import { deleteSecrets, getSecret as getSecretValue, listSecretMeta, setSecret } from "@/lib/secrets";
import { alertRecipients } from "@/lib/services/checks";
import { checkDataForSeoAccount, dataForSeoActivation } from "@/lib/services/dataforseo-account";
import { BingNotConfigured, connectBing } from "@/lib/services/bing";
import { BingError } from "@/lib/providers/bing";
import { importPlanRows } from "@/lib/services/content-plan";
import { siteBaseUrl } from "@/lib/services/inventory";
import { normalizeLinkTarget, parsePlanCsv } from "@/lib/site/plan-csv";
import { fetchSiteExport, SiteError } from "@/lib/providers/site";
import { GoogleError, listGa4KeyEvents, listGscSites, parseServiceAccount, runPagespeed } from "@/lib/providers/google";
import { loadServiceAccount, SERVICE_ACCOUNT_KEY } from "@/lib/services/google";
import { randomBytes } from "node:crypto";
import { getSetting, putSetting } from "@/lib/settings";
import { LOCATION_PRESETS, MAX_EXTRA_LOCATIONS, locationKey, locationSchema, type ExtraLocation } from "@/lib/serp/locations";
import { openaiSchema } from "@/lib/settings-schema";
import { verifyOpenAi } from "@/lib/services/prompt-generation";
import { THEME_COOKIE } from "@/lib/theme";

const KINDS = ["SITE", "GSC", "GA4", "PAGESPEED", "BING", "DATAFORSEO", "SMTP", "OPENAI"] as const;
const kindSchema = z.enum(KINDS);

// ───────────────────────────── Entegrasyonlar ─────────────────────────────

export async function saveIntegrationSecrets(kindRaw: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const kind = kindSchema.parse(kindRaw) as IntegrationKind;
    const def = integrationDef(kind);
    if (def.method !== "secret" || def.fields.length === 0) throw new RuleError("Bu bağlantı panelden anahtar girilerek kurulmuyor.");
    const project = await getProject();
    const existing = new Set((await listSecretMeta(project.id)).map((s) => s.key));

    const errors: Record<string, string> = {};
    const updates: { key: string; value: string }[] = [];
    for (const f of def.fields) {
      const raw = String(fd.get(f.name) ?? "").trim();
      const key = secretKey(kind, f.name);
      if (!raw) {
        // Parola alanı boş bırakılırsa mevcut değer korunur.
        if (!existing.has(key)) errors[f.name] = `${f.label} gerekli.`;
        continue;
      }
      if (raw.length > 500) errors[f.name] = "Değer çok uzun.";
      else if (kind === "SITE" && raw.length < 32) errors[f.name] = "Sır en az 32 karakter olmalı (sitedeki kuralla aynı).";
      else updates.push({ key, value: raw });
    }
    if (Object.keys(errors).length) return { ok: false, message: "Eksik alanları doldurun.", errors };
    if (updates.length === 0) return { ok: true, message: "Değişiklik yok; mevcut bilgiler korunuyor." };

    for (const u of updates) await setSecret(project.id, u.key, u.value, actor.id);
    await prisma.integration.upsert({
      where: { projectId_kind: { projectId: project.id, kind } },
      create: { projectId: project.id, kind, status: "CONFIGURED" },
      update: { status: "CONFIGURED", lastError: null },
    });
    await audit({ actorId: actor.id, action: "integration_secrets_saved", entityType: "integration", entityId: kind, summary: `${def.label}: ${updates.map((u) => u.key.split(".")[1]).join(", ")} güncellendi` });
    revalidatePath("/ayarlar/entegrasyonlar");
    if (def.verifyOnSave && kind === "DATAFORSEO") return await verifyDataForSeo(project.id, actor.id);
    if (def.verifyOnSave && kind === "OPENAI") return await verifyOpenAiAction(project.id, actor.id);
    return { ok: true, message: def.testable ? "Kaydedildi (şifreli). Şimdi \"Bağlantıyı test et\" ile doğrulayın." : "Kaydedildi (şifreli). Bağlantı testi bu kaynağın fazında eklenecek." };
  } catch (e) {
    return failure(e);
  }
}

export async function clearIntegration(kindRaw: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const kind = kindSchema.parse(kindRaw) as IntegrationKind;
    const def = integrationDef(kind);
    const project = await getProject();
    await deleteSecrets(project.id, def.fields.map((f) => secretKey(kind, f.name)));
    await prisma.integration.update({ where: { projectId_kind: { projectId: project.id, kind } }, data: { status: "NOT_CONFIGURED", lastError: null } });
    await audit({ actorId: actor.id, action: "integration_cleared", entityType: "integration", entityId: kind, summary: `${def.label} bilgileri silindi` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: "Bağlantı bilgileri silindi." };
  } catch (e) {
    return failure(e);
  }
}

export async function testIntegration(kindRaw: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const kind = kindSchema.parse(kindRaw);
    if (kind !== "DATAFORSEO" && kind !== "SITE" && kind !== "BING" && kind !== "OPENAI") throw new RuleError("Bu kaynak için bağlantı testi henüz yok.");
    const rl = await rateLimit(`test:${kind}:${actor.id}`, 10, 3600);
    if (!rl.ok) throw new RuleError("Çok sık test edildi. Bir saat sonra tekrar deneyin.");
    const project = await getProject();
    if (kind === "SITE") return await testSite(project, actor.id);
    if (kind === "BING") return await testBing(project.id, actor.id);
    if (kind === "OPENAI") return await verifyOpenAiAction(project.id, actor.id);
    return await verifyDataForSeo(project.id, actor.id);
  } catch (e) {
    return failure(e);
  }
}

async function verifyOpenAiAction(projectId: string, actorId: string): Promise<ActionState> {
  const r = await verifyOpenAi(projectId);
  await audit({ actorId, action: "integration_tested", entityType: "integration", entityId: "OPENAI", summary: r.ok ? `Başarılı: ${r.model}` : `Hata: ${r.error}` });
  revalidatePath("/ayarlar/entegrasyonlar");
  revalidatePath("/ai-gorunurlugu", "layout");
  return r.ok ? { ok: true, message: `OpenAI devrede (${r.model}). AI Görünürlüğü › Sorular sayfasından soru önerisi üretebilirsiniz.` } : { ok: false, message: `Kaydedildi ama doğrulanamadı: ${r.error}` };
}

/** Soru üretiminde kullanılacak model ve tahmin için birim fiyatlar. Model değişince bağlantı yeniden doğrulanır. */
export async function saveOpenAiSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const values = formObject(fd);
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const parsed = openaiSchema.safeParse(values);
    if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error), values };
    await putSetting(project.id, "openai", parsed.data, actor.id);
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "openai", after: parsed.data });
    revalidatePath("/ayarlar/entegrasyonlar");
    const hasKey = Boolean(await getSecretValue(project.id, secretKey("OPENAI", "apiKey")));
    if (!hasKey) return { ok: true, message: "Kaydedildi." };
    return await verifyOpenAiAction(project.id, actor.id);
  } catch (e) {
    return { ...failure(e), values };
  }
}

/** DataForSEO hesabını doğrular, bakiyeyi kaydeder; başarılıysa bağlı işlerin artık takviminde çalışacağını söyler. */
async function verifyDataForSeo(projectId: string, actorId: string): Promise<ActionState> {
  const r = await checkDataForSeoAccount(projectId);
  await audit({ actorId, action: "integration_tested", entityType: "integration", entityId: "DATAFORSEO", summary: r.ok ? `Başarılı: bakiye ${r.balanceUsd.toFixed(2)} USD` : `Hata: ${r.error}` });
  revalidatePath("/ayarlar/entegrasyonlar");
  revalidatePath("/api-control-center", "layout");
  revalidatePath("/");
  if (!r.ok) return { ok: false, message: `Kaydedildi ama doğrulanamadı: ${r.error}` };
  const { pausePaidBelowUsd, schedules } = await dataForSeoActivation(projectId);
  const active = schedules.filter((s) => s.enabled && s.paid).length;
  const bal = r.balanceUsd.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (r.balanceUsd < pausePaidBelowUsd) return { ok: true, message: `Bağlantı çalışıyor ama bakiye ${bal} USD; ${pausePaidBelowUsd} USD eşiğinin altında olduğu için ücretli işler bakiye yüklenene kadar beklemede.` };
  return { ok: true, message: `DataForSEO devrede. Bakiye ${bal} USD. ${active} ücretli iş kendi takviminde çalışacak; ilk ölçümü beklemeden başlatmak için Zamanlayıcılar › Şimdi çalıştır.` };
}

async function testBing(projectId: string, actorId: string): Promise<ActionState> {
  try {
    const r = await connectBing(projectId);
    const pending = await prisma.job.findFirst({ where: { projectId, type: "bing.sync", status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
    if (!pending) await enqueue({ type: "bing.sync", projectId, createdById: actorId, maxAttempts: 2 });
    await audit({ actorId, action: "integration_tested", entityType: "integration", entityId: "BING", summary: `Başarılı: ${r.siteUrl}` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: `Bağlantı çalışıyor: ${r.siteUrl}. İlk veri çekimi sıraya alındı; birkaç dakika içinde Anahtar Kelimeler › Bing sekmesinde görünür.` };
  } catch (e) {
    if (!(e instanceof BingError || e instanceof BingNotConfigured)) throw e;
    await audit({ actorId, action: "integration_tested", entityType: "integration", entityId: "BING", summary: `Hata: ${e.message}` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: false, message: e.message };
  }
}

async function testSite(project: { id: string; siteUrl: string }, actorId: string): Promise<ActionState> {
  const row = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId: project.id, kind: "SITE" } } });
  const secret = await getSecretValue(project.id, secretKey("SITE", "hmacSecret"));
  if (!secret) throw new RuleError("Önce paylaşılan sırrı kaydedin.");
  const base = siteBaseUrl(project.siteUrl, row.config);
  try {
    const data = await fetchSiteExport(base, secret);
    await prisma.integration.update({ where: { id: row.id }, data: { status: "OK", lastError: null, lastCheckedAt: new Date() } });
    await audit({ actorId, action: "integration_tested", entityType: "integration", entityId: "SITE", summary: `Başarılı: ${data.pages.length} sayfa, ${data.drafts.length} taslak` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: `Bağlantı çalışıyor: ${data.pages.length} yayında sayfa, ${data.drafts.length} rehber taslağı. Envanter bir sonraki senkronda (veya "Envanteri şimdi senkronla" ile) güncellenir.` };
  } catch (e) {
    if (!(e instanceof SiteError)) throw e;
    await prisma.integration.update({ where: { id: row.id }, data: { status: "ERROR", lastError: e.message, lastCheckedAt: new Date() } });
    await audit({ actorId, action: "integration_tested", entityType: "integration", entityId: "SITE", summary: `Hata: ${e.message}` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: false, message: e.message };
  }
}

const SHARED_SECRET_NOTE = {
  SITE: { who: "Site", message: "Yeni sır kaydedildi. Sitenin sunucusundaki .env dosyasına SEO_EXPORT_HMAC_SECRET=<bu değer> ve SEO_EXPORT_ENABLED=true yazıp siteyi yeniden başlatın (pm2 restart --update-env). Eski sır artık geçersiz." },
} as const;

/** Yeni paylaşılan sır üretir, şifreli kaydeder ve YALNIZ BİR KEZ gösterir (karşı sunucunun .env dosyasına yapıştırılacak). */
async function generateSharedSecret(kind: keyof typeof SHARED_SECRET_NOTE): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const value = randomBytes(36).toString("base64url");
    await setSecret(project.id, secretKey(kind, "hmacSecret"), value, actor.id);
    await prisma.integration.upsert({
      where: { projectId_kind: { projectId: project.id, kind } },
      create: { projectId: project.id, kind, status: "CONFIGURED" },
      update: { status: "CONFIGURED", lastError: null },
    });
    await audit({ actorId: actor.id, action: "integration_secret_generated", entityType: "integration", entityId: kind, summary: `${SHARED_SECRET_NOTE[kind].who} paylaşılan sırrı yeniden üretildi` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: SHARED_SECRET_NOTE[kind].message, reveal: value };
  } catch (e) {
    return failure(e);
  }
}

export async function generateSiteSecret(_: ActionState): Promise<ActionState> {
  return generateSharedSecret("SITE");
}

const siteAddressSchema = z.object({ baseUrl: z.string().trim().max(200) });

/** Dışa aktarım ucunun çağrılacağı kök adres (boş = projenin site adresi). Yerel denemede http://localhost:PORT verilebilir. */
export async function saveSiteAddress(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const { baseUrl } = siteAddressSchema.parse(formObject(fd));
    let value: string | null = null;
    if (baseUrl) {
      let u: URL;
      try {
        u = new URL(baseUrl);
      } catch {
        return { ok: false, errors: { baseUrl: "Geçerli bir adres yazın (ör. https://www.bifiresomine.com)." }, values: { baseUrl } };
      }
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
      if (u.protocol !== "https:" && !(local && env().APP_ENV !== "production")) return { ok: false, errors: { baseUrl: "Adres https ile başlamalı." }, values: { baseUrl } };
      value = u.origin;
    }
    const row = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId: project.id, kind: "SITE" } } });
    const config = { ...((row.config as Record<string, unknown>) ?? {}) };
    if (value && value !== new URL(project.siteUrl).origin) config.baseUrl = value;
    else delete config.baseUrl;
    await prisma.integration.update({ where: { id: row.id }, data: { config: config as Prisma.InputJsonValue } });
    await audit({ actorId: actor.id, action: "integration_config_saved", entityType: "integration", entityId: "SITE", summary: `Dışa aktarım adresi: ${(config.baseUrl as string) ?? project.siteUrl}` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: "Adres kaydedildi." };
  } catch (e) {
    return failure(e);
  }
}

/** Envanter senkronunu hemen kuyruğa alır (ücretsiz). */
export async function syncInventoryNow(_: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const rl = await rateLimit(`inventory:${actor.id}`, 20, 3600);
    if (!rl.ok) throw new RuleError("Çok sık senkron istendi. Biraz sonra tekrar deneyin.");
    const pending = await prisma.job.findFirst({ where: { projectId: project.id, type: "site.inventory", status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
    if (pending) return { ok: true, message: "Envanter senkronu zaten sırada veya çalışıyor." };
    await enqueue({ type: "site.inventory", projectId: project.id, createdById: actor.id, maxAttempts: 1 });
    await audit({ actorId: actor.id, action: "job_run_manual", entityType: "job", entityId: "site.inventory", summary: "Envanter senkronu elle başlatıldı" });
    revalidatePath("/sayfalar");
    return { ok: true, message: "Envanter senkronu kuyruğa alındı. Arka plan işçisi birkaç saniye içinde işler; sayfayı yenileyin." };
  } catch (e) {
    return failure(e);
  }
}

export async function crawlNow(_: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const rl = await rateLimit(`crawl:${actor.id}`, 6, 3600);
    if (!rl.ok) throw new RuleError("Çok sık tarama istendi. Biraz sonra tekrar deneyin.");
    const inventory = await prisma.page.count({ where: { projectId: project.id, status: "PUBLISHED" } });
    if (!inventory) throw new RuleError("Envanter boş. Önce envanter senkronunu çalıştırın.");
    const pending = await prisma.job.findFirst({ where: { projectId: project.id, type: "site.crawl", status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
    if (pending) return { ok: true, message: "Tarama zaten sırada veya çalışıyor." };
    await enqueue({ type: "site.crawl", projectId: project.id, createdById: actor.id, maxAttempts: 1 });
    await audit({ actorId: actor.id, action: "job_run_manual", entityType: "job", entityId: "site.crawl", summary: "Site taraması elle başlatıldı" });
    revalidatePath("/teknik-seo");
    const minutes = Math.max(1, Math.round((inventory * 1.3) / 60));
    return { ok: true, message: `Tarama kuyruğa alındı. Site yormamak için saniyede bir sayfa okunur; ${inventory} sayfa yaklaşık ${minutes} dakika sürer.` };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Ölçüm ve bakiye ayarları ─────────────────────────────

export async function saveMeasurement(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const o = formObject(fd);
    const value = { ...o, devices: fd.getAll("devices").map(String) };
    try {
      await putSetting(project.id, "measurement", value, actor.id);
    } catch (e) {
      if (e instanceof z.ZodError) return { ok: false, message: "Alanları kontrol edin.", errors: fieldErrors(e), values: { ...o, devices: value.devices.join(",") } };
      throw e;
    }
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "measurement", after: value });
    revalidatePath("/ayarlar/olcum");
    return { ok: true, message: "Ölçüm varsayılanları kaydedildi. Sonraki ölçümlerden itibaren geçerli." };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Ek ölçüm konumları ─────────────────────────────

async function writeLocations(projectId: string, actorId: string, list: ExtraLocation[], summary: string) {
  await putSetting(projectId, "locations", { list }, actorId);
  await audit({ actorId, action: "settings_updated", entityType: "setting", entityId: "locations", after: { list }, summary });
  revalidatePath("/ayarlar/olcum");
  revalidatePath("/anahtar-kelimeler", "layout");
}

const locationInput = locationSchema.omit({ key: true, active: true });

export async function addLocation(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const o = formObject(fd);
    const parsed = locationInput.safeParse({ ...o, organic: fd.get("organic") === "on", maps: fd.get("maps") === "on" });
    if (!parsed.success) return { ok: false, message: "Alanları kontrol edin.", errors: fieldErrors(parsed.error), values: o };
    if (!parsed.data.organic && !parsed.data.maps) return { ok: false, message: "Organik ya da harita aramasından en az birini seçin.", values: o };
    const cur = await getSetting(project.id, "locations");
    if (cur.list.length >= MAX_EXTRA_LOCATIONS) throw new RuleError(`En fazla ${MAX_EXTRA_LOCATIONS} ek konum eklenebilir.`);
    if (cur.list.some((l) => l.label.toLocaleLowerCase("tr-TR") === parsed.data.label.toLocaleLowerCase("tr-TR"))) return { ok: false, message: "Bu adla bir konum zaten var.", errors: { label: "Ad zaten kullanılıyor." }, values: o };
    const loc: ExtraLocation = { ...parsed.data, key: locationKey(parsed.data.label, cur.list.map((l) => l.key)), active: true };
    await writeLocations(project.id, actor.id, [...cur.list, loc], `Ek konum eklendi: ${loc.label}`);
    return { ok: true, message: `${loc.label} eklendi. Sonraki haftalık ölçümden itibaren ölçülür.` };
  } catch (e) {
    return failure(e);
  }
}

export async function addPresetLocation(label: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const preset = LOCATION_PRESETS.find((p) => p.label === label);
    if (!preset) throw new RuleError("Hazır konum bulunamadı.");
    const cur = await getSetting(project.id, "locations");
    if (cur.list.length >= MAX_EXTRA_LOCATIONS) throw new RuleError(`En fazla ${MAX_EXTRA_LOCATIONS} ek konum eklenebilir.`);
    if (cur.list.some((l) => l.label === preset.label)) return { ok: true, message: `${preset.label} zaten ekli.` };
    const loc: ExtraLocation = { ...preset, key: locationKey(preset.label, cur.list.map((l) => l.key)), organic: true, maps: true, active: true };
    await writeLocations(project.id, actor.id, [...cur.list, loc], `Ek konum eklendi: ${loc.label}`);
    return { ok: true, message: `${loc.label} eklendi (organik + harita).` };
  } catch (e) {
    return failure(e);
  }
}

export async function updateLocation(key: string, change: "toggle" | "organic" | "maps" | "delete", _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const cur = await getSetting(project.id, "locations");
    const loc = cur.list.find((l) => l.key === key);
    if (!loc) throw new RuleError("Konum bulunamadı.");
    if (change === "delete") {
      await writeLocations(project.id, actor.id, cur.list.filter((l) => l.key !== key), `Ek konum silindi: ${loc.label}`);
      return { ok: true, message: `${loc.label} silindi. Geçmiş ölçümleri kelime ayrıntısında kalır.` };
    }
    const next = { ...loc };
    if (change === "toggle") next.active = !loc.active;
    if (change === "organic") next.organic = !loc.organic;
    if (change === "maps") next.maps = !loc.maps;
    if (!next.organic && !next.maps) throw new RuleError("Organik ya da haritadan en az biri açık kalmalı; konumu durdurmak için pasife alın.");
    await writeLocations(project.id, actor.id, cur.list.map((l) => (l.key === key ? next : l)), `Ek konum güncellendi: ${loc.label}`);
    return { ok: true, message: `${loc.label} güncellendi.` };
  } catch (e) {
    return failure(e);
  }
}

export async function saveBalanceSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const value = Object.fromEntries(["warnBelowUsd", "pausePaidBelowUsd", "maxCostPerRunUsd"].map((k) => [k, String(fd.get(k) ?? "").replace(",", ".")]));
    try {
      await putSetting(project.id, "balance", value, actor.id);
    } catch (e) {
      if (e instanceof z.ZodError) return { ok: false, message: "Alanları kontrol edin.", errors: fieldErrors(e), values: value };
      throw e;
    }
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "balance", after: value });
    revalidatePath("/api-control-center", "layout");
    revalidatePath("/");
    return { ok: true, message: "Bakiye eşikleri kaydedildi." };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Zamanlayıcılar ─────────────────────────────

export async function toggleSchedule(id: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const s = await prisma.schedule.findUnique({ where: { id } });
    if (!s) throw new RuleError("Zamanlayıcı bulunamadı.");
    await prisma.schedule.update({ where: { id }, data: { enabled: !s.enabled } });
    await audit({ actorId: actor.id, action: s.enabled ? "schedule_disabled" : "schedule_enabled", entityType: "schedule", entityId: id, summary: s.label });
    revalidatePath("/api-control-center", "layout");
    return { ok: true, message: s.enabled ? "Durduruldu." : "Etkinleştirildi." };
  } catch (e) {
    return failure(e);
  }
}

export async function runScheduleNow(id: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const s = await prisma.schedule.findUnique({ where: { id } });
    if (!s) throw new RuleError("Zamanlayıcı bulunamadı.");
    const rl = await rateLimit(`run:${id}`, 1, 300);
    if (!rl.ok) throw new RuleError("Bu iş son 5 dakika içinde zaten başlatıldı.");
    const open = await prisma.job.count({ where: { scheduleId: id, status: { in: ["PENDING", "PROCESSING", "RETRY"] } } });
    if (open > 0) throw new RuleError("Bu işin önceki çalıştırması hâlâ sırada.");
    await enqueue({ type: s.jobType, projectId: s.projectId, scheduleId: s.id, paid: s.paid, createdById: actor.id });
    await audit({ actorId: actor.id, action: "job_run_manual", entityType: "schedule", entityId: id, summary: s.label });
    revalidatePath("/api-control-center", "layout");
    return { ok: true, message: "Kuyruğa alındı. Arka plan işçisi çalışıyorsa birkaç saniye içinde işlenir." };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Kullanıcılar ─────────────────────────────

const inviteSchema = z.object({
  name: z.string().trim().min(2, "Ad en az 2 karakter.").max(120),
  email: z.string().transform((v, ctx) => normalizeEmail(v) ?? (ctx.addIssue({ code: "custom", message: "Geçerli bir e-posta yazın." }), z.NEVER)),
  role: z.enum(["ADMIN", "VIEWER"]),
});

async function inviteLink(userId: string, actorId: string, email: string) {
  const link = await issueAuthToken(userId, "INVITE", actorId);
  const sent = await sendMail(email, "Bifire SEO–GEO Control daveti", `Bifire SEO–GEO Control paneline davet edildiniz.\n\nŞifrenizi belirlemek için (7 gün geçerli):\n${link}`).catch(() => false);
  return { link, sent };
}

export async function inviteUser(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const raw = formObject(fd);
    const parsed = inviteSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error), values: raw };
    const { name, email, role } = parsed.data;
    if (await prisma.user.findUnique({ where: { email } })) return { ok: false, errors: { email: "Bu e-posta ile bir kullanıcı zaten var." }, values: raw };
    const user = await prisma.user.create({ data: { name, email, role: role as Role, status: "INVITED" } });
    const { link, sent } = await inviteLink(user.id, actor.id, email);
    await audit({ actorId: actor.id, action: "user_invited", entityType: "user", entityId: user.id, summary: `${email} (${role})${sent ? " — e-posta gönderildi" : ""}` });
    revalidatePath("/ayarlar/kullanicilar");
    return { ok: true, message: sent ? "Davet e-postası gönderildi." : "Kullanıcı oluşturuldu. E-posta (SMTP) tanımlı olmadığından bağlantıyı aşağıdan kopyalayıp iletin.", reveal: link };
  } catch (e) {
    return failure(e);
  }
}

export async function resendInvite(userId: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== "INVITED") throw new RuleError("Yalnız daveti bekleyen kullanıcıya yeni bağlantı üretilir.");
    const { link, sent } = await inviteLink(user.id, actor.id, user.email);
    await audit({ actorId: actor.id, action: "user_invite_resent", entityType: "user", entityId: user.id });
    return { ok: true, message: sent ? "Yeni davet e-postası gönderildi." : "Yeni bağlantı üretildi (eskisi geçersiz).", reveal: link };
  } catch (e) {
    return failure(e);
  }
}

async function assertNotLastAdmin(userId: string) {
  const others = await prisma.user.count({ where: { role: "ADMIN", status: "ACTIVE", id: { not: userId } } });
  if (others === 0) throw new RuleError("Sistemde en az bir aktif yönetici kalmalı.");
}

export async function toggleUserRole(userId: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    if (userId === actor.id) throw new RuleError("Kendi rolünüzü değiştiremezsiniz.");
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new RuleError("Kullanıcı bulunamadı.");
    const role: Role = user.role === "ADMIN" ? "VIEWER" : "ADMIN";
    if (user.role === "ADMIN") await assertNotLastAdmin(userId);
    await prisma.user.update({ where: { id: userId }, data: { role } });
    await revokeAllSessions(userId);
    await audit({ actorId: actor.id, action: "user_role_changed", entityType: "user", entityId: userId, before: { role: user.role }, after: { role } });
    revalidatePath("/ayarlar/kullanicilar");
    return { ok: true, message: "Rol güncellendi; kullanıcının oturumları kapatıldı." };
  } catch (e) {
    return failure(e);
  }
}

export async function toggleUserStatus(userId: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    if (userId === actor.id) throw new RuleError("Kendi hesabınızı devre dışı bırakamazsınız.");
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new RuleError("Kullanıcı bulunamadı.");
    if (user.status === "INVITED") throw new RuleError("Daveti bekleyen kullanıcı önce şifresini belirlemeli.");
    const status = user.status === "DISABLED" ? "ACTIVE" : "DISABLED";
    if (status === "DISABLED" && user.role === "ADMIN") await assertNotLastAdmin(userId);
    await prisma.user.update({ where: { id: userId }, data: { status } });
    if (status === "DISABLED") await revokeAllSessions(userId);
    await audit({ actorId: actor.id, action: status === "DISABLED" ? "user_disabled" : "user_enabled", entityType: "user", entityId: userId });
    revalidatePath("/ayarlar/kullanicilar");
    return { ok: true, message: status === "DISABLED" ? "Kullanıcı devre dışı; oturumları kapatıldı." : "Kullanıcı yeniden etkin." };
  } catch (e) {
    return failure(e);
  }
}

export async function resetUserMfa(userId: string, _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    if (userId === actor.id) throw new RuleError("Kendi 2FA ayarınızı Hesabım sayfasından yönetin.");
    await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null, mfaLastStep: null } });
    await revokeAllSessions(userId);
    await audit({ actorId: actor.id, action: "user_mfa_reset", entityType: "user", entityId: userId });
    revalidatePath("/ayarlar/kullanicilar");
    return { ok: true, message: "2FA sıfırlandı; kullanıcı bir sonraki girişte yeniden kuracak." };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Hesabım (2FA, oturumlar, tema) ─────────────────────────────

async function currentOrThrow() {
  const user = await getCurrentUser();
  if (!user) throw new ForbiddenError("Oturumunuz sona erdi. Lütfen yeniden giriş yapın.");
  return user;
}

export async function startMfaSetup(_: ActionState): Promise<ActionState> {
  try {
    const user = await currentOrThrow();
    if (user.mfaEnabled) throw new RuleError("İki adımlı doğrulama zaten açık.");
    const secret = generateTotpSecret();
    await prisma.user.update({ where: { id: user.id }, data: { mfaPendingSecretEnc: encrypt(secret, env().DATA_ENCRYPTION_KEY) } });
    revalidatePath("/ayarlar/hesabim");
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

/**
 * Bekleyen anahtarı onaylar: ilk kurulumda 2FA'yı açar, 2FA açıkken anahtarı değiştirir (yenileme).
 * Onaydan sonra eski anahtar silinir; bu cihaz dışındaki oturumlar kapanır.
 */
export async function confirmMfa(_: ActionState, fd: FormData): Promise<ActionState> {
  let rotated = false;
  try {
    const user = await currentOrThrow();
    const rl = await rateLimit(`mfa-setup:${user.id}`, 10, 900);
    if (!rl.ok) throw new RuleError("Çok fazla deneme. 15 dakika sonra tekrar deneyin.");
    const hit = await matchPendingTotp(user.id, String(fd.get("code") ?? ""));
    if (!hit) {
      const pending = await prisma.user.count({ where: { id: user.id, mfaPendingSecretEnc: { not: null } } });
      if (!pending) throw new RuleError("Önce kurulumu başlatın.");
      return { ok: false, errors: { code: "Kod hatalı ya da süresi geçmiş. Uygulamadaki yeni hesabın güncel kodunu girin." } };
    }
    rotated = user.mfaEnabled;
    // Koşullu güncelleme: bekleyen anahtar arada değiştiyse (başka sekmede yeniden başlatıldıysa) onaylanmaz.
    const r = await prisma.user.updateMany({
      where: { id: user.id, mfaPendingSecretEnc: hit.secretEnc },
      data: { mfaEnabled: true, mfaSecretEnc: hit.secretEnc, mfaPendingSecretEnc: null, mfaLastStep: hit.lastStep },
    });
    if (r.count !== 1) throw new RuleError("Kurulum başka bir sekmede değişti. Sayfayı yenileyip tekrar deneyin.");
    const session = await getSession();
    await revokeAllSessions(user.id, session?.id);
    await audit({ actorId: user.id, action: rotated ? "mfa_rotated" : "mfa_enabled", entityType: "user", entityId: user.id });
    revalidatePath("/", "layout");
  } catch (e) {
    return failure(e);
  }
  // Onay formu yerini 2FA ayarlarına bırakır (form durumu kaybolur); sonucu sayfa bildirimi gösterir.
  redirect(`/ayarlar/hesabim?2fa=${rotated ? "yenilendi" : "acildi"}`);
}

/** 2FA açıkken yeni anahtar üretir; güncel kodla başlar. Onaylanana kadar eski anahtar çalışır. */
export async function startMfaRotation(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await currentOrThrow();
    if (!user.mfaEnabled) throw new RuleError("İki adımlı doğrulama kapalı; önce kurulumu yapın.");
    const rl = await rateLimit(`mfa-rotate:${user.id}`, 6, 900);
    if (!rl.ok) throw new RuleError("Çok fazla deneme. 15 dakika sonra tekrar deneyin.");
    if (!(await consumeTotp(user.id, String(fd.get("code") ?? "")))) return { ok: false, errors: { code: "Kod hatalı, süresi geçmiş ya da az önce kullanıldı. Bir sonraki kodu girin." } };
    await prisma.user.update({ where: { id: user.id }, data: { mfaPendingSecretEnc: encrypt(generateTotpSecret(), env().DATA_ENCRYPTION_KEY) } });
    await audit({ actorId: user.id, action: "mfa_rotation_started", entityType: "user", entityId: user.id });
    revalidatePath("/ayarlar/hesabim");
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}

/** Bekleyen kurulumu ya da yenilemeyi bırakır; kayıtlı anahtar (varsa) aynen kalır. */
export async function cancelMfaSetup(_: ActionState): Promise<ActionState> {
  try {
    const user = await currentOrThrow();
    await prisma.user.update({ where: { id: user.id }, data: { mfaPendingSecretEnc: null } });
    revalidatePath("/ayarlar/hesabim");
    return { ok: true, message: user.mfaEnabled ? "Yenileme bırakıldı; mevcut anahtar geçerli." : "Kurulum bırakıldı." };
  } catch (e) {
    return failure(e);
  }
}

export async function disableMfa(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const user = await currentOrThrow();
    if (user.role === "ADMIN" && adminMfaRequired()) throw new RuleError("Yöneticiler için iki adımlı doğrulama zorunlu; kapatılamaz.");
    if (!user.mfaEnabled) throw new RuleError("İki adımlı doğrulama zaten kapalı.");
    if (!(await consumeTotp(user.id, String(fd.get("code") ?? "")))) return { ok: false, errors: { code: "Kod hatalı, süresi geçmiş ya da az önce kullanıldı." } };
    await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null } });
    await audit({ actorId: user.id, action: "mfa_disabled", entityType: "user", entityId: user.id });
    revalidatePath("/ayarlar/hesabim");
    return { ok: true, message: "İki adımlı doğrulama kapatıldı." };
  } catch (e) {
    return failure(e);
  }
}

export async function revokeOtherSessions(_: ActionState): Promise<ActionState> {
  try {
    const user = await currentOrThrow();
    const session = await getSession();
    await revokeAllSessions(user.id, session?.id);
    await audit({ actorId: user.id, action: "sessions_revoked", entityType: "user", entityId: user.id });
    return { ok: true, message: "Diğer tüm oturumlar kapatıldı." };
  } catch (e) {
    return failure(e);
  }
}

export async function setTheme(choice: "light" | "dark" | "system", _: ActionState): Promise<ActionState> {
  const jar = await cookies();
  if (choice === "system") jar.delete(THEME_COOKIE);
  else jar.set(THEME_COOKIE, choice, { path: "/", sameSite: "lax", maxAge: 365 * 86_400, httpOnly: false });
  revalidatePath("/", "layout");
  return { ok: true };
}

// ───────────────────────────── İçerik takvimi ─────────────────────────────

const PLAN_MAX_BYTES = 1_000_000;

export async function importContentPlan(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new RuleError("Bir CSV dosyası seçin.");
    if (file.size > PLAN_MAX_BYTES) throw new RuleError("Dosya 1 MB'tan büyük olamaz.");
    if (!/\.(csv|txt)$/i.test(file.name)) throw new RuleError("Yalnız .csv dosyası yüklenebilir. Excel'de \"Farklı kaydet → CSV UTF-8\" seçin.");
    const text = new TextDecoder("utf-8", { fatal: false }).decode(await file.arrayBuffer());
    const { rows, errors } = parsePlanCsv(text);
    if (errors.length) {
      const list = errors.slice(0, 8).map((e) => `${e.line}. satır: ${e.message}`).join(" · ");
      throw new RuleError(`Dosya içe aktarılmadı (${errors.length} hata). ${list}${errors.length > 8 ? " …" : ""}`);
    }
    if (!rows.length) throw new RuleError("Dosyada içe aktarılacak satır yok.");
    const r = await importPlanRows(project.id, rows);
    await audit({ actorId: actor.id, action: "content_plan_import", entityType: "project", entityId: project.id, summary: `İçerik takvimi içe aktarıldı: ${r.created} yeni, ${r.updated} güncellendi` });
    revalidatePath("/icerik", "layout");
    return { ok: true, message: `${rows.length} satır işlendi: ${r.created} yeni, ${r.updated} güncellendi. Aşamalar site envanterinden hesaplandı.` };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Kritik kontroller ve uyarılar ─────────────────────────────

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

export async function saveAlertSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const raw = { recipients: String(fd.get("recipients") ?? ""), importantPaths: String(fd.get("importantPaths") ?? ""), sitemapDropPercent: String(fd.get("sitemapDropPercent") ?? ""), sslWarnDays: String(fd.get("sslWarnDays") ?? "") };
    const value = {
      recipients: lines(fd.get("recipients")),
      importantPaths: [...new Set(lines(fd.get("importantPaths")).map((p) => normalizeLinkTarget(p) ?? p))],
      sitemapDropPercent: raw.sitemapDropPercent.replace(",", "."),
      sslWarnDays: raw.sslWarnDays,
    };
    try {
      await putSetting(project.id, "alerts", value, actor.id);
    } catch (e) {
      if (e instanceof z.ZodError) {
        // Dizi alanlarındaki hata yolu "recipients.2" gibi gelir: alan adına indir.
        const errors = Object.fromEntries(Object.entries(fieldErrors(e)).map(([k, v]) => [k.split(".")[0], v]));
        return { ok: false, message: "Alanları kontrol edin.", errors, values: raw };
      }
      throw e;
    }
    await audit({ actorId: actor.id, action: "settings_updated", entityType: "setting", entityId: "alerts", after: value });
    revalidatePath("/ayarlar/uyarilar");
    return { ok: true, message: "Uyarı ayarları kaydedildi. Değişiklik bir sonraki kontrolde (her gün 06:15) uygulanır." };
  } catch (e) {
    return failure(e);
  }
}

export async function sendTestAlertMail(_: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const rl = await rateLimit(`alert-test:${actor.id}`, 5, 3600);
    if (!rl.ok) throw new RuleError("Çok sık deneme yapıldı. Biraz sonra tekrar deneyin.");
    const to = await alertRecipients(project.id);
    if (!to.length) throw new RuleError("Alıcı yok: bir e-posta adresi girin veya etkin bir yönetici hesabı olmalı.");
    const sent = await sendMail(to.join(", "), `${project.name}: deneme uyarısı`, "Bu bir deneme e-postasıdır. Site kritik kontrollerinde sorun çıkarsa uyarılar bu adreslere gelecek.").catch(() => {
      throw new RuleError("E-posta gönderilemedi. SMTP ayarlarını kontrol edin.");
    });
    if (!sent) throw new RuleError("E-posta sunucusu (SMTP) ayarlı değil; uyarılar SMTP kurulunca gönderilir.");
    await audit({ actorId: actor.id, action: "alert_test_mail", entityType: "project", entityId: project.id, summary: `Deneme uyarısı: ${to.length} alıcı` });
    return { ok: true, message: `Deneme e-postası gönderildi: ${to.join(", ")}` };
  } catch (e) {
    return failure(e);
  }
}

export async function runChecksNow(_: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const rl = await rateLimit(`checks:${actor.id}`, 10, 3600);
    if (!rl.ok) throw new RuleError("Çok sık kontrol istendi. Biraz sonra tekrar deneyin.");
    const pending = await prisma.job.findFirst({ where: { projectId: project.id, type: "site.checks", status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
    if (pending) return { ok: true, message: "Kontrol zaten sırada veya çalışıyor." };
    await enqueue({ type: "site.checks", projectId: project.id, createdById: actor.id, maxAttempts: 1 });
    await audit({ actorId: actor.id, action: "job_run_manual", entityType: "job", entityId: "site.checks", summary: "Kritik kontroller elle başlatıldı" });
    revalidatePath("/ayarlar/uyarilar");
    return { ok: true, message: "Kontroller kuyruğa alındı; yaklaşık yarım dakika içinde sonuç bu sayfada görünür." };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────────── Google (hizmet hesabı) ─────────────────────────────

const SA_MAX_BYTES = 20_000;

async function setGoogleStatus(projectId: string) {
  const hasKey = Boolean(await getSecretValue(projectId, SERVICE_ACCOUNT_KEY));
  const rows = await prisma.integration.findMany({ where: { projectId, kind: { in: ["GSC", "GA4"] } } });
  for (const r of rows) {
    const c = (r.config ?? {}) as Record<string, unknown>;
    const target = r.kind === "GSC" ? c.property : c.propertyId;
    const status = !hasKey || !target ? "NOT_CONFIGURED" : r.status === "OK" ? "OK" : "CONFIGURED";
    if (status !== r.status) await prisma.integration.update({ where: { id: r.id }, data: { status } });
  }
}

/** Hizmet hesabı JSON anahtarı: dosya yükleme veya yapıştırma. Doğrulanır, şifreli saklanır, bir daha gösterilmez. */
export async function saveGoogleServiceAccount(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const file = fd.get("file");
    let text = String(fd.get("json") ?? "").trim();
    if (file instanceof File && file.size > 0) {
      if (file.size > SA_MAX_BYTES) throw new RuleError("Dosya çok büyük; Google hizmet hesabı anahtarı birkaç KB olur.");
      text = new TextDecoder().decode(await file.arrayBuffer()).trim();
    }
    if (!text) throw new RuleError("Anahtar dosyasını seçin veya içeriğini yapıştırın.");
    if (text.length > SA_MAX_BYTES) throw new RuleError("İçerik çok uzun.");
    let sa;
    try {
      sa = parseServiceAccount(text);
    } catch (e) {
      if (e instanceof GoogleError) throw new RuleError(e.message);
      throw e;
    }
    await setSecret(project.id, SERVICE_ACCOUNT_KEY, JSON.stringify(sa), actor.id);
    // Hizmet hesabı e-postası gizli değildir: Search Console / GA4'e kullanıcı olarak eklenecek adres.
    const gsc = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId: project.id, kind: "GSC" } } });
    await prisma.integration.update({ where: { id: gsc.id }, data: { lastError: null, config: { ...((gsc.config as object) ?? {}), clientEmail: sa.client_email } } });
    await setGoogleStatus(project.id);
    await audit({ actorId: actor.id, action: "integration_secret_saved", entityType: "integration", entityId: "GSC", summary: `Google hizmet hesabı anahtarı kaydedildi (${sa.client_email})` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: `Anahtar kaydedildi. Bu e-postayı Search Console'a ve GA4'e kullanıcı olarak ekleyin: ${sa.client_email}` };
  } catch (e) {
    return failure(e);
  }
}

export async function clearGoogleServiceAccount(_: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    await deleteSecrets(project.id, [SERVICE_ACCOUNT_KEY]);
    await prisma.integration.updateMany({ where: { projectId: project.id, kind: { in: ["GSC", "GA4"] } }, data: { status: "NOT_CONFIGURED", lastError: null } });
    await audit({ actorId: actor.id, action: "integration_cleared", entityType: "integration", entityId: "GSC", summary: "Google hizmet hesabı anahtarı silindi" });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: "Anahtar silindi. Google verisi çekimi durdu (eski veriler korunur)." };
  } catch (e) {
    return failure(e);
  }
}

const gscPropertySchema = z.object({
  property: z
    .string()
    .trim()
    .refine((v) => /^sc-domain:[a-z0-9.-]+$/i.test(v) || /^https?:\/\/[^\s]+\/$/.test(v), "Biçim: sc-domain:bifiresomine.com veya https://www.bifiresomine.com/ (sonda / ile)."),
});
const ga4PropertySchema = z.object({ propertyId: z.string().trim().regex(/^\d{6,12}$/, "Yalnız rakamlardan oluşan mülk kimliği (ör. 412345678). G- ile başlayan ölçüm kimliği değil.") });

export async function saveGoogleProperty(kindRaw: "GSC" | "GA4", _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const kind = kindRaw === "GA4" ? "GA4" : "GSC";
    const o = formObject(fd);
    const parsed = kind === "GSC" ? gscPropertySchema.safeParse(o) : ga4PropertySchema.safeParse(o);
    if (!parsed.success) return { ok: false, message: "Alanı kontrol edin.", errors: fieldErrors(parsed.error), values: o };
    const row = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId: project.id, kind } } });
    const config = { ...((row.config as Record<string, unknown>) ?? {}), ...parsed.data };
    const changed = JSON.stringify((row.config as Record<string, unknown>)?.[kind === "GSC" ? "property" : "propertyId"]) !== JSON.stringify(Object.values(parsed.data)[0]);
    // Mülk değişirse geçmiş veri yeniden çekilir.
    if (changed) delete (config as Record<string, unknown>).backfilledAt;
    await prisma.integration.update({ where: { id: row.id }, data: { config: config as Prisma.InputJsonValue, lastError: null, ...(changed ? { status: "CONFIGURED" } : {}) } });
    await setGoogleStatus(project.id);
    await audit({ actorId: actor.id, action: "integration_config_saved", entityType: "integration", entityId: kind, summary: `${kind} mülkü: ${Object.values(parsed.data)[0]}` });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: "Kaydedildi. \"Bağlantıyı test et\" ile erişimi doğrulayın." };
  } catch (e) {
    return failure(e);
  }
}

export async function testGoogle(kindRaw: "GSC" | "GA4" | "PAGESPEED", _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const kind = (["GSC", "GA4", "PAGESPEED"] as const).includes(kindRaw) ? kindRaw : "GSC";
    const rl = await rateLimit(`test:${kind}:${actor.id}`, 10, 3600);
    if (!rl.ok) throw new RuleError("Çok sık test edildi. Bir saat sonra tekrar deneyin.");
    const row = await prisma.integration.findUniqueOrThrow({ where: { projectId_kind: { projectId: project.id, kind } } });
    const config = (row.config ?? {}) as Record<string, string | undefined>;
    const done = async (ok: boolean, message: string) => {
      await prisma.integration.update({ where: { id: row.id }, data: ok ? { status: "OK", lastError: null, lastCheckedAt: new Date() } : { status: "ERROR", lastError: message.slice(0, 500), lastCheckedAt: new Date() } });
      await audit({ actorId: actor.id, action: "integration_tested", entityType: "integration", entityId: kind, summary: ok ? "Başarılı" : `Hata: ${message.slice(0, 200)}` });
      revalidatePath("/ayarlar/entegrasyonlar");
      revalidatePath("/");
      return { ok, message };
    };
    try {
      if (kind === "PAGESPEED") {
        const key = await getSecretValue(project.id, secretKey("PAGESPEED", "apiKey"));
        if (!key) throw new RuleError("Önce API anahtarını kaydedin.");
        const m = await runPagespeed(project.siteUrl, "mobile", key);
        return await done(true, `Ölçüm çalışıyor: ana sayfa mobil performans ${m.performance ?? "—"}/100.`);
      }
      const sa = await loadServiceAccount(project.id).catch((e) => {
        throw new RuleError(e instanceof Error ? e.message : "Anahtar okunamadı.");
      });
      if (kind === "GSC") {
        const sites = await listGscSites(sa);
        if (!config.property) {
          const list = sites.map((s) => s.siteUrl).join(", ");
          return { ok: true, message: sites.length ? `Anahtar çalışıyor. Erişilen mülkler: ${list}. Birini mülk alanına yazıp kaydedin.` : `Anahtar çalışıyor ama hiçbir mülke erişim yok. ${sa.client_email} adresini Search Console'a kullanıcı olarak ekleyin.` };
        }
        const hit = sites.find((s) => s.siteUrl === config.property);
        if (!hit) return await done(false, `"${config.property}" mülküne erişim yok. ${sa.client_email} adresini bu mülke kullanıcı olarak ekleyin.${sites.length ? ` Erişilen mülkler: ${sites.map((s) => s.siteUrl).join(", ")}` : ""}`);
        return await done(true, `Bağlantı çalışıyor: ${hit.siteUrl} (yetki: ${hit.permissionLevel}). İlk senkronda 16 aylık geçmiş çekilir.`);
      }
      if (!config.propertyId) throw new RuleError("Önce GA4 mülk kimliğini kaydedin.");
      const events = await listGa4KeyEvents(sa, config.propertyId);
      return await done(true, events.length ? `Bağlantı çalışıyor. GA4'te temel etkinlikler: ${events.join(", ")}.` : "Bağlantı çalışıyor ama GA4'te hiç temel etkinlik (dönüşüm) tanımlı değil; WhatsApp/telefon/form tıklamaları dönüşüm olarak sayılmıyor.");
    } catch (e) {
      if (e instanceof GoogleError) return await done(false, e.message);
      throw e;
    }
  } catch (e) {
    return failure(e);
  }
}

const GOOGLE_JOBS = { GSC: ["google.gsc", "google.inspect"], GA4: ["google.ga4"], PAGESPEED: ["google.psi"] } as const;

export async function syncGoogleNow(kindRaw: "GSC" | "GA4" | "PAGESPEED", _: ActionState): Promise<ActionState> {
  try {
    const actor = await assertAdmin();
    const project = await getProject();
    const types = GOOGLE_JOBS[kindRaw] ?? GOOGLE_JOBS.GSC;
    const rl = await rateLimit(`gsync:${kindRaw}:${actor.id}`, 10, 3600);
    if (!rl.ok) throw new RuleError("Çok sık istendi. Biraz sonra tekrar deneyin.");
    let queued = 0;
    for (const type of types) {
      const pending = await prisma.job.findFirst({ where: { projectId: project.id, type, status: { in: ["PENDING", "PROCESSING", "RETRY"] } }, select: { id: true } });
      if (pending) continue;
      await enqueue({ type, projectId: project.id, createdById: actor.id, maxAttempts: 1 });
      queued++;
    }
    await audit({ actorId: actor.id, action: "job_run_manual", entityType: "job", entityId: types.join(","), summary: "Google senkronu elle başlatıldı" });
    revalidatePath("/ayarlar/entegrasyonlar");
    return { ok: true, message: queued ? "Kuyruğa alındı. İlk senkron 16 aylık geçmişi çektiği için birkaç dakika sürebilir." : "Zaten sırada veya çalışıyor." };
  } catch (e) {
    return failure(e);
  }
}
