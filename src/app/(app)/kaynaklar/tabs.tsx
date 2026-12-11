"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { href: "/kaynaklar", label: "Search Console" },
  { href: "/kaynaklar/analytics", label: "Analytics (GA4)" },
  { href: "/kaynaklar/bing", label: "Bing" },
  { href: "/kaynaklar/pagespeed", label: "PageSpeed / CrUX" },
];

export function SourceTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Veri kaynakları" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => {
        const active = t.href === "/kaynaklar" ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 px-4 text-[13px] font-semibold whitespace-nowrap transition-colors",
              active ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
