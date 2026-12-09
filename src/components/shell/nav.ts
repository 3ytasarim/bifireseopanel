import type { LucideIcon } from "lucide-react";
import { Bot, FileText, Files, LayoutDashboard, Link2, MapPin, Search, Settings, Wrench } from "lucide-react";

/** Ana menü: kullanıcının yaptığı işe göre 9 başlık (docs/PROJECT_PLAN.md §4). Veri kaynağı menüde değil, kartlarda gösterilir. */
export type NavItem = { href: string; label: string; icon: LucideIcon; adminOnly?: boolean };

export const NAV: NavItem[] = [
  { href: "/", label: "Genel Bakış", icon: LayoutDashboard },
  { href: "/raporlar", label: "Raporlar", icon: FileText },
  { href: "/sayfalar", label: "Sayfalar", icon: Files },
  { href: "/anahtar-kelimeler", label: "Anahtar Kelimeler", icon: Search },
  { href: "/teknik-seo", label: "Teknik SEO & Görevler", icon: Wrench },
  { href: "/rakipler", label: "Rakipler & Bağlantılar", icon: Link2 },
  { href: "/ai-gorunurlugu", label: "AI Görünürlüğü", icon: Bot },
  { href: "/yerel", label: "Yerel & İtibar", icon: MapPin },
  { href: "/ayarlar", label: "Ayarlar", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
