import Link from "next/link";
import { btn, cn } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center px-6">
      <p className="text-xs font-bold tracking-[0.14em] text-accent-ink uppercase">404</p>
      <h1 className="mt-2 text-2xl font-bold">Sayfa bulunamadı</h1>
      <p className="mt-2 text-sm text-muted">Aradığınız ekran taşınmış ya da hiç olmamış olabilir.</p>
      <Link href="/" className={cn(btn.base, btn.secondary, "mt-6")}>
        Genel Bakış&apos;a dön
      </Link>
    </main>
  );
}
