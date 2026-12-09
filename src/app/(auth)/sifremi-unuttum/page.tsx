import type { Metadata } from "next";
import { ResetRequestForm } from "../auth-forms";

export const metadata: Metadata = { title: "Şifremi unuttum" };

export default function ForgotPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Şifre sıfırlama</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Hesabınızın e-posta adresini yazın; 1 saat geçerli bir bağlantı gönderelim.</p>
      <ResetRequestForm />
    </>
  );
}
