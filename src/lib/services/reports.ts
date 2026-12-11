import type { Prisma, ReportKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { mailConfigured, sendMail, type MailAttachment } from "@/lib/mailer";
import type { GeneralReport } from "@/lib/reports/general";
import { renderGeneralEmail } from "@/lib/reports/general-email";
import { lastCompletedMonth, type MonthlyReport } from "@/lib/reports/monthly";
import { renderMonthlyEmail } from "@/lib/reports/monthly-email";
import { renderReportPdfIsolated } from "@/lib/reports/pdf";
import { sectionsToTables, weeklyCoreSections } from "@/lib/reports/export";
import { generalSections } from "@/lib/reports/general";
import { monthlySections } from "@/lib/reports/monthly";
import { dayDate, lastCompletedWeek, type ReportAction, type WeeklyReport } from "@/lib/reports/weekly";
import { renderWeeklyEmail } from "@/lib/reports/weekly-email";
import { alertRecipients } from "./checks";
import { buildMonthlyReport } from "./report-monthly";
import { buildWeeklyReport } from "./report-weekly";

/**
 * Haftalık, aylık rapor ve genel analiz: üret → dondur (reports.data) → gönder. Gönderim dondurulmuş veriden yapılır;
 * aynı rapor tekrar gönderilse de içerik değişmez. Worker ve panel ortak kullanır (next/* yok).
 */

export const asWeekly = (data: Prisma.JsonValue) => data as unknown as WeeklyReport;

export const asMonthly = (data: Prisma.JsonValue) => data as unknown as MonthlyReport;

export const asGeneral = (data: Prisma.JsonValue) => data as unknown as GeneralReport;

/** Dondurulmuş rapor verisi, türüyle birlikte. */
export type StoredReport = { kind: "WEEKLY"; data: WeeklyReport } | { kind: "MONTHLY"; data: MonthlyReport } | { kind: "GENERAL"; data: GeneralReport };
export const readReport = (kind: ReportKind, data: Prisma.JsonValue): StoredReport =>
  kind === "MONTHLY" ? { kind, data: asMonthly(data) } : kind === "GENERAL" ? { kind, data: asGeneral(data) } : { kind: "WEEKLY", data: asWeekly(data) };

export function reportFileName(r: StoredReport) {
  if (r.kind === "GENERAL") return `bifire-seo-genel-analiz-${r.data.period.start}.pdf`;
  return r.kind === "MONTHLY" ? `bifire-seo-aylik-${r.data.period.start.slice(0, 7)}.pdf` : `bifire-seo-haftalik-${r.data.period.start}_${r.data.period.end}.pdf`;
}

/** Excel/CSV için raporun tabloları (dondurulmuş veriden; her indirmede aynı). */
export function reportTables(r: StoredReport) {
  const sections = r.kind === "GENERAL" ? generalSections(r.data) : r.kind === "MONTHLY" ? monthlySections(r.data) : weeklyCoreSections(r.data);
  return sectionsToTables(sections);
}

/** E-posta/panel görünümü (türüne göre). */
export function renderReport(r: StoredReport, opts: { reportUrl?: string | null; inPanel?: boolean } = {}) {
  if (r.kind === "GENERAL") return renderGeneralEmail(r.data, opts);
  return r.kind === "MONTHLY" ? renderMonthlyEmail(r.data, opts) : renderWeeklyEmail(r.data, opts);
}

/** Raporun önerdiği işler (haftalık: "önerilen işler", aylık: "gelecek ay öncelikleri"). */
export const reportActions = (r: StoredReport): ReportAction[] => (r.kind === "MONTHLY" ? r.data.priorities : r.data.actions) ?? [];

export function reportUrl(id: string) {
  const base = env().APP_URL.replace(/\/+$/, "");
  return base ? `${base}/raporlar/${id}` : null;
}

export async function createMonthlyReport(projectId: string, opts: { trigger: "SCHEDULED" | "MANUAL"; createdById?: string | null; now?: Date }) {
  const data = await buildMonthlyReport(projectId, opts.now ?? new Date());
  return prisma.report.create({
    data: {
      projectId,
      kind: "MONTHLY",
      trigger: opts.trigger,
      periodStart: dayDate(data.period.start),
      periodEnd: dayDate(data.period.end),
      data: data as unknown as Prisma.InputJsonValue,
      createdById: opts.createdById ?? null,
    },
  });
}

export async function createWeeklyReport(projectId: string, opts: { trigger: "SCHEDULED" | "MANUAL"; createdById?: string | null; now?: Date }) {
  const data = await buildWeeklyReport(projectId, opts.now ?? new Date());
  return prisma.report.create({
    data: {
      projectId,
      kind: "WEEKLY",
      trigger: opts.trigger,
      periodStart: dayDate(data.period.start),
      periodEnd: dayDate(data.period.end),
      data: data as unknown as Prisma.InputJsonValue,
      createdById: opts.createdById ?? null,
    },
  });
}

/** Raporu dondurulmuş verisinden e-postayla gönderir; sonucu rapora yazar. PDF üretilemezse PDF'siz gönderir. */
export async function deliverReport(reportId: string, to: string[]) {
  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId } });
  const r = readReport(report.kind, report.data);
  if (!to.length) {
    await prisma.report.update({ where: { id: reportId }, data: { sendError: "Alıcı yok." } });
    return { sent: false, reason: "Alıcı yok." };
  }
  if (!mailConfigured()) {
    await prisma.report.update({ where: { id: reportId }, data: { sendError: "E-posta sunucusu (SMTP) ayarlı değil." } });
    return { sent: false, reason: "SMTP ayarlı değil." };
  }
  const mail = renderReport(r, { reportUrl: reportUrl(reportId) });
  let attachments: MailAttachment[] = [];
  let pdfError: string | null = null;
  try {
    attachments = [{ filename: reportFileName(r), content: await renderReportPdfIsolated(r.data), contentType: "application/pdf" }];
  } catch (e) {
    pdfError = e instanceof Error ? e.message : "PDF üretilemedi.";
  }
  try {
    await sendMail(to.join(", "), mail.subject, mail.text, mail.html, attachments);
  } catch (e) {
    const reason = `Gönderilemedi: ${e instanceof Error ? e.message.slice(0, 200) : "bilinmeyen hata"}`;
    await prisma.report.update({ where: { id: reportId }, data: { sendError: reason } });
    throw new Error(reason);
  }
  await prisma.report.update({ where: { id: reportId }, data: { sentAt: new Date(), sentTo: to, sendError: pdfError ? `PDF eklenemedi: ${pdfError}` : null } });
  return { sent: true, recipients: to.length, pdf: !pdfError };
}

