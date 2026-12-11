import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/guard";
import Link from "next/link";
import { Badge, Card, DataTable, Metric, TextLink } from "@/components/ui/primitives";
import { fmtDateTime } from "@/lib/format";
import { getProject } from "@/lib/project";
import { CONN_STATE, connectionsView, type ConnRow } from "@/lib/services/control-center";

export const metadata: Metadata = { title: "API Control Center · Bağlantılar" };

function rowCells(r: ConnRow) {
  const [label, tone] = CONN_STATE[r.state];
  return [
    <div key="k" className="min-w-44">
      <Link href={r.href} className="font-semibold underline-offset-4 hover:text-accent-ink hover:underline">
        {r.label}
      </Link>
      <p className="text-xs text-muted">{r.scope}</p>
    </div>,
    <div key="s" className="min-w-32">
      <Badge tone={tone}>{label}</Badge>
      {r.note ? <p className="mt-1 max-w-64 text-xs text-muted">{r.note}</p> : null}
    </div>,
    <span key="o" className="whitespace-nowrap">{r.lastOkAt ? fmtDateTime(r.lastOkAt) : <span className="text-muted">—</span>}</span>,
    <span key="l" className="whitespace-nowrap">{r.lastAt ? fmtDateTime(r.lastAt) : <span className="text-muted">—</span>}</span>,
    <span key="n" className="whitespace-nowrap">{r.nextAt ? fmtDateTime(r.nextAt) : <span className="text-muted">Zamanlanmadı</span>}</span>,
    <span key="p" className="tabular whitespace-nowrap">{r.period}</span>,
    r.sandbox ? <Badge key="e" tone="warning">Test</Badge> : <span key="e" className="text-muted">Gerçek</span>,
    <Link key="h" href={`/api-control-center/denetim?kaynak=${encodeURIComponent(r.key)}`} className="text-xs font-semibold whitespace-nowrap text-accent-ink underline-offset-4 hover:underline">
      Hata geçmişi
    </Link>,
  ];
}

const HEAD = ["Kaynak", "Durum", "Son başarılı", "Son sorgu", "Sonraki çalışma", "Bu ay", "Ortam", ""];

export default async function ConnectionsPage() {
  await requireAdmin(); // düzen ile sayfa paralel çizilir; düzendeki kontrol sayfa içeriğini korumaz
  const project = await getProject();
  const { rows } = await connectionsView(project.id);
  const count = (s: ConnRow["state"]) => rows.filter((r) => r.state === s).length;
  const integrations = rows.filter((r) => r.group === "Entegrasyon");
  const dfs = rows.filter((r) => r.group === "DataForSEO");
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Aktif kaynak" value={`${count("active")} / ${rows.length}`} />
        <Metric label="Hata veya yetki sorunu" value={count("error") + count("auth")} hint="Satırdaki “Hata geçmişi” ayrıntıyı gösterir." />
        <Metric label="Yapılandırılmadı" value={count("unconfigured")} hint="Anahtarlar Ayarlar › Entegrasyonlar'dan girilir." />
        <Metric label="Pasif" value={count("passive")} hint="DataForSEO aileleri menüden açılıp kapatılır." />
      </div>
      <Card title="Entegrasyonlar" description="Google, Bing, site ve OpenAI. “Bu ay”: bu takvim ayında başarıyla biten iş sayısı." actions={<TextLink href="/ayarlar/entegrasyonlar">Anahtarları yönet →</TextLink>}>
        <DataTable label="Entegrasyon durumu" head={HEAD} rows={integrations.map(rowCells)} />
      </Card>
      <Card title="DataForSEO aileleri" description="Durum: kimlik + aile/uç anahtarı + son çağrı sonucu. “Bu ay”: çağrı sayısı ve gerçek maliyet." actions={<TextLink href="/dataforseo">Aileleri yönet →</TextLink>}>
        <DataTable label="DataForSEO aile durumu" head={HEAD} rows={dfs.map(rowCells)} />
      </Card>
    </div>
  );
}
