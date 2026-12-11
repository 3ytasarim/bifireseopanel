import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquareText } from "lucide-react";
import { AiStatus } from "@/components/ai-status";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { getSetting } from "@/lib/settings";
import { APPROACH_SHORT } from "@/lib/content/core";
import { callEstimate, INTENT_LABEL, MANUAL_MAX_CALLS, normalizePrompt, PLATFORM_LABEL, PROMPT_ACTIVE_MAX, type AiIntentName } from "@/lib/ai/core";
import { gscQuestion, suggestedPrompts } from "@/lib/ai/suggestions";
import type { LlmPlatform } from "@/lib/providers/dataforseo-llm";
import { avgCostByPlatform } from "@/lib/services/ai";
import { latestCells } from "@/lib/services/ai-view";
import { acceptAllDrafts, acceptDraft, addAllSuggestions, addSuggestion, askNow, deletePrompt, dismissAllDrafts, dismissDraft, setPromptActive } from "../actions";
import { AiCell } from "../cell";
import { AddPromptForm, BulkPromptForm, EditPromptForm, GenerateDraftsForm } from "../forms";
import { GEN_DEFAULT_COUNT, GEN_MAX_COUNT } from "@/lib/ai/generate";
import { openDrafts } from "@/lib/services/prompt-generation";
import { AiTabs } from "../tabs";

