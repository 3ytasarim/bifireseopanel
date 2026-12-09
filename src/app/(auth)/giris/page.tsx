import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Notice } from "@/components/ui/primitives";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "../auth-forms";

export const metadata: Metadata = { title: "Giriş" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; sifre?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const sp = await searchParams;
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Giriş yapın</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Yetkili hesabınızla devam edin.</p>
      {sp.sifre === "tamam" ? (
        <div className="mb-4">
          <Notice tone="success">Şifreniz kaydedildi. Yeni şifrenizle giriş yapabilirsiniz.</Notice>
        </div>
      ) : null}
      <LoginForm next={sp.next} />
    </>
  );
}
