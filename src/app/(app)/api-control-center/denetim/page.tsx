import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/guard";
import { Badge, Card, DataTable } from "@/components/ui/primitives";
import { inputClass } from "@/components/ui/input-class";
import { ACTION_LABEL } from "@/lib/audit-labels";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { handlerLabel } from "@/lib/jobs/handlers";
import { getProject } from "@/lib/project";
import { JOB_STATUS, errorHistory, sourceFilters } from "@/lib/services/control-center";

export const metadata: Metadata = { title: "API Control Center · Hata & Denetim" };

const GROUPS: Record<string, { label: string; prefixes: string[] }> = {
  giris: { label: "Giriş ve güvenlik", prefixes: ["login", "logout", "password_", "mfa_", "sessions_", "user_"] },
  ayar: { label: "Ayar ve entegrasyon", prefixes: ["settings_", "integration_", "dataforseo_", "schedule_"] },
  is: { label: "Ücretli iş ve çalıştırma", prefixes: ["job_", "serp_", "ai_run", "labs_", "gbp_requested", "mentions_pilot", "general_analysis"] },
  icerik: { label: "İçerik ve görev", prefixes: ["keyword_", "competitor_", "task_", "report_", "opportunity_", "ai_prompt", "ai_citation", "content_plan", "gbp_profile"] },
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ kaynak?: string; grup?: string; kisi?: string }> }) {
  await requireAdmin(); // düzen ile sayfa paralel çizilir; düzendeki kontrol sayfa içeriğini korumaz
  const sp = await searchParams;
  const sources = sourceFilters();
  const source = sources.some((s) => s.key === sp.kaynak) ? sp.kaynak! : null;
  const group = sp.grup && GROUPS[sp.grup] ? GROUPS[sp.grup] : null;
  const project = await getProject();
  const [errors, users, audit] = await Promise.all([
    errorHistory(project.id, source),
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.auditLog.findMany({
      where: {
        ...(group ? { OR: group.prefixes.map((p) => ({ action: { startsWith: p } })) } : {}),
        ...(sp.kisi && /^[0-9a-f-]{36}$/i.test(sp.kisi) ? { actorId: sp.kisi } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 150,
      include: { actor: { select: { name: true } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <Card title="Hata geçmişi" description="Başarısız API çağrıları ve hata veren, atlanan ya da doğrulama bekleyen işler (son 80).">
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Kaynak
            <select name="kaynak" defaultValue={source ?? ""} className={inputClass}>
              <option value="">Tümü</option>
              {sources.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {sp.grup ? <input type="hidden" name="grup" value={sp.grup} /> : null}
          {sp.kisi ? <input type="hidden" name="kisi" value={sp.kisi} /> : null}
          <button type="submit" className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-[13px] font-semibold hover:border-accent">
            Süz
          </button>
        </form>
        <DataTable
          label="Hata geçmişi"
          empty={source ? "Bu kaynakta kayıtlı hata yok." : "Kayıtlı hata yok."}
          head={["Zaman", "Tür", "Kaynak / iş", "Ayrıntı"]}
          rows={errors.map((e) => [
            <span key="t" className="whitespace-nowrap">{fmtDateTime(e.at)}</span>,
            e.status ? <Badge key="b" tone={JOB_STATUS[e.status][1]}>{JOB_STATUS[e.status][0]}</Badge> : <Badge key="b" tone="danger">Çağrı hatası</Badge>,
            e.jobType ? handlerLabel(e.jobType) : <code key="c" className="text-xs">{e.title}</code>,
            <span key="d" className="text-xs text-muted">{e.detail}</span>,
          ])}
        />
      </Card>

      <Card title="Denetim kaydı" description="Son 150 kayıt. Şifre, anahtar ve kod gibi gizli değerler kayda hiçbir zaman yazılmaz; IP adresi yalnız tek yönlü özet olarak tutulur.">
        <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
          {source ? <input type="hidden" name="kaynak" value={source} /> : null}
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            İşlem grubu
            <select name="grup" defaultValue={sp.grup ?? ""} className={inputClass}>
              <option value="">Tümü</option>
              {Object.entries(GROUPS).map(([k, g]) => (
                <option key={k} value={k}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Kişi
            <select name="kisi" defaultValue={sp.kisi ?? ""} className={inputClass}>
              <option value="">Herkes</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 text-[13px] font-semibold hover:border-accent">
            Süz
          </button>
        </form>
        <DataTable
          label="Denetim kaydı"
          head={["Zaman", "Kişi", "İşlem", "Ayrıntı"]}
          empty="Bu süzgeçle kayıt yok."
          rows={audit.map((r) => [
            <span key="t" className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</span>,
            r.actor?.name ?? <span key="a" className="text-muted">—</span>,
            ACTION_LABEL[r.action] ?? r.action,
            <span key="s" className="text-xs text-muted">{r.summary ?? r.entityId ?? ""}</span>,
          ])}
        />
      </Card>
    </div>
  );
}
