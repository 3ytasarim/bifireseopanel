"use client";

import { useActionState } from "react";
import { initialState } from "@/lib/action";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { confirmMfa, disableMfa, startMfaRotation } from "../actions";

export function MfaConfirmForm({ rotate = false }: { rotate?: boolean }) {
  const [state, action] = useActionState(confirmMfa, initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <FormMessage state={state} />
      <Field label="6 haneli kod" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} error={state.errors?.code} />
      <div>
        <SubmitButton pendingText="Doğrulanıyor…">{rotate ? "Doğrula ve anahtarı değiştir" : "Doğrula ve aç"}</SubmitButton>
      </div>
    </form>
  );
}

export function MfaRotateForm() {
  const [state, action] = useActionState(startMfaRotation, initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <FormMessage state={state} />
      <Field label="Yenilemek için güncel kod" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} error={state.errors?.code} />
      <div>
        <SubmitButton pendingText="Hazırlanıyor…">Anahtarı yenile</SubmitButton>
      </div>
    </form>
  );
}

export function MfaDisableForm() {
  const [state, action] = useActionState(disableMfa, initialState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <FormMessage state={state} />
      <Field label="Kapatmak için güncel kod" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} error={state.errors?.code} />
      <div>
        <SubmitButton variant="danger" pendingText="Kapatılıyor…">
          İki adımlı doğrulamayı kapat
        </SubmitButton>
      </div>
    </form>
  );
}
