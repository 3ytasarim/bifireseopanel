import type { Metadata } from "next";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { AiStatus } from "@/components/ai-status";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { PLATFORM_LABEL, PLATFORMS } from "@/lib/ai/core";
import { runOverview, trend } from "@/lib/services/ai-view";
import { AiCell } from "./cell";
import { AiTabs } from "./tabs";

const mod = MODULES["ai-gorunurlugu"];
export const metadata: Metadata = { title: mod.title };

const pct = (n: number, d: number) => (d ? `%${Math.round((n / d) * 100)}` : "—");

export default async function AiOverviewPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const [promptCount, overview, history] = await Promise.all([prisma.aiPrompt.count({ where: { projectId: project.id, active: true } }), runOverview(project.id), trend(project.id)]);

  return (
    <>
      <PageHeader eyebrow={mod.eyebrow} title={mod.title} description="Seçili sorular ChatGPT, Claude, Gemini ve Perplexity'ye web araması açık olarak sorulur. Sonuçlar bu test setine aittir; tüm kullanıcılar için görünürlük oranı değildir." />
      <AiTabs active="genel" isAdmin={isAdmin} />
      <div className="mb-4">
        <AiStatus projectId={project.id} isAdmin={isAdmin} />
      </div>

      {!overview ? (
        <EmptyState
          icon={<Sparkles aria-hidden className="size-6" />}
          title={promptCount ? "Henüz test yanıtı yok" : "Henüz soru yok"}
          action={
            isAdmin ? (
              <Link href="/ai-gorunurlugu/sorular" className={cn(btn.base, btn.accent)}>
                {promptCount ? "Soruları aç" : "Soru ekle"}
              </Link>
            ) : null
          }
        >
          {promptCount
            ? `${promptCount} aktif soru var. İlk test pazar 04:00'te çalışır; isterseniz Sorular sekmesinden birkaç soruyu hemen sorabilirsiniz.`
            : "Önerilen 30 soruluk setten başlayın ya da kendi sorularınızı ekleyin."}
        </EmptyState>
      ) : (
        <>
          <Notice tone="info" title={`${overview.prompts.length} soruluk test setinde · ${fmtDateTime(overview.run.startedAt)}`}>
            {overview.run.trigger === "MANUAL" ? "Elle başlatılan test (seçili sorular). " : "Haftalık zamanlı test. "}
            Eğilim en az 4 haftalık veriyle yorumlanmalı: yapay zekâ yanıtları aynı soruya haftadan haftaya farklı olabilir.
          </Notice>

          <div className="my-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {overview.stats.map((s) => (
              <Metric
                key={s.platform}
                label={PLATFORM_LABEL[s.platform]}
                value={
                  <span>
                    {pct(s.mentioned, s.answered)} <span className="text-[13px] font-normal text-muted">anıldı</span>
                  </span>
                }
                hint={`${s.mentioned}/${s.answered} yanıtta anıldı · ${s.cited} yanıtta kaynak · ${overview.models.get(s.platform) ?? ""}`}
              />
            ))}
          </div>

          <Card className="mb-4" title="Rakiplerle anılma" description="Bu testte her sitenin kaç yanıtta anıldığı (platform kırılımı) ve kaç yanıtta kaynak gösterildiği.">
            <DataTable
              head={["Site", "Toplam anılma", ...overview.platforms.map((p) => PLATFORM_LABEL[p]), "Kaynak gösterildi"]}
              rows={overview.share.map((r) => [
                <span key="n" className={cn("font-semibold", r.competitorId === null && "text-accent-ink")}>
                  {r.competitorId === null ? project.name : (overview.names.get(r.competitorId) ?? r.domain)}
                  <span className="block text-xs font-normal text-muted">{r.domain}</span>
                </span>,
                <span key="t" className="tabular font-semibold">
                  {r.total}
                </span>,
                ...overview.platforms.map((p) => (
                  <span key={p} className="tabular">
                    {r.byPlatform[p] ?? 0}
                  </span>
                )),
                <span key="c" className="tabular">
                  {r.cited}
                </span>,
              ])}
            />
            <p className="mt-3 text-xs text-muted">Rakip listesi Rakipler sayfasından gelir. Rakip, görünen adı ya da alan adı metinde geçerse anılmış sayılır.</p>
          </Card>

          <Card className="mb-4" title="Soru × platform" description="Kaynak = Bifire kaynak gösterildi · Anıldı = metinde geçti · Yok = geçmedi. Hücreye tıklayınca tam yanıt açılır.">
            <DataTable
              head={["Soru", ...overview.platforms.map((p) => PLATFORM_LABEL[p])]}
              rows={overview.prompts.map((p) => [
                <span key="t" className="block min-w-56 break-words">
                  {p.text}
                </span>,
                ...overview.platforms.map((pl) => <AiCell key={pl} answer={overview.answers.find((a) => a.promptId === p.id && a.platform === pl)} />),
              ])}
            />
            <div className="mt-3">
              <SourceChip source="DataForSEO LLM Responses" kind="Sağlayıcı ölçümü" at={fmtDate(overview.run.startedAt)} />
            </div>
          </Card>

          <MissingCard overview={overview} />

          <Card title="Eğilim" description="Son 8 testte Bifire'nin anıldığı yanıt oranı (platform başına). Elle yapılan kısmi testler de listededir.">
            <DataTable
              head={["Test", ...PLATFORMS.map((p) => PLATFORM_LABEL[p])]}
              rows={history.map((h) => [
                <span key="d" className="whitespace-nowrap">
                  {fmtDate(h.startedAt)} {h.trigger === "MANUAL" ? <Badge>elle</Badge> : null}
                </span>,
                ...h.stats.map((s) => (
                  <span key={s.platform} className="tabular" title={`${s.mentioned}/${s.answered}`}>
                    {pct(s.mentioned, s.answered)}
                  </span>
                )),
              ])}
            />
          </Card>
        </>
      )}
    </>
  );
}

function MissingCard({ overview }: { overview: NonNullable<Awaited<ReturnType<typeof runOverview>>> }) {
  const missing = overview.prompts.filter((p) => {
    const done = overview.answers.filter((a) => a.promptId === p.id && a.status === "DONE");
    return done.length > 0 && done.every((a) => !a.mentions.some((m) => m.competitorId === null && (m.mentioned || m.cited)));
  });
  return (
    <Card className="mb-4" title="Hiçbir platformda anılmadığımız sorular" description="İçerik fırsatı: bu sorulara doğrudan yanıt veren sayfa yoksa içerik planına eklenebilir.">
      {missing.length === 0 ? (
        <Notice tone="success">Bu testte her soruda en az bir platform Bifire&apos;ı andı.</Notice>
      ) : (
        <ul className="flex flex-col gap-2 text-[13px]">
          {missing.map((p) => (
            <li key={p.id} className="break-words">
              {p.text}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
