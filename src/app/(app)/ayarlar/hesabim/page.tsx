import type { Metadata } from "next";
import QRCode from "qrcode";
import { cookies } from "next/headers";
import { ActionForm } from "@/components/ui/action-form";
import { Badge, Card, Notice, PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";
import { ROLE_LABEL } from "@/lib/auth/permissions";
import { otpauthUrl } from "@/lib/auth/totp";
import { decrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { adminMfaRequired, env } from "@/lib/env";
import { fmtDateTime } from "@/lib/format";
import { THEME_COOKIE } from "@/lib/theme";
import { cancelMfaSetup, revokeOtherSessions, setTheme, startMfaSetup } from "../actions";
import { MfaConfirmForm, MfaDisableForm, MfaRotateForm } from "./mfa-forms";

export const metadata: Metadata = { title: "Hesabım" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ "2fa"?: string }> }) {
  const actor = await requireActor({ allowMissingMfa: true });
  const sp = await searchParams;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { mfaEnabled: true, mfaPendingSecretEnc: true, lastLoginAt: true } });
  const sessions = await prisma.session.count({ where: { userId: actor.id, revokedAt: null, expiresAt: { gt: new Date() } } });
  const theme = (await cookies()).get(THEME_COOKIE)?.value ?? "system";
  const required = actor.role === "ADMIN" && adminMfaRequired();

  let pending: { secret: string; qr: string } | null = null;
  if (user.mfaPendingSecretEnc) {
    const secret = decrypt(user.mfaPendingSecretEnc, env().DATA_ENCRYPTION_KEY);
    const qr = await QRCode.toDataURL(otpauthUrl(secret, actor.email), { margin: 1, width: 220 });
    pending = { secret, qr };
  }

  return (
    <>
      <PageHeader eyebrow="Ayarlar" title="Hesabım" description={`${actor.name} · ${actor.email} · ${ROLE_LABEL[actor.role]}`} />
      {sp["2fa"] === "zorunlu" && !user.mfaEnabled ? (
        <div className="mb-4">
          <Notice tone="warning" title="İki adımlı doğrulama gerekli">
            Yönetici hesapları panele girmeden önce iki adımlı doğrulamayı açmalıdır.
          </Notice>
        </div>
      ) : null}
      {sp["2fa"] === "acildi" && user.mfaEnabled ? (
        <div className="mb-4">
          <Notice tone="success" title="İki adımlı doğrulama açıldı">
            Diğer cihazlardaki oturumlar kapatıldı.
          </Notice>
        </div>
      ) : null}
      {sp["2fa"] === "yenilendi" && user.mfaEnabled ? (
        <div className="mb-4">
          <Notice tone="success" title="Anahtar yenilendi">
            Eski anahtar artık çalışmaz; doğrulama uygulamasındaki eski kaydı silebilirsiniz. Diğer cihazlardaki oturumlar kapatıldı.
          </Notice>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title={
            <span className="flex items-center gap-2">
              İki adımlı doğrulama {user.mfaEnabled ? <Badge tone="success">Açık</Badge> : <Badge>Kapalı</Badge>}
            </span>
          }
          description="Girişte şifreye ek olarak doğrulama uygulamasındaki 6 haneli kod istenir."
        >
          {user.mfaEnabled && !pending ? (
            <div className="flex flex-col gap-5">
              {required ? (
                <p className="text-[13px] text-muted">Yönetici hesaplarında zorunludur; kapatılamaz. Telefonunuzu kaybederseniz başka bir yönetici 2FA&apos;nızı sıfırlayabilir.</p>
              ) : (
                <MfaDisableForm />
              )}
              <div className="border-t border-line pt-4">
                <h3 className="mb-1 text-[13px] font-semibold">Anahtarı yenile</h3>
                <p className="mb-3 text-[13px] text-muted">
                  Anahtar başka biriyle paylaşıldıysa, ekran görüntüsüne girdiyse ya da telefon değiştiyse yenileyin. Yeni anahtar onaylanınca eskisi çalışmaz ve diğer cihazlardaki oturumlar kapanır.
                </p>
                <MfaRotateForm />
              </div>
            </div>
          ) : pending ? (
            <div className="flex flex-col gap-4 sm:flex-row">
              {/* eslint-disable-next-line @next/next/no-img-element -- veri URL'si, optimizasyon gerekmez */}
              <img src={pending.qr} alt="Doğrulama uygulamasıyla taranacak QR kod" width={180} height={180} className="rounded-lg border border-line bg-white p-2" />
              <div className="min-w-0 flex-1">
                {user.mfaEnabled ? (
                  <p className="mb-3 text-[13px]">
                    <strong>Yeni anahtar.</strong> Onaylayana kadar eski anahtar çalışmaya devam eder.
                  </p>
                ) : null}
                <ol className="mb-3 list-decimal pl-5 text-[13px]">
                  <li>Google Authenticator, 1Password veya benzeri uygulamayla QR kodu tarayın{user.mfaEnabled ? " (yeni kayıt olarak)" : ""}.</li>
                  <li>Uygulamanın {user.mfaEnabled ? "yeni kayıtta " : ""}gösterdiği 6 haneli kodu girin.</li>
                </ol>
                <p className="mb-3 text-xs text-muted">
                  Tarayamıyorsanız anahtar: <code className="font-mono break-all">{pending.secret}</code>
                </p>
                <MfaConfirmForm rotate={user.mfaEnabled} />
                <div className="mt-3">
                  <ActionForm action={cancelMfaSetup} label={user.mfaEnabled ? "Yenilemeyi bırak" : "Kurulumu bırak"} variant="secondary" />
                </div>
              </div>
            </div>
          ) : (
            <ActionForm action={startMfaSetup} label="Kurulumu başlat" variant="primary" />
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card title="Oturumlar" description={`Açık oturum: ${sessions} · Son giriş: ${fmtDateTime(user.lastLoginAt)}`}>
            <ActionForm action={revokeOtherSessions} label="Diğer cihazlardan çıkış yap" confirm="Bu cihaz dışındaki tüm oturumlar kapatılsın mı?" />
          </Card>
          <Card title="Görünüm" description="Seçiminiz bu tarayıcıda saklanır.">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["system", "Sistem"],
                  ["light", "Açık"],
                  ["dark", "Koyu"],
                ] as const
              ).map(([v, l]) => (
                <ActionForm key={v} inline action={setTheme.bind(null, v)} label={theme === v ? `✓ ${l}` : l} variant={theme === v ? "primary" : "secondary"} />
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
