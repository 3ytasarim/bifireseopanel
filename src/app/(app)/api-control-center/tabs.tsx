"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { href: "/api-control-center", label: "Bağlantılar" },
  { href: "/api-control-center/butce", label: "Bütçe & Maliyet" },
  { href: "/api-control-center/gorevler", label: "Görevler" },
  { href: "/api-control-center/denetim", label: "Hata & Denetim" },
];

export function ControlTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="API Control Center bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => {
        const active = t.href === "/api-control-center" ? pathname === t.href : pathname.startsWith(t.href);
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
