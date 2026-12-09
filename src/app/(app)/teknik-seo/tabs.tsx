import Link from "next/link";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { key: "tarama", label: "Tarama", href: "/teknik-seo" },
  { key: "gorevler", label: "Görevler", href: "/teknik-seo/gorevler" },
] as const;

export function TechTabs({ active, counts }: { active: (typeof TABS)[number]["key"]; counts?: { tasks?: number } }) {
  return (
    <nav aria-label="Teknik SEO bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-[13px] font-semibold whitespace-nowrap transition-colors",
            active === t.key ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
          )}
        >
          {t.label}
          {t.key === "gorevler" && counts?.tasks ? <span className="tabular rounded-full bg-accent-soft px-2 text-xs text-accent-ink">{counts.tasks}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
