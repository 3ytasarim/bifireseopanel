"use client";

import { useFormStatus } from "react-dom";
import { inputClass } from "./input-class";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { btn, cn, Notice } from "./primitives";

export { inputClass };

export function SubmitButton({ children, variant = "primary", className, pendingText, ...rest }: { children: ReactNode; variant?: keyof typeof btn; className?: string; pendingText?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || rest.disabled} aria-busy={pending} className={cn(btn.base, btn[variant], className)} {...rest}>
      {pending ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : null}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; error?: string; help?: ReactNode };

export function Field({ label, name, error, help, className, type, ...rest }: FieldProps) {
  const id = useId();
  const [show, setShow] = useState(false);
  const isPassword = type === "password";
  const describedBy = [error ? `${id}-err` : null, help ? `${id}-help` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <div className="relative">
        <input id={id} name={name} type={isPassword && show ? "text" : type} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={cn(inputClass, isPassword && "pr-12")} {...rest} />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}
            aria-pressed={show}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-muted hover:text-fg"
          >
            {show ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
          </button>
        ) : null}
      </div>
      {help ? (
        <p id={`${id}-help`} className="text-xs text-muted">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-err`} className="text-xs font-semibold text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({ label, name, error, help, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; name: string; error?: string; help?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <select id={id} name={name} aria-invalid={error ? true : undefined} className={inputClass} {...rest}>
        {children}
      </select>
      {help ? <p className="text-xs text-muted">{help}</p> : null}
      {error ? <p className="text-xs font-semibold text-danger">{error}</p> : null}
    </div>
  );
}

/** Formun genel sonucu (alan hataları alanların altında gösterilir). */
export function FormMessage({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>;
}
