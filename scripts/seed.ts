/**
 * Kurulum verisi (idempotent; tekrar çalıştırmak güvenlidir, mevcut değerleri ezmez):
 *   - Bifire projesi (www.bifiresomine.com)
 *   - Her entegrasyon için "Bağlanmadı" satırı
 *   - Bu fazda işleyicisi olan zamanlayıcılar
 * Çalıştırma: npm run db:seed
 */
import "dotenv/config";
import type { IntegrationKind, ScheduleKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { INTEGRATIONS } from "@/lib/integrations/catalog";
import { nextRunAt } from "@/lib/jobs/schedule-time";
import { PRIMARY_PROJECT_SLUG } from "@/lib/project";

type ScheduleSeed = {
  key: string;
  jobType: string;
  label: string;
  kind: ScheduleKind;
  hour?: number;
  minute?: number;
  weekday?: number;
  dayOfMonth?: number;
  intervalMinutes?: number;
  paid?: boolean;
};

const SCHEDULES: ScheduleSeed[] = [
  { key: "site-inventory", jobType: "site.inventory", label: "Site envanteri senkronu", kind: "DAILY", hour: 6, minute: 0 },
  { key: "site-checks", jobType: "site.checks", label: "Kritik kontroller", kind: "DAILY", hour: 6, minute: 15 },
  { key: "site-crawl", jobType: "site.crawl", label: "Tam site taraması", kind: "WEEKLY", weekday: 7, hour: 2, minute: 0 },
  { key: "google-gsc", jobType: "google.gsc", label: "Search Console verisi", kind: "DAILY", hour: 7, minute: 0 },
  { key: "google-ga4", jobType: "google.ga4", label: "GA4 organik verisi", kind: "DAILY", hour: 7, minute: 10 },
  { key: "google-inspect", jobType: "google.inspect", label: "URL Denetimi (indeks durumu)", kind: "DAILY", hour: 7, minute: 30 },
  { key: "bing-sync", jobType: "bing.sync", label: "Bing Webmaster verisi", kind: "DAILY", hour: 7, minute: 45 },
  { key: "google-psi", jobType: "google.psi", label: "PageSpeed ölçümü", kind: "WEEKLY", weekday: 7, hour: 5, minute: 0 },
  { key: "content-external", jobType: "content.external", label: "Dış yayın bağlantı kontrolü", kind: "WEEKLY", weekday: 1, hour: 6, minute: 30 },
  { key: "report-weekly", jobType: "report.weekly", label: "Haftalık rapor (e-posta + PDF)", kind: "WEEKLY", weekday: 1, hour: 8, minute: 0 },
  { key: "serp-weekly", jobType: "serp.post", label: "Sıralama ölçümü (organik + harita)", kind: "WEEKLY", weekday: 7, hour: 3, minute: 0, paid: true },
  { key: "ai-weekly", jobType: "ai.run", label: "AI görünürlüğü testi (4 model)", kind: "WEEKLY", weekday: 7, hour: 4, minute: 0, paid: true },
  { key: "backlinks-weekly", jobType: "backlinks.weekly", label: "Backlink verisi (Bifire + 5 rakip)", kind: "WEEKLY", weekday: 7, hour: 5, minute: 0, paid: true },
  { key: "backlinks-gap", jobType: "backlinks.gap", label: "Bağlantı fırsatları (aylık)", kind: "MONTHLY", dayOfMonth: 3, hour: 3, minute: 0, paid: true },
  { key: "labs-opportunities", jobType: "labs.opportunities", label: "Kelime fırsatları (aylık, Labs)", kind: "MONTHLY", dayOfMonth: 4, hour: 3, minute: 0, paid: true },
  { key: "content-mentions", jobType: "content.mentions", label: "Web'de marka anılmaları (aylık, Content Analysis)", kind: "MONTHLY", dayOfMonth: 1, hour: 7, minute: 0, paid: true },
  { key: "keywords-volume", jobType: "keywords.volume", label: "Aylık arama hacmi (Google Ads)", kind: "MONTHLY", dayOfMonth: 2, hour: 3, minute: 0, paid: true },
  { key: "report-monthly", jobType: "report.monthly", label: "Aylık rapor (e-posta + PDF)", kind: "MONTHLY", dayOfMonth: 1, hour: 9, minute: 0 },
  { key: "gbp-weekly", jobType: "gbp.weekly", label: "İşletme profilleri ve yorumlar", kind: "WEEKLY", weekday: 7, hour: 6, minute: 0, paid: true },
  { key: "dataforseo-balance", jobType: "dataforseo.balance", label: "DataForSEO bakiye kontrolü", kind: "DAILY", hour: 6, minute: 0 },
  { key: "maintenance-cleanup", jobType: "maintenance.cleanup", label: "Bakım: süresi dolmuş kayıtları temizle", kind: "DAILY", hour: 3, minute: 30 },
];

const RETIRED_SCHEDULES = ["crm-summary"];
const RETIRED_INTEGRATIONS: IntegrationKind[] = ["CRM"];

async function main() {
  const project = await prisma.project.upsert({
    where: { slug: PRIMARY_PROJECT_SLUG },
    create: { slug: PRIMARY_PROJECT_SLUG, name: "Bifire Şömine", siteUrl: "https://www.bifiresomine.com" },
    update: {},
  });

  for (const i of INTEGRATIONS) {
    await prisma.integration.upsert({
      where: { projectId_kind: { projectId: project.id, kind: i.kind } },
      create: { projectId: project.id, kind: i.kind },
      update: {},
    });
  }

  // Kapsamdan çıkarılan kaynaklar (Faz 5: CRM entegrasyonu yok). Geçmiş veri tabloları (crm_days) silinmez.
  await prisma.schedule.deleteMany({ where: { projectId: project.id, key: { in: RETIRED_SCHEDULES } } });
  await prisma.secret.deleteMany({ where: { projectId: project.id, key: { startsWith: "crm." } } });
  await prisma.integration.deleteMany({ where: { projectId: project.id, kind: { in: RETIRED_INTEGRATIONS } } });

  const now = new Date();
  for (const s of SCHEDULES) {
    await prisma.schedule.upsert({
      where: { projectId_key: { projectId: project.id, key: s.key } },
      create: { projectId: project.id, ...s, paid: s.paid ?? false, nextRunAt: nextRunAt(s, now) },
      update: { label: s.label, jobType: s.jobType },
    });
  }

  console.log(`Kurulum verisi hazır: proje=${project.name} entegrasyon=${INTEGRATIONS.length} zamanlayıcı=${SCHEDULES.length}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
