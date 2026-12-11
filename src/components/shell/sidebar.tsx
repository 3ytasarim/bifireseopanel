"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Menu, X } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { NAV, isActive } from "./nav";

export function Sidebar({ user, logoutAction }: { user: { name: string; roleLabel: string; isAdmin: boolean }; logoutAction: () => Promise<void> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Mobil menü: bağlantıya tıklayınca, arka plana tıklayınca veya Escape ile kapanır.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface/90 px-4 py-2 backdrop-blur lg:hidden">
        <Image src="/brand/bifire-logo.png" alt="Bifire Şömine" width={740} height={196} className="h-auto w-[112px] dark:hidden" priority />
        <Image src="/brand/bifire-logo-light.png" alt="" width={740} height={196} className="hidden h-auto w-[112px] dark:block" />
        <button type="button" onClick={() => setOpen(true)} aria-label="Menüyü aç" aria-expanded={open} aria-controls="app-nav" className="grid size-11 place-items-center rounded-lg text-fg hover:bg-surface-2">
          <Menu aria-hidden className="size-5" />
        </button>
      </div>

      {open ? <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setOpen(false)} aria-hidden /> : null}

      <aside
        id="app-nav"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col bg-nav text-nav-fg transition-transform duration-300 ease-out-expo lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-start justify-between border-b border-white/10 px-6 pt-6 pb-5">
          <div>
            <Image src="/brand/bifire-logo-light.png" alt="Bifire Şömine" width={740} height={196} className="h-auto w-[150px]" priority />
            <p className="mt-3 text-[11px] font-semibold tracking-[0.16em] text-nav-muted uppercase">SEO–GEO Control</p>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Menüyü kapat" className="grid size-11 place-items-center rounded-lg text-nav-muted hover:text-white lg:hidden">
            <X aria-hidden className="size-5" />
          </button>
        </div>

        <nav aria-label="Ana menü" className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="flex flex-col gap-0.5">
            {NAV.filter((item) => !item.adminOnly || user.isAdmin).map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-lg border-l-[3px] px-3 text-[13.5px] transition-colors duration-200",
                      active ? "border-accent bg-nav-active font-semibold text-white" : "border-transparent text-nav-fg/85 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <Icon aria-hidden className={cn("size-[18px] shrink-0", active ? "text-accent" : "text-nav-muted")} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="border-t border-white/10 px-4 py-4">
          <p className="truncate px-2 text-[13px] font-semibold text-white">{user.name}</p>
          <p className="px-2 text-xs text-nav-muted">{user.roleLabel}</p>
          <form action={logoutAction} className="mt-2">
            <button type="submit" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-[13px] text-nav-fg/85 hover:bg-white/5 hover:text-white">
              <LogOut aria-hidden className="size-4" /> Çıkış yap
            </button>
          </form>
        </div>
      </aside>
    </>
  );
}
