import type { Metadata } from "next";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, DataTable, PageHeader } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth/guard";
import { ROLE_HINT, ROLE_LABEL } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { resendInvite, resetUserMfa, toggleUserRole, toggleUserStatus } from "../actions";
import { InviteForm } from "../settings-forms";

export const metadata: Metadata = { title: "Kullanıcılar" };

const STATUS: Record<string, [string, "success" | "info" | "neutral"]> = {
  ACTIVE: ["Aktif", "success"],
  INVITED: ["Davet bekliyor", "info"],
  DISABLED: ["Devre dışı", "neutral"],
};

export default async function UsersPage() {
  const actor = await requireAdmin();
  const users = await prisma.user.findMany({ orderBy: [{ status: "asc" }, { name: "asc" }] });

  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="Kullanıcılar" description="Panel 1–2 kişi için tasarlandı. Raporları yalnız e-postayla alacak kişiler için hesap gerekmez (rapor alıcıları Ayarlar › Kritik kontroller ve uyarılar sayfasından yönetilir)." />
      <div className="flex flex-col gap-4">
        <Card title="Kullanıcı davet et" description={`${ROLE_LABEL.ADMIN}: ${ROLE_HINT.ADMIN} ${ROLE_LABEL.VIEWER}: ${ROLE_HINT.VIEWER}`}>
          <InviteForm />
        </Card>
        <Card title="Kullanıcılar">
          <DataTable
            head={["Kullanıcı", "Rol", "Durum", "2FA", "Son giriş", ""]}
            rows={users.map((u) => {
              const self = u.id === actor.id;
              return [
                <div key="u">
                  <p className="font-semibold">
                    {u.name} {self ? <span className="text-xs font-normal text-muted">(siz)</span> : null}
                  </p>
                  <p className="text-xs text-muted">{u.email}</p>
                </div>,
                ROLE_LABEL[u.role],
                <Badge key="s" tone={STATUS[u.status][1]}>
                  {STATUS[u.status][0]}
                </Badge>,
                u.mfaEnabled ? <Badge key="m" tone="success">Açık</Badge> : <Badge key="m">Kapalı</Badge>,
                fmtDateTime(u.lastLoginAt),
                self ? null : (
                  <div key="a" className="flex flex-wrap gap-2">
                    {u.status === "INVITED" ? <ActionForm inline action={resendInvite.bind(null, u.id)} label="Yeni bağlantı" variant="ghost" /> : null}
                    <ActionForm inline action={toggleUserRole.bind(null, u.id)} label={u.role === "ADMIN" ? "Salt okur yap" : "Yönetici yap"} variant="ghost" confirm={`${u.name} kullanıcısının rolü değişsin mi? Açık oturumları kapatılır.`} />
                    {u.status !== "INVITED" ? (
                      <ActionForm inline action={toggleUserStatus.bind(null, u.id)} label={u.status === "DISABLED" ? "Etkinleştir" : "Devre dışı bırak"} variant={u.status === "DISABLED" ? "ghost" : "danger"} confirm={u.status === "DISABLED" ? undefined : `${u.name} devre dışı bırakılsın mı? Tüm oturumları kapatılır.`} />
                    ) : null}
                    {u.mfaEnabled ? <ActionForm inline action={resetUserMfa.bind(null, u.id)} label="2FA sıfırla" variant="ghost" confirm={`${u.name} için iki adımlı doğrulama sıfırlansın mı?`} /> : null}
                  </div>
                ),
              ];
            })}
          />
        </Card>
      </div>
    </>
  );
}
