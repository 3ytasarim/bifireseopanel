import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { MODULES } from "@/lib/modules";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { MENTIONS_ROW_USD, MENTIONS_TASK_USD } from "@/lib/providers/dataforseo-mentions";
import { PILOT_MAX_KEYWORDS, PILOT_ROW_LIMIT, pilotDefaults, pilotView } from "@/lib/services/mentions-pilot";
import { checkMentionsCoverage } from "../actions";
import { AiTabs } from "../tabs";
import { PilotForm } from "./pilot-form";

const mod = MODULES["ai-gorunurlugu"];
export const metadata: Metadata = { title: "AI Overview anılmaları (pilot)" };

const KIND_LABEL: Record<string, string> = { KEYWORD: "Soruda kelime", BRAND: "Yanıtta marka", DOMAIN: "Kaynakta alan adı" };
const STATUS_VIEW: Record<string, [string, "success" | "warning" | "danger" | "neutral"]> = {
  RUNNING: ["Çalışıyor", "neutral"],
  DONE: ["Tamamlandı", "success"],
  PARTIAL: ["Kısmen", "warning"],
  FAILED: ["Başarısız", "danger"],
  PENDING: ["Bekliyor", "neutral"],
  TIMEOUT: ["Zaman aşımı", "danger"],
};
const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("tr-TR"));

