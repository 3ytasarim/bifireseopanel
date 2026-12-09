import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge, btn, Card, cn, DataTable, Notice, PageHeader, SourceChip } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { INTENT_LABEL, PLATFORM_LABEL, type AiIntentName } from "@/lib/ai/core";
import type { LinkRef, LlmPlatform } from "@/lib/providers/dataforseo-llm";

export const metadata: Metadata = { title: "AI yanıtı" };

const asLinks = (v: unknown): LinkRef[] => (Array.isArray(v) ? v.filter((x): x is LinkRef => !!x && typeof x === "object" && typeof (x as LinkRef).url === "string") : []);

function LinkList({ items, empty }: { items: LinkRef[]; empty: string }) {
  if (!items.length) return <p className="text-[13px] text-muted">{empty}</p>;
  return (
    <ol className="flex list-decimal flex-col gap-2 pl-5 text-[13px]">
      {items.map((l) => (
        <li key={l.url} className="break-words">
          <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-ink underline-offset-4 hover:underline">
            {l.title || l.url}
          </a>
          {l.title ? <span className="block text-xs text-muted break-all">{l.url}</span> : null}
        </li>
      ))}
    </ol>
  );
}

export default async function AnswerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireActor();
  const project = await getProject();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const a = await prisma.aiAnswer.findFirst({
    where: { id, projectId: project.id },
    include: { prompt: { select: { id: true, intent: true, text: true } }, run: { select: { trigger: true, startedAt: true } }, mentions: { orderBy: [{ position: { sort: "asc", nulls: "last" } }] } },
  });
  if (!a) notFound();
  const competitors = await prisma.competitor.findMany({ where: { id: { in: a.mentions.map((m) => m.competitorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const names = new Map(competitors.map((c) => [c.id, c.name]));
  const platform = PLATFORM_LABEL[a.platform as LlmPlatform];
  const citations = asLinks(a.citations);
  const results = asLinks(a.searchResults);

  return (
    <>
      <PageHeader
        eyebrow={`AI Görünürlüğü · ${platform}`}
        title="Yanıt"
        description={a.promptText}
        actions={
          <Link href="/ai-gorunurlugu" className={cn(btn.base, btn.secondary)}>
            <ArrowLeft aria-hidden className="size-4" /> Genel bakış
          </Link>
        }
      />

      <Card className="mb-4">
        <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-muted">Platform ve model</dt>
            <dd className="font-semibold break-words">
              {platform} · {a.modelVersion ?? a.modelName}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Tarih</dt>
            <dd className="font-semibold">{fmtDateTime(a.answeredAt ?? a.postedAt)}</dd>
          </div>
          <div>
            <dt className="text-muted">Maliyet</dt>
            <dd className="tabular font-semibold">{fmtUsd(Number(a.costUsd), 6)}</dd>
          </div>
          <div>
            <dt className="text-muted">Token (girdi / çıktı)</dt>
            <dd className="tabular font-semibold">
              {a.inputTokens?.toLocaleString("tr-TR") ?? "—"} / {a.outputTokens?.toLocaleString("tr-TR") ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Soru niyeti</dt>
            <dd>
              <Badge>{INTENT_LABEL[a.prompt.intent as AiIntentName]}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-muted">Web araması</dt>
            <dd className="font-semibold">{a.webSearch === null ? "bilinmiyor" : a.webSearch ? "açık" : "kapalı"}</dd>
          </div>
          <div>
            <dt className="text-muted">Çalıştırma</dt>
            <dd className="font-semibold">
              {a.run.trigger === "SCHEDULED" ? "Zamanlı" : "Elle"} · {fmtDateTime(a.run.startedAt)}
            </dd>
          </div>
        </dl>
        <div className="mt-4">
          <SourceChip source="DataForSEO LLM Responses" kind="Sağlayıcı ölçümü" at={fmtDateTime(a.answeredAt)} />
        </div>
      </Card>

      {a.status !== "DONE" ? (
        <div className="mb-4">
          <Notice tone={a.status === "PENDING" ? "info" : "danger"} title={a.status === "PENDING" ? "Yanıt bekleniyor" : "Yanıt alınamadı"}>
            {a.error ?? "Bu soru henüz sorulmadı."}
          </Notice>
        </div>
      ) : null}

      <Card className="mb-4" title="Anılma" description="Kural tabanlı: metinde marka/ad/alan adı geçiyor mu, kaynak listesinde alan adı var mı.">
        <DataTable
          head={["Site", "Anıldı", "Sıra", "Kaynak gösterildi", "Gösterilen sayfalar"]}
          empty="Analiz yok."
          rows={a.mentions.map((m) => [
            <span key="n" className={cn("font-semibold", m.competitorId === null && "text-accent-ink")}>
              {m.competitorId === null ? project.name : (names.get(m.competitorId) ?? m.domain)}
              <span className="block text-xs font-normal text-muted">{m.domain}</span>
            </span>,
            m.mentioned ? <Badge key="m" tone="info">Evet</Badge> : <span key="m" className="text-muted">Hayır</span>,
            <span key="p" className="tabular">
              {m.position ?? "—"}
            </span>,
            m.cited ? <Badge key="c" tone="success">Evet</Badge> : <span key="c" className="text-muted">Hayır</span>,
            <span key="u" className="text-xs break-all text-muted">
              {m.citedUrls.join(" · ") || "—"}
            </span>,
          ])}
        />
      </Card>

      {a.text ? (
        <Card className="mb-4" title="Tam yanıt metni" description="Sağlayıcıdan geldiği gibi saklanır; sonradan değişmez.">
          <div className="max-w-3xl text-[14px] leading-relaxed break-words whitespace-pre-wrap">{a.text}</div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Yanıttaki kaynaklar" description="Modelin metin içinde gösterdiği bağlantılar.">
          <LinkList items={citations} empty="Kaynak gösterilmedi." />
        </Card>
        <Card title="Bakılan arama sonuçları" description="Modelin web aramasında gördüğü sayfalar (her platform döndürmez).">
          <LinkList items={results} empty="Sağlayıcı arama sonucu döndürmedi." />
        </Card>
      </div>

      {a.fanOut.length ? (
        <Card className="mt-4" title="Modelin yaptığı aramalar" description="Soruyu yanıtlamak için yapılan alt aramalar (fan-out).">
          <ul className="flex flex-wrap gap-2">
            {a.fanOut.map((q) => (
              <li key={q}>
                <Badge>{q}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