/**
 * Zamanlanmış haftalık rapor (pazartesi 08:00). Aynı dönem için zamanlanmış rapor zaten varsa yenisi üretilmez;
 * gönderilmemişse yalnız gönderim tekrar denenir (iş tekrar denendiğinde çift rapor/çift e-posta olmaz).
 */
export async function runScheduledWeekly(projectId: string, now = new Date()) {
  const week = lastCompletedWeek(now);
  const existing = await prisma.report.findFirst({ where: { projectId, kind: "WEEKLY", trigger: "SCHEDULED", periodStart: week.start }, orderBy: { createdAt: "asc" } });
  const report = existing ?? (await createWeeklyReport(projectId, { trigger: "SCHEDULED", now }));
  if (report.sentAt) return { reportId: report.id, reused: true, sent: false, reason: "Zaten gönderildi." };
  const to = await alertRecipients(projectId);
  const mail = await deliverReport(report.id, to);
  return { reportId: report.id, reused: Boolean(existing), ...mail };
}

/** Zamanlanmış aylık rapor (ayın 1'i 09:00), önceki takvim ayı. Haftalıkla aynı tekrar koruması. */
export async function runScheduledMonthly(projectId: string, now = new Date()) {
  const month = lastCompletedMonth(now);
  const existing = await prisma.report.findFirst({ where: { projectId, kind: "MONTHLY", trigger: "SCHEDULED", periodStart: month.start }, orderBy: { createdAt: "asc" } });
  const report = existing ?? (await createMonthlyReport(projectId, { trigger: "SCHEDULED", now }));
  if (report.sentAt) return { reportId: report.id, reused: true, sent: false, reason: "Zaten gönderildi." };
  const to = await alertRecipients(projectId);
  const mail = await deliverReport(report.id, to);
  return { reportId: report.id, reused: Boolean(existing), ...mail };
}
