"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/primitives";

const TABS = [
  { href: "/icerik", label: "Rehberler (1–131)" },
  { href: "/icerik/takvim", label: "Takvim (132–167)" },
  { href: "/icerik/urunler", label: "Ürün grupları" },
  { href: "/icerik/yerel", label: "Yerel sayfalar" },
  { href: "/icerik/dis-yayinlar", label: "Dış yayınlar" },
  { href: "/icerik/firsatlar", label: "Fırsatlar" },
];

export function ContentTabs() {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);
  // Dar ekranda sekmeler yatay kayar: etkin sekme görünür alana getirilir.
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);
  return (
    <nav ref={ref} aria-label="İçerik bölümleri" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => {
        const active = t.href === "/icerik" ? pathname === t.href : pathname.startsWith(t.href);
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
