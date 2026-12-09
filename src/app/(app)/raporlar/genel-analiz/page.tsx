import type { Metadata } from "next";
import Link from "next/link";
import { ScanSearch } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader, TextLink, type Tone } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { mailConfigured } from "@/lib/mailer";
import { getProject } from "@/lib/project";
import { COLLECT_LABEL, type PlanItem } from "@/lib/reports/general";
import { activeAnalysis, generalEstimate, listAnalyses } from "@/lib/services/general";
import { requestGeneralNow } from "../actions";
import { CostPicker } from "./cost-picker";

export const metadata: Metadata = { title: "Genel analiz" };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  COLLECTING: { label: "Hazırlanıyor", tone: "info" },
  DONE: { label: "Hazır", tone: "success" },
  FAILED: { label: "Başarısız", tone: "danger" },
};

const refreshed = (items: unknown) =>
  (Array.isArray(items) ? (items as PlanItem[]) : [])
    .filter((i) => i?.refresh)
    .map((i) => COLLECT_LABEL[i.key] ?? i.key)
    .join(", ") || "Yeniden ölçüm yok";

export default async function GeneralAnalysisPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const [est, analyses, running] = await Promise.all([generalEstimate(project.id), listAnalyses(project.id), activeAnalysis(project.id)]);
  const smtp = mailConfigured();

  return (
    <>
      <PageHeader
        eyebrow="Raporlar"
        title="Genel analiz"
        description="Sitenin tüm SEO ve GEO verisini tek raporda toplar: teknik sağlık ve içerik envanteri, arama performansı, sıralama dağılımı ve kelime boşlukları, backlink ve AI görünürlüğü rakiplerle karşılaştırmalı, güçlü/zayıf yönler ve öncelikli eylem listesi. Yorumlar sabit kurallardan üretilir; yapay zekâ yazmaz."
        actions={
          <Link href="/raporlar" className={cn(btn.base, btn.ghost)}>
            Arşiv
          </Link>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card title="Analizler" description="En yeni önce. Rapor üretildiği anda dondurulur; tahmini ve gerçek maliyet yan yana.">
          {analyses.length ? (
            <DataTable
              head={["İstendi", "Durum", "Yeniden ölçülen", "Tahmini", "Gerçek", ""]}
              rows={analyses.map((a) => {
                const st = STATUS[a.status] ?? { label: a.status, tone: "neutral" as Tone };
                return [
                  <span key="c" className="whitespace-nowrap">{fmtDateTime(a.createdAt)}</span>,
                  <span key="s" className="flex flex-col gap-1">
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {a.error ? <span className="text-xs text-danger break-words">{a.error}</span> : null}
                  </span>,
                  <span key="r" className="text-[13px]">{refreshed(a.items)}</span>,
                  <span key="e" className="tabular">{fmtUsd(Number(a.estimatedUsd), 4)}</span>,
                  <span key="a" className="tabular font-semibold">{a.status === "DONE" ? fmtUsd(Number(a.actualUsd), 4) : "—"}</span>,
                  a.reportId ? (
                    <span key="l" className="flex flex-wrap gap-3 whitespace-nowrap">
                      <TextLink href={`/raporlar/${a.reportId}`}>Aç</TextLink>
                      <a href={`/raporlar/${a.reportId}/pdf`} className="text-accent-ink underline-offset-4 hover:underline">
                        PDF
                      </a>
                    </span>
                  ) : (
                    <span key="l" />
                  ),
                ];
              })}
            />
          ) : (
            <EmptyState icon={<ScanSearch aria-hidden className="size-6" />} title="Henüz genel analiz yok">
              {isAdmin ? "Sağdaki formdan ilk analizi isteyin. Ücretli ölçüm seçmezseniz mevcut veriyle ücretsiz üretilir." : "Yönetici bir analiz istediğinde burada görünür."}
            </EmptyState>
          )}
        </Card>

        {isAdmin ? (
          <Card title="Genel analiz üret" description="Önce tahmini maliyeti görün. Ölçümü eski olan kalemler işaretli gelir.">
            {running ? (
              <Notice tone="info" title="Süren analiz var">
                {fmtDateTime(running.createdAt)} tarihinde istenen analiz hazırlanıyor. Bitince yenisini isteyebilirsiniz.
              </Notice>
            ) : (
              <ActionForm action={requestGeneralNow} label="Onayla ve üret" pendingText="Başlatılıyor…" variant="primary" confirm="Seçilen ölçümler ücretlidir ve geri alınamaz. Genel analiz üretilsin mi?">
                {!est.paidAllowed && est.items.some((i) => i.available) ? (
                  <Notice tone="warning" title="Ücretli ölçüm şu an yapılamaz">
                    {est.balanceUsd === null ? "DataForSEO bakiyesi henüz okunmadı." : `Bakiye (${fmtUsd(est.balanceUsd)}) duraklatma eşiğinin (${fmtUsd(est.pauseBelowUsd)}) altında.`} Kalemlerin işaretini kaldırıp mevcut veriyle üretebilirsiniz.
                  </Notice>
                ) : null}
                <CostPicker items={est.items} balanceUsd={est.balanceUsd} />
                <label className={cn("flex min-h-12 items-center gap-3 text-[13px] font-semibold", !smtp && "opacity-60")}>
                  <input type="checkbox" name="email" disabled={!smtp} className="size-5 accent-[var(--accent)]" />
                  Hazır olunca PDF&apos;i bana e-postayla gönder{!smtp ? " (SMTP ayarlı değil)" : ""}
                </label>
                {est.items.find((i) => i.key === "ai")?.available ? <p className="text-xs text-muted">AI testi {est.aiCalls} soru × model sorar; birkaç dakika sürebilir.</p> : null}
              </ActionForm>
            )}
          </Card>
        ) : null}
      </div>
    </>
  );
}
