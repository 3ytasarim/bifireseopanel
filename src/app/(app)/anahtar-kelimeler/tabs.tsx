import Link from "next/link";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { key: "siralama", label: "Sıralama", href: "/anahtar-kelimeler" },
  { key: "rakipler", label: "Rakip sıraları", href: "/anahtar-kelimeler/rakipler" },
  { key: "kelimeler", label: "Kelime yönetimi", href: "/anahtar-kelimeler/kelimeler" },
  { key: "gsc", label: "Search Console sorguları", href: "/anahtar-kelimeler/gsc" },
  { key: "bing", label: "Bing", href: "/anahtar-kelimeler/bing" },
] as const;

export function KeywordTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Anahtar kelime bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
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
