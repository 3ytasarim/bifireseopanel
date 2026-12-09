import type { Metadata } from "next";
import { Card, DataTable, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "İşlem kayıtları" };

const ACTION_LABEL: Record<string, string> = {
  login: "Giriş",
  login_failed: "Başarısız giriş",
  logout: "Çıkış",
  password_set: "Şifre belirlendi",
  password_reset_requested: "Şifre sıfırlama istendi",
  user_invited: "Kullanıcı davet edildi",
  user_invite_resent: "Davet yenilendi",
  user_role_changed: "Rol değişti",
  user_disabled: "Kullanıcı devre dışı",
  user_enabled: "Kullanıcı etkin",
  user_mfa_reset: "2FA sıfırlandı",
  mfa_enabled: "2FA açıldı",
  mfa_disabled: "2FA kapatıldı",
  sessions_revoked: "Oturumlar kapatıldı",
  integration_secrets_saved: "Entegrasyon bilgisi kaydedildi",
  integration_cleared: "Entegrasyon bilgisi silindi",
  integration_tested: "Bağlantı test edildi",
  settings_updated: "Ayar değişti",
  schedule_enabled: "Zamanlayıcı başlatıldı",
  schedule_disabled: "Zamanlayıcı durduruldu",
  job_run_manual: "İş elle başlatıldı",
};

export default async function AuditPage() {
  await requireAdmin();
  const rows = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 150, include: { actor: { select: { name: true } } } });
  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="İşlem kayıtları" description="Son 150 kayıt. Şifre, anahtar ve kod gibi gizli değerler kayda hiçbir zaman yazılmaz; IP adresi yalnız tek yönlü özet olarak tutulur." />
      <Card>
        <DataTable
          head={["Zaman", "Kişi", "İşlem", "Ayrıntı"]}
          empty="Henüz kayıt yok."
          rows={rows.map((r) => [
            <span key="t" className="whitespace-nowrap">
              {fmtDateTime(r.createdAt)}
            </span>,
            r.actor?.name ?? <span key="a" className="text-muted">—</span>,
            ACTION_LABEL[r.action] ?? r.action,
            <span key="s" className="text-xs text-muted">
              {r.summary ?? r.entityId ?? ""}
            </span>,
          ])}
        />
      </Card>
    </>
  );
}
