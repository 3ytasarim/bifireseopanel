import Link from "next/link";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { key: "siralama", label: "Sıralama karşılaştırması", href: "/rakipler" },
  { key: "backlink", label: "Backlink", href: "/rakipler/backlink" },
  { key: "firsatlar", label: "Bağlantı fırsatları", href: "/rakipler/firsatlar" },
  { key: "kelime", label: "Kelime fırsatları", href: "/rakipler/kelime-firsatlari" },
  { key: "kesif", label: "Organik rakip keşfi", href: "/rakipler/kesif" },
] as const;

export function CompetitorTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Rakipler ve bağlantılar bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={active === t.key ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 px-4 text-[13px] font-semibold whitespace-nowrap transition-colors",
            active === t.key ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
