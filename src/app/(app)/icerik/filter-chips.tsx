import Link from "next/link";
import { cn } from "@/components/ui/primitives";

/** Bağlantı biçiminde filtre çipleri (seçili olan tekrar tıklanınca kalkar). */
export function FilterChips({ items, label }: { items: { href: string; label: string; active: boolean }[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {items.map((i) => (
        <li key={i.href + i.label}>
          <Link
            href={i.href}
            aria-current={i.active ? "true" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full border px-3 text-[13px] font-semibold transition-colors",
              i.active ? "border-accent bg-accent-soft text-accent-ink" : "border-line bg-surface text-muted hover:border-accent hover:text-fg",
            )}
          >
            {i.label}
            {i.active ? <span aria-hidden className="ml-1.5">✕</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
