"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { initialState, type ActionState } from "@/lib/action";
import { FormMessage, SubmitButton } from "./form";
import { btn, cn } from "./primitives";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/**
 * Tek düğmeli veya basit form (sunucu bileşeninden bağlanmış action ile). Sonuç mesajı formun içinde gösterilir.
 * `confirm` verilirse gönderimden önce tarayıcı onayı istenir (geri alınamaz/ücretli işlemler).
 */
export function ActionForm({
  action,
  label,
  pendingText,
  variant = "secondary",
  confirm,
  children,
  className,
  inline,
}: {
  action: Action;
  label: ReactNode;
  pendingText?: string;
  variant?: keyof typeof btn;
  confirm?: string;
  children?: ReactNode;
  className?: string;
  inline?: boolean;
}) {
  const [state, formAction] = useActionState(action, initialState);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className={cn(inline ? "inline-flex flex-col gap-2" : "flex flex-col gap-3", className)}
    >
      {children}
      <div>
        <SubmitButton variant={variant} pendingText={pendingText}>
          {label}
        </SubmitButton>
      </div>
      <FormMessage state={state} />
      {state.reveal ? <RevealBox value={state.reveal} /> : null}
    </form>
  );
}

/** Yalnız bir kez gösterilen değer (davet bağlantısı gibi) + kopyala düğmesi. */
export function RevealBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-accent/30 bg-accent-soft p-3">
      <p className="text-xs font-semibold text-accent-ink">Bu bağlantı yalnızca şimdi gösteriliyor. Güvenli bir kanaldan iletin.</p>
      <div className="mt-2 flex gap-2">
        <input readOnly value={value} aria-label="Bağlantı" className="min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <button
          type="button"
          className={cn(btn.base, btn.secondary, "shrink-0")}
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          }}
        >
          {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied ? "Kopyalandı" : "Kopyala"}
        </button>
      </div>
    </div>
  );
}