export const metadata: Metadata = { title: "AI test soruları" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;
const SOURCE_LABEL = { SUGGESTED: "Öneri", GSC: "Search Console", USER: "Sizin", AI_SUGGESTED: "AI önerisi" } as const;

/** Search Console'dan soru biçimli sorgular: son 12 haftada gösterimi en yüksek, listede olmayan ilk 10. */
async function gscSuggestions(projectId: string, existing: Set<string>) {
  const since = new Date(Date.now() - 84 * 86_400_000);
  const rows = await prisma.gscQueryWeek.groupBy({ by: ["query"], where: { projectId, weekStart: { gte: since } }, _sum: { impressions: true }, orderBy: { _sum: { impressions: "desc" } }, take: 500 });
  const out: { text: string; impressions: number }[] = [];
  for (const r of rows) {
    const text = gscQuestion(r.query);
    if (!text || existing.has(normalizePrompt(text))) continue;
    out.push({ text, impressions: r._sum.impressions ?? 0 });
    if (out.length >= 10) break;
  }
  return out;
}

export default async function PromptsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const editId = one(sp.edit);

  const [prompts, settings, avg] = await Promise.all([
    prisma.aiPrompt.findMany({ where: { projectId: project.id }, orderBy: [{ active: "desc" }, { intent: "asc" }, { createdAt: "asc" }], include: { _count: { select: { answers: true } } } }),
    getSetting(project.id, "ai"),
    avgCostByPlatform(project.id),
  ]);
  const platforms = settings.platforms as LlmPlatform[];
  const cells = await latestCells(prompts.map((p) => p.id));
  const existing = new Set(prompts.map((p) => p.normalized));
  const suggestions = isAdmin ? suggestedPrompts(settings.brandTerms[0]).filter((s) => !existing.has(normalizePrompt(s.text))) : [];
  const fromGsc = isAdmin ? await gscSuggestions(project.id, existing) : [];
  const [gen, openai, openaiRow] = isAdmin
    ? await Promise.all([openDrafts(project.id), getSetting(project.id, "openai"), prisma.integration.findUnique({ where: { projectId_kind: { projectId: project.id, kind: "OPENAI" } }, select: { status: true } })])
    : [null, null, null];
  const openaiReady = openaiRow?.status === "OK" || openaiRow?.status === "CONFIGURED";
  const addable = gen ? gen.drafts.filter((d) => !d.duplicate).length : 0;
  const active = prompts.filter((p) => p.active).length;
  const perPrompt = platforms.reduce((a, p) => a + callEstimate(avg, p), 0);
  const weekly = active * perPrompt;
  const editing = editId ? prompts.find((p) => p.id === editId) : null;
  const maxPrompts = Math.max(1, Math.floor(MANUAL_MAX_CALLS / platforms.length));

  const table = (
    <DataTable
      head={[isAdmin ? <span key="s" className="sr-only">Seç</span> : null, "Soru", ...platforms.map((p) => PLATFORM_LABEL[p]), "Durum", ...(isAdmin ? ["İşlem"] : [])].filter((h) => h !== null)}
      empty="Henüz soru yok."
      rows={prompts.map((p) => {
        const row = [
          <div key="t" className="min-w-56">
            <span className={cn("break-words", !p.active && "text-muted")}>{p.text}</span>
            <div className="mt-1 flex flex-wrap gap-1">
              <Badge>{INTENT_LABEL[p.intent as AiIntentName]}</Badge>
              {p.approach ? <Badge tone="info">{APPROACH_SHORT[p.approach]}</Badge> : null}
              <Badge tone={p.source === "USER" ? "accent" : "neutral"}>{SOURCE_LABEL[p.source]}</Badge>
              {p.note ? <span className="text-xs text-muted">{p.note}</span> : null}
            </div>
          </div>,
          ...platforms.map((pl) => <AiCell key={pl} answer={cells.get(p.id)?.get(pl)} />),
          p.active ? (
            <Badge key="s" tone="success">
              Aktif
            </Badge>
          ) : (
            <Badge key="s">Pasif</Badge>
          ),
          ...(isAdmin
            ? [
                <div key="a" className="flex flex-wrap items-start gap-2">
                  <Link href={`/ai-gorunurlugu/sorular?edit=${p.id}`} className={cn(btn.base, btn.secondary)}>
                    Düzenle
                  </Link>
                  <ActionForm inline action={setPromptActive.bind(null, p.id, !p.active)} label={p.active ? "Pasife al" : "Aktif yap"} variant="ghost" />
                  {p._count.answers === 0 ? <ActionForm inline action={deletePrompt.bind(null, p.id)} label="Sil" variant="danger" confirm="Bu soru silinsin mi?" /> : null}
                </div>,
              ]
            : []),
        ];
        return isAdmin ? [<input key="c" type="checkbox" name="ids" value={p.id} disabled={!p.active} aria-label="Soruyu seç" className="size-5 accent-[var(--accent)]" />, ...row] : row;
      })}
    />
  );

  return (
    <>
      <PageHeader eyebrow="GEO" title="AI Görünürlüğü" description="Bir müşterinin yapay zekâ asistanına soracağı sorular. Her pazar 04:00'te seçili platformlarda web araması açık olarak sorulur; tam yanıt, model, tarih ve maliyet saklanır." />
      <AiTabs active="sorular" isAdmin={isAdmin} />
      <div className="mb-4">
        <AiStatus projectId={project.id} isAdmin={isAdmin} />
      </div>

      {isAdmin && editing ? (
        <Card
          className="mb-4"
          title="Soruyu düzenle"
          actions={
            <Link href="/ai-gorunurlugu/sorular" className={cn(btn.base, btn.ghost)}>
              Kapat
            </Link>
          }
        >
          <EditPromptForm id={editing.id} value={{ text: editing.text, intent: editing.intent, note: editing.note ?? "", approach: editing.approach }} />
        </Card>
      ) : null}

      <Card
        className="mb-4"
        title="Soru listesi"
        description={`${active} aktif soru (en fazla ${PROMPT_ACTIVE_MAX}) × ${platforms.length} platform · haftalık tahmini ${fmtUsd(weekly, 2)}, aylık ≈ ${fmtUsd(weekly * 4.3, 2)}${platforms.some((p) => avg[p] === undefined) ? " (ölçülmemiş platformlar için çağrı başı 0,02 USD varsayıldı)" : ""}`}
      >
        {prompts.length === 0 ? (
          <EmptyState icon={<MessageSquareText aria-hidden className="size-6" />} title="Henüz soru yok">
            {isAdmin ? "Aşağıdaki önerilen setten başlayabilir ya da kendi sorularınızı ekleyebilirsiniz." : "Yönetici soru ekleyince burada görünür."}
          </EmptyState>
        ) : isAdmin ? (
          <ActionForm
            action={askNow}
            label="Seçilenleri şimdi sor"
            pendingText="Başlatılıyor…"
            confirm={`Seçili sorular ${platforms.length} platformda hemen sorulur. Soru başına tahmini ${perPrompt.toFixed(3)} USD. En fazla ${maxPrompts} soru seçin. Devam edilsin mi?`}
          >
            {table}
            <p className="text-xs text-muted">
              Şimdi sor: soru başına ≈ {fmtUsd(perPrompt, 3)} ({platforms.length} platform), tek seferde en fazla {maxPrompts} soru. Sonuçlar 1–2 dakika içinde gelir. Hücreler en son yanıtı gösterir: <strong>Kaynak</strong> = Bifire kaynak olarak gösterildi, <strong>Anıldı</strong> = metinde geçti, <strong>Yok</strong> = geçmedi.
            </p>
          </ActionForm>
        ) : (
          table
        )}
      </Card>

      {isAdmin ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Card title="Soru ekle">
              <AddPromptForm />
            </Card>
            <Card title="Toplu ekle">
              <BulkPromptForm />
            </Card>
          </div>

          {gen && openai ? (
            <Card
              className="mb-4"
              title="AI ile soru öner"
              description={`OpenAI (${openai.model}) sitenin kategorilerine, takip edilen kelimelere, Search Console sorgularına ve rakiplere bakarak aday soru yazar. Adaylar siz eklemeden test setine girmez.`}
              actions={
                gen.drafts.length ? (
                  <div className="flex flex-wrap gap-2">
                    {addable ? <ActionForm inline action={acceptAllDrafts} label={`Tümünü ekle (${Math.min(addable, Math.max(0, gen.room))})`} variant="secondary" pendingText="Ekleniyor…" /> : null}
                    <ActionForm inline action={dismissAllDrafts} label="Tümünü gizle" variant="ghost" confirm="Bekleyen tüm adaylar gizlensin mi?" />
                  </div>
                ) : null
              }
            >
              {!openaiReady ? (
                <Notice tone="info" title="OpenAI bağlı değil">
                  Ayarlar ›{" "}
                  <Link href="/ayarlar/entegrasyonlar" className="font-semibold text-accent-ink underline-offset-4 hover:underline">
                    Entegrasyonlar
                  </Link>{" "}
                  › OpenAI kartından API anahtarını girin. O zamana kadar aşağıdaki hazır öneri setini kullanabilirsiniz.
                </Notice>
              ) : (
                <div className="flex flex-col gap-5">
                  <GenerateDraftsForm defaultCount={GEN_DEFAULT_COUNT} maxCount={GEN_MAX_COUNT} />
                  <p className="text-xs text-muted">
                    {gen.lastGen ? `Son üretim: ${fmtDateTime(gen.lastGen.createdAt)} · ${gen.lastGen.model} · ${(gen.lastGen.inputTokens + gen.lastGen.outputTokens).toLocaleString("tr-TR")} token · ≈ ${fmtUsd(gen.lastGen.costUsd, 4)}${gen.lastGen.ok ? "" : " · başarısız"}. ` : ""}
                    Bu ay {gen.monthCount} üretim, tahmini {fmtUsd(gen.monthUsd, 4)} (OpenAI faturası esastır). Listede {Math.max(0, gen.room)} aktif soru yeri var.
                  </p>
                </div>
              )}
              {gen.drafts.length ? (
                <div className="mt-5">
                  <DataTable
                    head={["Aday soru", "Niyet", "İşlem"]}
                    rows={gen.drafts.map((d) => [
                      <div key="t" className="min-w-56">
                        <span className={cn("break-words", d.duplicate && "text-muted")}>{d.text}</span>
                        {d.reason ? <p className="mt-1 text-xs text-muted">{d.reason}</p> : null}
                      </div>,
                      <Badge key="i">{INTENT_LABEL[d.intent]}</Badge>,
                      <div key="a" className="flex flex-wrap gap-2">
                        {d.duplicate ? <Badge>Listede var</Badge> : <ActionForm inline action={acceptDraft.bind(null, d.id)} label="Ekle" variant="secondary" />}
                        <ActionForm inline action={dismissDraft.bind(null, d.id)} label="Gizle" variant="ghost" />
                      </div>,
                    ])}
                  />
                </div>
              ) : null}
            </Card>
          ) : null}

          <Card
            className="mb-4"
            title="Önerilen sorular"
            description="Kelime gruplarına göre hazırlanmış set. Onaylamadan listeye girmez; tek tek ya da toptan ekleyin, sonra düzenleyin."
            actions={suggestions.length ? <ActionForm inline action={addAllSuggestions} label={`Tümünü ekle (${suggestions.length})`} variant="secondary" pendingText="Ekleniyor…" /> : null}
          >
            {suggestions.length === 0 ? (
              <Notice tone="success">Önerilen sorular listede.</Notice>
            ) : (
              <DataTable
                head={["Soru", "Niyet", "İşlem"]}
                rows={suggestions.map((s) => [
                  <span key="t" className="break-words">
                    {s.text}
                  </span>,
                  <Badge key="i">{INTENT_LABEL[s.intent]}</Badge>,
                  <ActionForm key="a" inline action={addSuggestion.bind(null, s.text, s.intent, "SUGGESTED")} label="Ekle" variant="secondary" />,
                ])}
              />
            )}
          </Card>

          <Card title="Search Console'dan sorular" description="Son 12 haftada gösterim alan, soru biçimindeki aramalar (listede olmayanlar).">
            {fromGsc.length === 0 ? (
              <Notice tone="info">Uygun sorgu yok ya da Search Console verisi henüz gelmedi.</Notice>
            ) : (
              <DataTable
                head={["Soru", "Gösterim", "İşlem"]}
                rows={fromGsc.map((s) => [
                  <span key="t" className="break-words">
                    {s.text}
                  </span>,
                  <span key="n" className="tabular">
                    {s.impressions.toLocaleString("tr-TR")}
                  </span>,
                  <ActionForm key="a" inline action={addSuggestion.bind(null, s.text, "INFO", "GSC")} label="Ekle" variant="secondary" />,
                ])}
              />
            )}
          </Card>
        </>
      ) : null}
    </>
  );
}
