import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { MfaForm } from "../../auth-forms";

export const metadata: Metadata = { title: "İki adımlı doğrulama" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/giris");
  if (!session.mfaPending) redirect("/");
  const sp = await searchParams;
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">İki adımlı doğrulama</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Doğrulama uygulamanızdaki 6 haneli kodu girin.</p>
      <MfaForm next={sp.next} />
    </>
  );
}
