import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { collectReviews, runWeeklyGbp } from "@/lib/services/gbp";
import { checkDataForSeoAccount } from "@/lib/services/dataforseo-account";
import { notifyAlerts, runChecks } from "@/lib/services/checks";
import { GoogleNotConfigured, inspectBatch, runPagespeedBatch, syncAnalytics, syncSearchConsole } from "@/lib/services/google";
import { CrawlBusy, runCrawl } from "@/lib/services/crawl";
import { verifyTasksFromSources } from "@/lib/services/tasks";
import { syncInventory } from "@/lib/services/inventory";
import { runVolumeFetch } from "@/lib/services/volume";
import { aiRunIdFrom, continueRun, processRun, runScheduledAi } from "@/lib/services/ai";
import { blRunIdFrom, runGap, runScheduledBacklinks, runWeekly } from "@/lib/services/backlinks";
import { runScheduledMonthly, runScheduledWeekly } from "@/lib/services/reports";
import { analysisIdFrom, failGeneral, runGeneral } from "@/lib/services/general";
import { BingNotConfigured, syncBing } from "@/lib/services/bing";
import { syncBudgetAlerts } from "@/lib/services/budget";
import { runExternalChecks } from "@/lib/services/external";
import { pilotIdFrom, runPilot } from "@/lib/services/mentions-pilot";
import { labsRunIdFrom, runLabs, runScheduledLabs } from "@/lib/services/labs";
import { analysisRunIdFrom, runAnalysis, runScheduledMentions } from "@/lib/services/analysis-runs";
import { EndpointDisabled } from "@/lib/services/dataforseo-client";
import { DataForSeoNotConfigured, RunRefused, collectRun, runIdFrom, runLive, runScheduledSerp, scheduleCollect } from "@/lib/services/serp";

import type { ClaimedJob } from "./queue";

/**
 * İş işleyicileri. Her işleyici:
 *  - sonucu (küçük JSON) döndürür → jobs.result
 *  - çalıştırılmaması gerekiyorsa `skip(reason)` fırlatır → SKIPPED (hata sayılmaz, tekrar denenmez)
 *  - hata fırlatırsa tekrar denenir (maxAttempts sonra DEAD_LETTER)
 * `paid: true` işleyiciler çalışmadan önce bakiye eşiği kontrolünden geçer (runner.ts).
 * next/* içe aktarılmaz (worker sürecinde çalışır).
 */
export class SkipJob extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkipJob";
  }
}

export type JobHandler = {
  label: string;
  paid: boolean;
  run: (job: ClaimedJob) => Promise<Prisma.InputJsonValue | null>;
};

/** Kurulmamış Google kaynağı hata değil: iş atlanır (SKIPPED). */
async function google(fn: () => Promise<Prisma.InputJsonValue>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof GoogleNotConfigured) throw new SkipJob(e.message);
    throw e;
  }
}

function requireProject(job: ClaimedJob) {
  if (!job.projectId) throw new Error("İş bir projeye bağlı değil.");
  return job.projectId;
}

