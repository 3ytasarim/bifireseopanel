import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui/primitives";
import { findValidToken } from "@/lib/auth/tokens";
import { SetPasswordForm } from "../auth-forms";

export const metadata: Metadata = { title: "Şifre belirle" };

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const row = await findValidToken(token);
  if (!row) {
    return (
      <>
        <h1 className="mb-4 text-3xl font-bold tracking-tight">Bağlantı geçersiz</h1>
        <Notice tone="warning">Bu bağlantı kullanılmış ya da süresi dolmuş. Yöneticiden yeni bir bağlantı isteyin.</Notice>
        <Link href="/giris" className="mt-6 inline-block text-[13px] font-semibold text-accent-ink underline-offset-4 hover:underline">
          Girişe dön
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{row.type === "INVITE" ? "Hesabınızı etkinleştirin" : "Yeni şifre belirleyin"}</h1>
      <p className="mt-1 mb-6 text-sm text-muted">{row.user.email}</p>
      <SetPasswordForm token={token} />
    </>
  );
}
