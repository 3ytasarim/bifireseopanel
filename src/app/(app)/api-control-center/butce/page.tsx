import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/guard";
import { Badge, Card, DataTable, Metric, SourceChip, type Tone } from "@/components/ui/primitives";
import { fmtDateTime, fmtUsd } from "@/lib/format";
import { getProject } from "@/lib/project";
import { usedPercent } from "@/lib/budget";
import { balanceSummary } from "@/lib/services/balance-summary";
import { budgetView } from "@/lib/services/control-center";
import { BalanceForm } from "../../ayarlar/settings-forms";
import { BudgetForm } from "../budget-form";

export const metadata: Metadata = { title: "API Control Center · Bütçe & Maliyet" };

const pctTone = (p: number | null): Tone => (p === null ? "neutral" : p >= 100 ? "danger" : p >= 90 ? "danger" : p >= 70 ? "warning" : "success");
const RES: Record<string, [string, Tone]> = { OPEN: ["Ayrıldı", "info"], CLOSED: ["Kapandı", "success"], RELEASED: ["Serbest", "neutral"] };

function Bar({ spent, reserved, limit }: { spent: number; reserved: number; limit: number }) {
  if (!(limit > 0)) return <span className="text-xs text-muted">Sınır yok</span>;
  const s = Math.min(100, (spent / limit) * 100);
  const r = Math.min(100 - s, (reserved / limit) * 100);
  return (
    <div className="h-2 w-full min-w-28 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`Harcanan %${Math.round(s)}, ayrılan %${Math.round(r)}`}>
      <div className="flex h-full">
        <span className="h-full bg-accent" style={{ width: `${s}%` }} />
        <span className="h-full bg-warning/60" style={{ width: `${r}%` }} />
      </div>
    </div>
  );
}

