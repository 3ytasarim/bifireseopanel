import Link from "next/link";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { key: "harita", label: "Harita sıralaması", href: "/yerel" },
  { key: "profil", label: "İşletme profili ve yorumlar", href: "/yerel/isletme-profili" },
  { key: "kayitlar", label: "Diğer kayıtlar", href: "/yerel/kayitlar" },
  { key: "anilmalar", label: "Web'de anılmalar", href: "/yerel/anilmalar" },
] as const;

export function LocalTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Yerel ve itibar bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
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
