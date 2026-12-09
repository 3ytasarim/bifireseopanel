import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquareText, Store } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, btn, Card, cn, DataTable, EmptyState, Metric, Notice, PageHeader, SourceChip, TextLink } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtUsd } from "@/lib/format";
import { INFO_LIVE_USD, MAX_COMPETITOR_PROFILES } from "@/lib/gbp/core";
import { getProject } from "@/lib/project";
import { gbpOverview, ownReviews } from "@/lib/services/gbp-view";
import { confirmGbpProfile, removeGbpProfile, requestGbpNowAction } from "../actions";
import { LookupProfileForm } from "../forms";
import { LocalTabs } from "../tabs";

export const metadata: Metadata = { title: "İşletme profili ve yorumlar" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;
const rating = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const signed = (v: number | null | undefined, digits = 0) => (v == null ? null : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toLocaleString("tr-TR", { maximumFractionDigits: digits })}`);
const STATUS_TEXT: Record<string, string> = { OPEN: "Açık", CLOSED: "Kapalı", closed_forever: "Kalıcı kapalı", temporarily_closed: "Geçici kapalı" };

function Stars({ value }: { value: number | null }) {
  if (value == null) return <span className="text-muted">—</span>;
  return (
    <span aria-label={`${value} yıldız`} className={cn("tabular font-semibold", value <= 2 ? "text-danger" : value >= 4 ? "text-success" : "")}>
      {"★".repeat(value)}
      <span className="text-line-strong">{"★".repeat(Math.max(0, 5 - value))}</span>
    </span>
  );
}

export default async function BusinessProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const isAdmin = actor.role === "ADMIN";
  const project = await getProject();
  const sp = await searchParams;
  const starsRaw = Number(one(sp.yildiz));
  const stars = Number.isInteger(starsRaw) && starsRaw >= 1 && starsRaw <= 5 ? starsRaw : null;
  const unanswered = one(sp.yanitsiz) === "1";
  const now = new Date();

  const [ov, reviews, competitors] = await Promise.all([
    gbpOverview(project.id, now),
    ownReviews(project.id, { stars, unanswered }, now),
    isAdmin ? prisma.competitor.findMany({ where: { projectId: project.id, active: true }, select: { id: true, name: true, domain: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
  ]);
  const confirmed = ov.rows.filter((r) => r.status === "CONFIRMED");
  const pending = ov.rows.filter((r) => r.status === "PENDING");
  const competitorRows = confirmed.filter((r) => !r.own);
  const own = confirmed.find((r) => r.own) ?? null;
  const taken = new Set(confirmed.map((r) => r.competitorId));
  const targets = [
    ...(own ? [] : [{ value: "own", label: "Bifire (kendi işletmemiz)" }]),
    ...competitors.filter((c) => !taken.has(c.id)).map((c) => ({ value: c.id, label: `Rakip: ${c.name}` })),
  ];
  const competitorSlots = MAX_COMPETITOR_PROFILES - new Set(ov.rows.filter((r) => !r.own).map((r) => r.competitorId)).size;
  const lastAt = confirmed.reduce<Date | null>((a, r) => (r.latest && (!a || r.latest.takenAt > a) ? r.latest.takenAt : a), null);
  const filterHref = (s: number | null, u: boolean) => {
    const q = new URLSearchParams();
    if (s) q.set("yildiz", String(s));
    if (u) q.set("yanitsiz", "1");
    const qs = q.toString();
    return `/yerel/isletme-profili${qs ? `?${qs}` : ""}`;
  };
  const weeks = Array.from(new Set(confirmed.flatMap((r) => r.series.map((s) => fmtDate(s.takenAt))))).slice(-8);

  return (
    <>
      <PageHeader eyebrow="Yerel & itibar" title="İşletme profili ve yorumlar" description="Google işletme profillerinin puanı, yorum sayısı, kategorisi ve fotoğrafları her pazar 06:00'da güncellenir (DataForSEO). Yorumlar yalnız Bifire profili için çekilir; yanıtlar Google'da yazılır." />
      <LocalTabs active="profil" />

      {isAdmin && pending.length ? (
        <div className="mb-4 flex flex-col gap-3">
          {pending.map((p) => (
            <Card key={p.id} title={`Onay bekliyor: ${p.name}`} description="Bulunan işletme doğru mu? Yanlış işletmeyi izlememek için onaylamadan haftalık çekime girmez.">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="text-[13px]">
                  <p className="text-[15px] font-semibold">{p.title}</p>
                  <p className="text-muted">{[p.category, p.address].filter(Boolean).join(" · ")}</p>
                  <p className="mt-1 text-muted">
                    Puan {rating(p.latest?.rating)} · {p.latest?.votes?.toLocaleString("tr-TR") ?? "—"} yorum{p.domain ? ` · ${p.domain}` : ""}
                    {p.url ? (
                      <>
                        {" · "}
                        <a href={p.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-ink underline-offset-4 hover:underline">
                          Haritalar&apos;da aç ↗
                        </a>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ActionForm inline action={confirmGbpProfile.bind(null, p.id)} label="Evet, bu işletme" variant="primary" />
                  <ActionForm inline action={removeGbpProfile.bind(null, p.id)} label="Hayır, kaldır" variant="ghost" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Bifire puanı" value={own ? rating(own.latest?.rating) : null} hint={own ? (own.change30?.ratingDelta != null ? `30 günde ${signed(own.change30.ratingDelta, 2)}` : "Değişim için en az iki ölçüm gerekir") : "Profil henüz bağlı değil"} />
        <Metric label="Bifire yorum sayısı" value={own?.latest?.votes?.toLocaleString("tr-TR") ?? null} hint={own?.change30?.votesDelta != null ? `30 günde ${signed(own.change30.votesDelta)}` : undefined} />
        <Metric label="Yanıtlanmamış yorum" value={reviews ? reviews.unanswered.toLocaleString("tr-TR") : null} hint={reviews ? `Çekilen ${reviews.total} yorum içinde` : undefined} />
        <Metric label="Son 30 gün" value={reviews ? `${reviews.last30} yorum` : null} hint={reviews ? `${reviews.low30} tanesi 1–2 yıldız` : undefined} />
      </div>

      {!own ? (
        <div className="mb-4">
          <Notice tone="info" title="Bifire'nin Google işletme profili henüz açık değil">
            Şimdilik yalnız rakip profilleri izlenir. Profil açılıp doğrulanınca aşağıdaki formdan &quot;Bifire&quot; seçip Haritalar bağlantısını girin; puan, yorumlar ve düşük puan uyarıları aynı akışa girer.
          </Notice>
        </div>
      ) : null}

      <Card
        className="mb-4"
        title="Profil karşılaştırması"
        description={confirmed.length ? `${confirmed.length} profil · son ölçüm ${fmtDateTime(lastAt)}` : undefined}
        actions={isAdmin && confirmed.length ? <ActionForm inline action={requestGbpNowAction} label="Şimdi güncelle" variant="secondary" pendingText="Sıraya alınıyor…" confirm={`Onaylı ${ov.estimate.profiles} profil şimdi güncellensin mi? Tahmini maliyet ${ov.estimate.estimatedUsd.toLocaleString("tr-TR", { maximumFractionDigits: 4 })} USD.`} /> : null}
      >
        {confirmed.length === 0 ? (
          <EmptyState icon={<Store aria-hidden className="size-6" />} title="İzlenen profil yok">
            {isAdmin ? "Aşağıdaki formdan rakiplerin (ve profil açılınca Bifire'nin) Google Haritalar bağlantısını girin." : "Yönetici profil ekleyince burada görünür."}
          </EmptyState>
        ) : (
          <>
            <DataTable
              head={["İşletme", "Puan", "Yorum", "30 günde", "Kategori", "Fotoğraf", "Durum", ...(isAdmin ? [""] : [])]}
              rows={confirmed.map((r) => [
                <div key="n" className="min-w-48">
                  <p className="font-semibold">
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
                        {r.title ?? r.name}
                      </a>
                    ) : (
                      (r.title ?? r.name)
                    )}
                  </p>
                  <p className="text-xs text-muted">{r.own ? <Badge tone="accent">Bifire</Badge> : r.name}</p>
                  {r.lastError ? <p className="mt-1 text-xs text-danger">{r.lastError}</p> : null}
                </div>,
                <span key="r" className="tabular font-semibold">
                  {rating(r.latest?.rating)}
                </span>,
                <span key="v" className="tabular">
                  {r.latest?.votes?.toLocaleString("tr-TR") ?? "—"}
                </span>,
                <span key="d" className="tabular text-xs text-muted">
                  {[r.change30?.votesDelta != null ? `${signed(r.change30.votesDelta)} yorum` : null, r.change30?.ratingDelta != null && r.change30.ratingDelta !== 0 ? `${signed(r.change30.ratingDelta, 2)} puan` : null].filter(Boolean).join(" · ") || "—"}
                </span>,
                <span key="c" className="text-[13px]">
                  {r.category ?? "—"}
                  {r.latest?.additionalCategories.length ? <span className="block text-xs text-muted">+{r.latest.additionalCategories.length} ek kategori</span> : null}
                </span>,
                <span key="f" className="tabular">
                  {r.latest?.totalPhotos?.toLocaleString("tr-TR") ?? "—"}
                </span>,
                <div key="s" className="flex flex-wrap gap-1">
                  {r.latest?.isClaimed === false ? <Badge tone="warning">Sahiplenilmemiş</Badge> : r.latest?.isClaimed ? <Badge tone="success">Doğrulanmış</Badge> : null}
                  {r.latest?.workStatus ? <Badge>{STATUS_TEXT[r.latest.workStatus] ?? r.latest.workStatus}</Badge> : null}
                </div>,
                ...(isAdmin ? [<ActionForm key="x" inline action={removeGbpProfile.bind(null, r.id)} label="Kaldır" variant="ghost" confirm={`${r.title ?? r.name} izlemeden kaldırılsın mı? Geçmiş ölçümler${r.own ? " ve yorumlar" : ""} silinir.`} />] : []),
              ])}
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <SourceChip source="DataForSEO Business Data" kind="Sağlayıcı ölçümü" at={lastAt ? fmtDate(lastAt) : null} />
              {competitorRows.length && own ? <span className="text-xs text-muted">Puan farkı rakip ortalamasına göre: {signed((own.latest?.rating ?? 0) - competitorRows.reduce((a, r) => a + (r.latest?.rating ?? 0), 0) / competitorRows.length, 2)}</span> : null}
            </div>
          </>
        )}
      </Card>

      {confirmed.length && weeks.length > 1 ? (
        <Card className="mb-4" title="Puan ve yorum eğilimi" description="Haftalık ölçümler (puan / yorum sayısı).">
          <DataTable
            head={["İşletme", ...weeks]}
            rows={confirmed.map((r) => [
              <span key="n" className="font-semibold">
                {r.own ? "Bifire" : r.name}
              </span>,
              ...weeks.map((w) => {
                const s = r.series.filter((x) => fmtDate(x.takenAt) === w).at(-1);
                return (
                  <span key={w} className="tabular text-[13px] whitespace-nowrap">
                    {s ? `${rating(s.rating)} / ${s.votes?.toLocaleString("tr-TR") ?? "—"}` : "—"}
                  </span>
                );
              }),
            ])}
          />
        </Card>
      ) : null}

      {reviews ? (
        <Card
          className="mb-4"
          title="Bifire yorumları"
          description={`${reviews.total} yorum çekildi (en yeniden eskiye). Yorumlara Google Haritalar'dan yanıt verilir.`}
          actions={
            own?.url ? (
              <a href={own.url} target="_blank" rel="noopener noreferrer" className={cn(btn.base, btn.secondary)}>
                Google&apos;da yanıtla ↗
              </a>
            ) : null
          }
        >
          <nav aria-label="Yorum süzgeci" className="mb-4 flex flex-wrap gap-2 text-[13px]">
            <Link href={filterHref(null, unanswered)} aria-current={!stars ? "page" : undefined} className={cn(btn.base, !stars ? btn.secondary : btn.ghost)}>
              Tümü
            </Link>
            {[5, 4, 3, 2, 1].map((s) => (
              <Link key={s} href={filterHref(s, unanswered)} aria-current={stars === s ? "page" : undefined} className={cn(btn.base, stars === s ? btn.secondary : btn.ghost)}>
                {s} ★
              </Link>
            ))}
            <Link href={filterHref(stars, !unanswered)} aria-current={unanswered ? "true" : undefined} className={cn(btn.base, unanswered ? btn.secondary : btn.ghost)}>
              Yalnız yanıtlanmamış
            </Link>
          </nav>
          {reviews.items.length === 0 ? (
            <EmptyState icon={<MessageSquareText aria-hidden className="size-6" />} title={reviews.total ? "Bu süzgece uyan yorum yok" : "Henüz yorum çekilmedi"}>
              {reviews.total ? null : "İlk haftalık çekimde son 200 yorum gelir; sonra her hafta yeni yorumlar eklenir."}
            </EmptyState>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {reviews.items.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 py-3 text-[13px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars value={r.rating} />
                    <span className="text-muted">{r.authorInitials ?? "Anonim"}</span>
                    <span className="text-muted">{r.publishedAt ? fmtDate(r.publishedAt) : `görüldü ${fmtDate(r.firstSeenAt)}`}</span>
                    {r.hasOwnerAnswer ? <Badge tone="success">Yanıtlandı</Badge> : <Badge tone={r.rating != null && r.rating <= 2 ? "danger" : "warning"}>Yanıtlanmamış</Badge>}
                  </div>
                  {r.text ? <p className="break-words whitespace-pre-line">{r.text}</p> : <p className="text-muted">Yalnız puan, metin yok.</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {isAdmin ? (
        <Card
          title="Profil ekle"
          description={`Bifire ve en fazla ${MAX_COMPETITOR_PROFILES} rakip (${Math.max(0, competitorSlots)} yer kaldı). Rakipler Rakipler sayfasındaki listeden seçilir.`}
        >
          {targets.length === 0 ? (
            <Notice tone="info">
              Eklenebilecek kayıt yok. Önce <TextLink href="/rakipler">Rakipler</TextLink> sayfasından rakip ekleyin.
            </Notice>
          ) : (
            <LookupProfileForm targets={targets} costText={`Arama başına ≈ ${fmtUsd(INFO_LIVE_USD, 4)} (DataForSEO). Haftalık güncelleme tahmini: ${fmtUsd(ov.estimate.estimatedUsd, 4)}.`} />
          )}
          {ov.lastTask ? (
            <p className="mt-4 text-xs text-muted">
              Son yorum çekimi: {fmtDateTime(ov.lastTask.postedAt)} · {ov.lastTask.status === "DONE" ? `${ov.lastTask.newCount} yeni yorum` : ov.lastTask.status === "RUNNING" ? "toplanıyor" : `başarısız${ov.lastTask.error ? `: ${ov.lastTask.error}` : ""}`}
            </p>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