export default async function BudgetPage() {
  await requireAdmin(); // düzen ile sayfa paralel çizilir; düzendeki kontrol sayfa içeriğini korumaz
  const project = await getProject();
  const [v, bal] = await Promise.all([budgetView(project.id), balanceSummary(project.id)]);
  const { all, families, settings } = v.status;
  const pct = usedPercent(all.spentUsd, all.limitUsd);
  const rec = v.reconciliation;
  const today = v.daily[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Bu ay harcanan" value={fmtUsd(all.spentUsd)} hint={all.limitUsd > 0 ? `Bütçe ${fmtUsd(all.limitUsd)} · %${pct}` : "Aylık bütçe tanımlı değil"} />
        <Metric label="Süren işlere ayrılan" value={fmtUsd(all.reservedUsd)} hint="Tahmini tutar; iş bitince gerçek tutarla kapanır." />
        <Metric label="Bugün" value={fmtUsd(today?.cost ?? 0)} hint={`${today?.calls ?? 0} çağrı (İstanbul saati)`} />
        <Metric label="Güncel bakiye" value={bal.balance === null ? null : fmtUsd(bal.balance)} source={<SourceChip source="DataForSEO" kind="Sağlayıcı ölçümü" at={bal.takenAt ? fmtDateTime(bal.takenAt) : null} />} />
      </div>

      <Card
        title="Aylık bütçe"
        description="Yeni ücretli iş, tahmini tutarı (harcanan + ayrılan üstüne) bütçeyi aşacaksa başlatılmaz; zamanlanmış iş “atlandı” olur. %70, %80, %90 ve %100'de uyarı açılır ve e-posta gider (günlük bakiye kontrolüyle)."
        actions={pct !== null ? <Badge tone={pctTone(pct)}>%{pct} kullanıldı</Badge> : null}
      >
        <DataTable
          label="Aile bazında bütçe"
          head={["Kapsam", "Harcanan", "Ayrılan", "Bütçe", "Kullanım", ""]}
          rows={[{ id: "all", label: "Genel (bütün aileler)", spentUsd: all.spentUsd, reservedUsd: all.reservedUsd, limitUsd: all.limitUsd }, ...families.filter((f) => f.spentUsd > 0 || f.reservedUsd > 0 || f.limitUsd > 0)].map((f) => {
            const p = usedPercent(f.spentUsd, f.limitUsd);
            return [
              <span key="l" className={f.id === "all" ? "font-semibold" : undefined}>{f.label}</span>,
              <span key="s" className="tabular">{fmtUsd(f.spentUsd, 4)}</span>,
              <span key="r" className="tabular">{fmtUsd(f.reservedUsd, 4)}</span>,
              <span key="b" className="tabular">{f.limitUsd > 0 ? fmtUsd(f.limitUsd) : "—"}</span>,
              <Bar key="bar" spent={f.spentUsd} reserved={f.reservedUsd} limit={f.limitUsd} />,
              p !== null ? <Badge key="p" tone={pctTone(p)}>%{p}</Badge> : <span key="p" />,
            ];
          })}
        />
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Bütçe ayarları" description="Ay, İstanbul saatine göre ayın 1'inde başlar.">
          <BudgetForm monthlyUsd={settings.monthlyUsd} families={families.map((f) => ({ id: f.id, label: f.label, limitUsd: f.limitUsd, spentUsd: f.spentUsd }))} />
        </Card>
        <div className="flex flex-col gap-4">
          <Card title="Mutabakat (bu ay)" description="Panelin tahmini, sağlayıcının bildirdiği gerçek tutar ve bakiyedeki düşüş yan yana.">
            <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
              <div className="rounded-xl bg-surface-2 p-3">
                <dt className="text-muted">Tahmini (kapanan işler)</dt>
                <dd className="tabular mt-1 text-lg font-bold">{fmtUsd(rec.estimated, 4)}</dd>
              </div>
              <div className="rounded-xl bg-surface-2 p-3">
                <dt className="text-muted">Gerçekleşen (kapanan işler)</dt>
                <dd className="tabular mt-1 text-lg font-bold">{fmtUsd(rec.actualClosed, 4)}</dd>
              </div>
              <div className="rounded-xl bg-surface-2 p-3">
                <dt className="text-muted">Gerçekleşen (bütün çağrılar)</dt>
                <dd className="tabular mt-1 text-lg font-bold">{fmtUsd(rec.actualAll, 4)}</dd>
              </div>
              <div className="rounded-xl bg-surface-2 p-3">
                <dt className="text-muted">Bakiye düşüşü</dt>
                <dd className="tabular mt-1 text-lg font-bold">{rec.balanceDrop === null ? "—" : fmtUsd(rec.balanceDrop, 4)}</dd>
                <dd className="mt-1 text-xs text-muted">
                  {rec.balanceDrop === null
                    ? "Bu ay en az iki bakiye okuması gerekir."
                    : rec.balanceDrop < 0
                      ? "Eksi: bu ay bakiye yüklenmiş; fark karşılaştırılamaz."
                      : `${fmtDateTime(rec.firstAt)} – ${fmtDateTime(rec.lastAt)}`}
                </dd>
              </div>
            </dl>
          </Card>
          <Card title="Bakiye eşikleri" description="Bütçeden bağımsız: bakiye düşünce uyarı ve ücretli işleri durdurma.">
            <BalanceForm value={bal.settings} />
          </Card>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Rezervasyonlar (bu ay)" description="Son 40 kayıt. Süren işin ayrılan tutarı bütçe kontrolüne dahildir.">
          <DataTable
            label="Bütçe rezervasyonları"
            empty="Bu ay ücretli iş başlatılmadı."
            head={["Zaman", "İş", "Tahmini", "Gerçek", "Durum"]}
            rows={v.reservations.map((r) => [
              <span key="t" className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</span>,
              <div key="l">
                <p>{r.label}</p>
                <p className="text-xs text-muted">{r.trigger === "MANUAL" ? "Elle" : "Zamanlanmış"}</p>
              </div>,
              <span key="e" className="tabular">{fmtUsd(Number(r.estimatedUsd), 4)}</span>,
              <span key="a" className="tabular">{r.actualUsd === null ? "—" : fmtUsd(Number(r.actualUsd), 4)}</span>,
              <div key="s">
                <Badge tone={RES[r.status][1]}>{RES[r.status][0]}</Badge>
                {r.outcome && r.status !== "CLOSED" ? <p className="mt-1 max-w-48 text-xs text-muted">{r.outcome}</p> : null}
              </div>,
            ])}
          />
        </Card>
        <Card title="Günlük harcama" description="Son 30 gün, DataForSEO (İstanbul saati).">
          <DataTable
            label="Günlük harcama"
            empty="Son 30 günde DataForSEO çağrısı yok."
            head={["Gün", "Çağrı", "Tutar"]}
            rows={v.daily.map((d) => [d.day.split("-").reverse().join("."), <span key="c" className="tabular">{d.calls}</span>, <span key="m" className="tabular">{fmtUsd(d.cost, 4)}</span>])}
          />
        </Card>
      </div>
    </div>
  );
}