export const handlers: Record<string, JobHandler> = {
  "site.inventory": {
    label: "Site envanteri senkronu",
    paid: false,
    run: async (job) => {
      const r = await syncInventory(requireProject(job));
      return r;
    },
  },
  "google.gsc": {
    label: "Search Console verisi",
    paid: false,
    run: (job) => google(() => syncSearchConsole(requireProject(job), { jobId: job.id })),
  },
  "google.inspect": {
    label: "URL Denetimi (indeks durumu)",
    paid: false,
    run: (job) => google(() => inspectBatch(requireProject(job), { jobId: job.id })),
  },
  "google.ga4": {
    label: "GA4 organik verisi",
    paid: false,
    run: (job) => google(() => syncAnalytics(requireProject(job), { jobId: job.id })),
  },
  "google.psi": {
    label: "PageSpeed ölçümü",
    paid: false,
    run: (job) => google(() => runPagespeedBatch(requireProject(job), { jobId: job.id })),
  },
  "bing.sync": {
    label: "Bing Webmaster verisi",
    paid: false,
    run: async (job) => {
      try {
        return await syncBing(requireProject(job), { jobId: job.id });
      } catch (e) {
        if (e instanceof BingNotConfigured) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "mentions.pilot": {
    label: "LLM Mentions pilotu (AI Overview)",
    paid: true,
    run: async (job) => {
      const pilotId = pilotIdFrom(job.payload);
      if (!pilotId) throw new SkipJob("Pilot kimliği yok.");
      try {
        return await runPilot(pilotId, job.id);
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "report.weekly": {
    label: "Haftalık rapor",
    paid: false,
    run: async (job) => runScheduledWeekly(requireProject(job)),
  },
  "report.monthly": {
    label: "Aylık rapor",
    paid: false,
    run: async (job) => runScheduledMonthly(requireProject(job)),
  },
  // Ücret onay anında kontrol edildi (requestGeneral); iş yalnız açılmış çalıştırmaları yürütür.
  "report.general": {
    label: "Genel analiz",
    paid: false,
    run: async (job) => {
      const id = analysisIdFrom(job.payload);
      if (!id) throw new SkipJob("Analiz kimliği yok.");
      try {
        return (await runGeneral(id, job.id)) as Prisma.InputJsonValue;
      } catch (e) {
        if (job.attempts >= job.maxAttempts) await failGeneral(id, e instanceof Error ? e.message : "Rapor kurulamadı.");
        throw e;
      }
    },
  },
  "site.checks": {
    label: "Kritik kontroller",
    paid: false,
    run: async (job) => {
      const projectId = requireProject(job);
      const r = await runChecks(projectId);
      return { ...r, tasks: await verifyTasksFromSources(projectId, "checks") };
    },
  },
  "site.crawl": {
    label: "Tam site taraması",
    paid: false,
    run: async (job) => {
      try {
        const projectId = requireProject(job);
        const r = await runCrawl(projectId, { jobId: job.id });
        return { ...r, tasks: await verifyTasksFromSources(projectId, "crawl") };
      } catch (e) {
        if (e instanceof CrawlBusy) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "keywords.volume": {
    label: "Aylık arama hacmi (DataForSEO)",
    paid: true,
    run: async (job) => {
      try {
        return await runVolumeFetch(requireProject(job), job.id);
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "serp.post": {
    label: "Sıralama ölçümü (DataForSEO)",
    paid: true,
    run: async (job) => {
      try {
        return await runScheduledSerp(requireProject(job), job.id);
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "serp.collect": {
    label: "Sıralama sonuçlarını topla",
    paid: false, // tasks_ready ve task_get ücretsiz
    run: async (job) => {
      const runId = runIdFrom(job.payload);
      try {
        const r = await collectRun(runId);
        if (!r.finished) await scheduleCollect(requireProject(job), runId);
        return r;
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "serp.live": {
    label: "Şimdi ölç (canlı)",
    paid: true,
    run: async (job) => {
      const runId = runIdFrom(job.payload);
      try {
        return await runLive(runId, job.id);
      } catch (e) {
        // İş tek denemelik: çalıştırma açık kalmasın.
        await prisma.serpTask.updateMany({ where: { runId, status: "PENDING" }, data: { status: "FAILED", error: e instanceof Error ? e.message : "Hata" } });
        await prisma.serpRun.update({ where: { id: runId }, data: { status: "FAILED", finishedAt: new Date(), error: e instanceof Error ? e.message.slice(0, 300) : "Hata" } });
        if (e instanceof DataForSeoNotConfigured) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "ai.run": {
    label: "AI görünürlüğü testi (DataForSEO)",
    paid: true,
    run: async (job) => {
      const projectId = requireProject(job);
      const runId = aiRunIdFrom(job.payload);
      try {
        if (!runId) return await runScheduledAi(projectId, job.id);
        const r = await processRun(runId, job.id);
        if (!r.finished) await continueRun(projectId, runId);
        return r;
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "content.external": {
    label: "Dış yayın bağlantı kontrolü",
    paid: false,
    run: async (job) => {
      const projectId = requireProject(job);
      const r = await runExternalChecks(projectId, job.id);
      await notifyAlerts(projectId);
      return r;
    },
  },
  "backlinks.weekly": {
    label: "Backlink verisi (DataForSEO)",
    paid: true,
    run: async (job) => {
      const runId = blRunIdFrom(job.payload);
      try {
        return runId ? await runWeekly(runId, job.id) : await runScheduledBacklinks(requireProject(job), job.id, "WEEKLY");
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "backlinks.gap": {
    label: "Bağlantı fırsatları (DataForSEO)",
    paid: true,
    run: async (job) => {
      const runId = blRunIdFrom(job.payload);
      try {
        return runId ? await runGap(runId, job.id) : await runScheduledBacklinks(requireProject(job), job.id, "GAP");
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "labs.opportunities": {
    label: "Kelime fırsatları (DataForSEO Labs)",
    paid: true,
    run: async (job) => {
      const runId = labsRunIdFrom(job.payload);
      try {
        return runId ? await runLabs(runId, job.id) : await runScheduledLabs(requireProject(job), job.id);
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "analysis.run": {
    label: "Tek istekli analiz (Labs rakip / Content Analysis)",
    paid: true,
    run: async (job) => {
      const runId = analysisRunIdFrom(job.payload);
      if (!runId) throw new SkipJob("İş yükünde runId yok.");
      return runAnalysis(runId, job.id);
    },
  },
  "content.mentions": {
    label: "Web'de marka anılmaları (aylık, Content Analysis)",
    paid: true,
    run: async (job) => {
      try {
        return await runScheduledMentions(requireProject(job), job.id);
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused || e instanceof EndpointDisabled) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "gbp.weekly": {
    label: "İşletme profilleri ve yorumlar (DataForSEO)",
    paid: true,
    run: async (job) => {
      try {
        return await runWeeklyGbp(requireProject(job), job.id);
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured || e instanceof RunRefused) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "gbp.collect": {
    label: "Google yorumlarını topla",
    paid: false, // task_get ücretsiz
    run: async (job) => {
      try {
        return await collectReviews(requireProject(job));
      } catch (e) {
        if (e instanceof DataForSeoNotConfigured) throw new SkipJob(e.message);
        throw e;
      }
    },
  },
  "dataforseo.balance": {
    label: "DataForSEO bakiye kontrolü",
    paid: false, // user_data ucu ücretsiz
    run: async (job) => {
      const projectId = requireProject(job);
      // Bütçe eşikleri bakiye okunamasa da kontrol edilir (harcama panelin kendi kaydından gelir).
      const budget = await syncBudgetAlerts(projectId);
      if (budget.opened) await notifyAlerts(projectId);
      const r = await checkDataForSeoAccount(projectId, job.id);
      if (!r.ok && r.notConfigured) throw new SkipJob(r.error);
      if (!r.ok) throw new Error(r.error);
      return { balanceUsd: r.balanceUsd, budgetAlerts: budget };
    },
  },
  "maintenance.cleanup": {
    label: "Bakım: süresi dolmuş kayıtları temizle",
    paid: false,
    run: async () => {
      const now = new Date();
      const [sessions, tokens, buckets, jobs] = await prisma.$transaction([
        prisma.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } }, { revokedAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } }] } }),
        prisma.authToken.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } } }),
        prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lt: now } } }),
        // Başarılı/atlanan iş kayıtları 90 gün tutulur; hatalılar incelemek için kalır.
        prisma.job.deleteMany({ where: { status: { in: ["SUCCESS", "SKIPPED"] }, completedAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } } }),
      ]);
      return { sessions: sessions.count, tokens: tokens.count, rateBuckets: buckets.count, jobs: jobs.count };
    },
  },
};

export const handlerLabel = (type: string) => handlers[type]?.label ?? type;