export default async function AiOverviewPilotPage() {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const [view, defaults, balance, dfs] = await Promise.all([
    pilotView(project.id),
    pilotDefaults(project.id),
    getSetting(project.id, "balance"),
    prisma.integration.findUnique({ where: { projectId_kind: { projectId: project.id, kind: "DATAFORSEO" } }, select: { status: true } }),
  ]);
  const connected = dfs?.status === "OK";
  const p = view?.pilot ?? null;
  const s = view?.summary ?? null;
  const cov = (p?.coverage ?? null) as { responsesCount?: number | null; locationName?: string | null } | null;

  return (
    <>
      <PageHeader
        eyebrow={mod.eyebrow}
        title={mod.title}
        description="DataForSEO LLM Mentions: Google AI Overview yanıtlarının hazır veritabanında Bifire ve rakiplerin anılması. Tek seferlik pilottur; sürekli iş açılmaz. Türkiye için ChatGPT verisi yoktur (yalnız ABD/İngilizce), bu yüzden ölçülen yalnız Google AI Overview'dur."
      />
      <AiTabs active="ai-overview" isAdmin={isAdmin} />

      {!connected ? (
        <Notice tone="info" title="DataForSEO bağlı değil">
          Pilot için DataForSEO hesabı gerekir (Ayarlar › Entegrasyonlar). Kapsam kontrolü ücretsizdir; pilotun kendisi tahmini en fazla {fmtUsd((PILOT_MAX_KEYWORDS + 2) * (MENTIONS_TASK_USD + PILOT_ROW_LIMIT * MENTIONS_ROW_USD))} tutar.
        </Notice>
      ) : null}

      {p && s ? (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Kelime sorularında yanıt" value={n(s.keywordItems)} hint={`${s.done}/${s.queries} sorgu tamamlandı`} source={<SourceChip source="LLM Mentions" kind="Sağlayıcı ölçümü" at={fmtDate(p.startedAt)} />} />
            <Metric label="Bifire anılan" value={s.keywordItems ? `${s.keywordSelfMentioned}/${s.keywordItems}` : null} hint={`Kaynak gösterilen: ${s.keywordSelfCited}`} source={<SourceChip source="Kendi analizimiz" kind="Sistem" />} />
            <Metric label="Yanıtında marka geçen" value={s.brandItems == null ? null : n(s.brandItems)} hint="Tüm sorularda, yalnız seçili kelimeler değil" source={<SourceChip source="LLM Mentions" kind="Sağlayıcı ölçümü" />} />
            <Metric label="Kaynakta alan adı" value={s.domainItems == null ? null : n(s.domainItems)} hint={defaults.domain} source={<SourceChip source="LLM Mentions" kind="Sağlayıcı ölçümü" />} />
          </div>

          <Card
            className="mt-4"
            title="Son pilot"
            description={`${fmtDateTime(p.startedAt)} · ${cov?.locationName ?? p.locationCode} / ${p.languageCode} · en fazla ${p.rowLimit} satır/sorgu${cov?.responsesCount != null ? ` · veritabanında bu dilde ${n(cov.responsesCount)} yanıt` : ""}`}
            actions={<Badge tone={STATUS_VIEW[p.status][1]}>{STATUS_VIEW[p.status][0]}</Badge>}
          >
            <p className="mb-4 text-[13px]">
              Harcama: <strong>{fmtUsd(Number(p.actualUsd), 4)}</strong> (tahmin en fazla {fmtUsd(Number(p.estimatedUsd))}){p.error ? <span className="text-danger"> · {p.error}</span> : null}
            </p>
            <DataTable
              head={["Sorgu", "Tür", "Durum", "Toplam", "Gelen", "Bifire anılan", "Ücret"]}
              rows={p.queries.map((q) => [
                <span key="t" className="break-words font-semibold">{q.target}</span>,
                <span key="k" className="whitespace-nowrap text-muted">{KIND_LABEL[q.kind] ?? q.kind}</span>,
                <span key="s" title={q.error ?? undefined}>
                  <Badge tone={STATUS_VIEW[q.status][1]}>{STATUS_VIEW[q.status][0]}</Badge>
                </span>,
                <span key="c" className="tabular">{n(q.totalCount)}</span>,
                <span key="i" className="tabular">{q.items.length}</span>,
                <span key="m" className="tabular">{q.kind === "KEYWORD" ? q.items.filter((i) => i.selfMentioned).length : "—"}</span>,
                <span key="u" className="tabular">{fmtUsd(Number(q.costUsd), 4)}</span>,
              ])}
            />
            {s.competitors.length ? (
              <p className="mt-4 text-[13px] text-muted">Rakipler (anılan ya da kaynak gösterilen yanıt sayısı): {s.competitors.map((c) => `${c.domain} ${c.count}`).join(" · ")}</p>
            ) : (
              <p className="mt-4 text-[13px] text-muted">Gelen yanıtlarda takip edilen rakiplerden hiçbiri anılmadı.</p>
            )}
          </Card>

          <Card className="mt-4" title="Yanıtlar" description="Sorgu başına en yüksek AI arama hacmine sahip yanıtlar. Yanıt metni kısaltılmış saklanır.">
            {p.queries.some((q) => q.items.length) ? (
              <div className="flex flex-col gap-6">
                {p.queries
                  .filter((q) => q.items.length)
                  .map((q) => (
                    <section key={q.id}>
                      <h3 className="mb-2 text-[14px] font-semibold">
                        {q.target} <span className="font-normal text-muted">· {KIND_LABEL[q.kind]}</span>
                      </h3>
                      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
                        {q.items.slice(0, 10).map((it) => (
                          <li key={it.id} className="px-4 py-3">
                            <details>
                              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-[13px]">
                                <span className="min-w-0 flex-1 font-semibold break-words">{it.question || "(soru yok)"}</span>
                                {it.selfMentioned ? <Badge tone="success">Bifire anıldı</Badge> : null}
                                {it.selfCited ? <Badge tone="success">Bifire kaynak</Badge> : null}
                                {it.competitors.length ? <Badge tone="warning">{it.competitors.length} rakip</Badge> : null}
                                <span className="tabular text-xs text-muted">AI hacmi {n(it.aiSearchVolume)}</span>
                              </summary>
                              <p className="mt-2 text-[13px] whitespace-pre-line text-muted">{it.answer.slice(0, 1500)}{it.answer.length > 1500 ? "…" : ""}</p>
                              {(it.sources as { url: string; domain: string | null }[]).length ? (
                                <p className="mt-2 text-xs break-all text-muted">Kaynaklar: {(it.sources as { url: string; domain: string | null }[]).slice(0, 8).map((x) => x.domain ?? x.url).join(" · ")}</p>
                              ) : null}
                              {it.competitors.length ? <p className="mt-1 text-xs text-muted">Rakipler: {it.competitors.join(", ")}</p> : null}
                            </details>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
              </div>
            ) : (
              <EmptyState title="Yanıt yok">{p.status === "RUNNING" ? "Pilot çalışıyor; sayfayı birazdan yenileyin." : "Seçilen sorgular için LLM Mentions veritabanında yanıt bulunamadı. Bu da bir sonuçtur: Türkçe AI Overview kapsamı bu kelimelerde zayıf."}</EmptyState>
            )}
          </Card>
        </>
      ) : (
        <div className="mt-6">
          <EmptyState title="Henüz pilot çalıştırılmadı">{"Önce ücretsiz kapsam kontrolünü yapın; Türkiye/Türkçe veri varsa kelimeleri seçip tahmini maliyeti onaylayarak pilotu başlatın."}</EmptyState>
        </div>
      )}

      {isAdmin ? (
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card title={p ? "Yeni pilot" : "Pilotu çalıştır"} description={`Ölçüm konumu ${defaults.locationCode} / ${defaults.languageCode} (Ayarlar › Ölçüm). Her sorgu ${fmtUsd(MENTIONS_TASK_USD)} + satır başına ${MENTIONS_ROW_USD.toLocaleString("tr-TR")} USD.`}>
            <PilotForm
              keywords={defaults.allKeywords}
              preselected={defaults.keywords}
              brand={defaults.brand}
              domain={defaults.domain}
              max={PILOT_MAX_KEYWORDS}
              taskUsd={MENTIONS_TASK_USD}
              rowUsd={MENTIONS_ROW_USD}
              rowLimit={PILOT_ROW_LIMIT}
              capUsd={balance.maxCostPerRunUsd}
            />
          </Card>
          <Card title="Kapsam kontrolü" description="Ücretsiz. DataForSEO'nun LLM Mentions veritabanında bu konum ve dil için Google AI Overview yanıtı olup olmadığını sorar.">
            <ActionForm action={checkMentionsCoverage} label="Kapsamı kontrol et (ücretsiz)" pendingText="Kontrol ediliyor…" />
          </Card>
        </div>
      ) : null}
    </>
  );
}
