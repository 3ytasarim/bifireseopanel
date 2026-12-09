"use client";

import { RotateCcw } from "lucide-react";
import { btn, cn, Notice } from "@/components/ui/primitives";

export default function AppError({ reset, error }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl py-16">
      <h1 className="mb-4 text-2xl font-bold">Bu ekran yüklenemedi</h1>
      <Notice tone="danger">
        Beklenmeyen bir hata oluştu. Tekrar deneyin; sorun sürerse yöneticiye şu kodu iletin: <code className="font-mono">{error.digest ?? "—"}</code>
      </Notice>
      <button type="button" onClick={reset} className={cn(btn.base, btn.secondary, "mt-6")}>
        <RotateCcw aria-hidden className="size-4" /> Tekrar dene
      </button>
    </div>
  );
}
