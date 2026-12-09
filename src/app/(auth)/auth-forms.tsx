"use client";

import Link from "next/link";
import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { login, requestPasswordReset, setPassword, verifyMfa } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState(login, initialState);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="E-posta" name="email" type="email" autoComplete="username" required defaultValue={state.values?.email} error={state.errors?.email} />
      <Field label="Şifre" name="password" type="password" autoComplete="current-password" required error={state.errors?.password} />
      <SubmitButton variant="accent" className="w-full" pendingText="Giriş yapılıyor…">
        Giriş yap
      </SubmitButton>
      <Link href="/sifremi-unuttum" className="self-center text-[13px] font-semibold text-accent-ink underline-offset-4 hover:underline">
        Şifremi unuttum
      </Link>
    </form>
  );
}

export function MfaForm({ next }: { next?: string }) {
  const [state, action] = useActionState(verifyMfa, initialState);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="6 haneli kod" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} required autoFocus error={state.errors?.code} help="Doğrulama uygulamanızdaki (Google Authenticator, 1Password vb.) güncel kod." />
      <SubmitButton variant="accent" className="w-full" pendingText="Doğrulanıyor…">
        Doğrula
      </SubmitButton>
    </form>
  );
}

export function ResetRequestForm() {
  const [state, action] = useActionState(requestPasswordReset, initialState);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label="E-posta" name="email" type="email" autoComplete="username" required defaultValue={state.values?.email} error={state.errors?.email} />
      <SubmitButton variant="accent" className="w-full" pendingText="Gönderiliyor…">
        Sıfırlama bağlantısı gönder
      </SubmitButton>
      <Link href="/giris" className="self-center text-[13px] font-semibold text-accent-ink underline-offset-4 hover:underline">
        Girişe dön
      </Link>
    </form>
  );
}

export function SetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(setPassword, initialState);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <Field label="Yeni şifre" name="password" type="password" autoComplete="new-password" required error={state.errors?.password} help="En az 12 karakter; büyük harf, küçük harf ve rakam içermeli." />
      <Field label="Yeni şifre (tekrar)" name="confirm" type="password" autoComplete="new-password" required error={state.errors?.confirm} />
      <SubmitButton variant="accent" className="w-full" pendingText="Kaydediliyor…">
        Şifreyi kaydet
      </SubmitButton>
    </form>
  );
}
