import Link from "next/link";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { key: "envanter", label: "Envanter", href: "/sayfalar" },
  { key: "takvim", label: "İçerik takvimi →", href: "/icerik/takvim" },
] as const;

export function SectionTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Sayfalar bölümleri" className="mb-5 flex gap-1 border-b border-line">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-[13px] font-semibold transition-colors",
            active === t.key ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
