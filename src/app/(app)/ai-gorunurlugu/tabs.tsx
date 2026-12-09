import Link from "next/link";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { key: "genel", label: "Genel bakış", href: "/ai-gorunurlugu", admin: false },
  { key: "sorular", label: "Sorular", href: "/ai-gorunurlugu/sorular", admin: false },
  { key: "bing", label: "Bing AI raporu", href: "/ai-gorunurlugu/bing", admin: false },
  { key: "ai-overview", label: "AI Overview (pilot)", href: "/ai-gorunurlugu/ai-overview", admin: false },
  { key: "ayarlar", label: "Ayarlar", href: "/ai-gorunurlugu/ayarlar", admin: true },
] as const;

export function AiTabs({ active, isAdmin }: { active: (typeof TABS)[number]["key"]; isAdmin: boolean }) {
  return (
    <nav aria-label="AI görünürlüğü bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.filter((t) => isAdmin || !t.admin).map((t) => (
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
