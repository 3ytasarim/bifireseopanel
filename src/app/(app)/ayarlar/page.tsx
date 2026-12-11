import type { Metadata } from "next";
import Link from "next/link";
import { Activity, BellRing, Gauge, KeyRound, Plug, UserCog, Users } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Ayarlar" };

const ITEMS = [
  { href: "/ayarlar/entegrasyonlar", label: "Entegrasyonlar", desc: "Veri kaynaklarının bağlantı durumu, anahtarlar ve bağlantı testi.", icon: Plug, admin: true },
  { href: "/api-control-center", label: "API Control Center", desc: "Kaynak durumu, aylık bütçe ve maliyet, zamanlayıcılar ve iş kuyruğu, hata ve denetim kaydı.", icon: Activity, admin: true },
  { href: "/ayarlar/uyarilar", label: "Kritik kontroller ve uyarılar", desc: "Her gün izlenen önemli sayfalar, robots.txt, site haritası, SSL; e-posta alıcıları.", icon: BellRing, admin: true },
  { href: "/ayarlar/olcum", label: "Ölçüm varsayılanları", desc: "Ülke, dil, cihaz ve harita merkez noktası.", icon: Gauge, admin: true },
  { href: "/ayarlar/kullanicilar", label: "Kullanıcılar", desc: "Davet, rol, devre dışı bırakma, 2FA sıfırlama.", icon: Users, admin: true },
  { href: "/ayarlar/hesabim", label: "Hesabım", desc: "İki adımlı doğrulama, oturumlar ve görünüm.", icon: UserCog, admin: false },
];

export default async function SettingsPage() {
  const actor = await requireActor();
  const items = ITEMS.filter((i) => !i.admin || actor.role === "ADMIN");
  return (
    <>
      <PageHeader eyebrow="Sistem" title="Ayarlar" description="Bağlantılar, otomasyon, maliyet, kullanıcılar ve güvenlik." />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => {
          const Icon = i.icon;
          return (
            <li key={i.href}>
              <Link href={i.href} className="group flex h-full gap-4 rounded-2xl border border-line bg-surface p-5 shadow-card transition-colors duration-200 hover:border-accent">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold group-hover:text-accent-ink">{i.label}</span>
                  <span className="mt-0.5 block text-[13px] text-muted">{i.desc}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {actor.role !== "ADMIN" ? (
        <p className="mt-6 flex items-center gap-2 text-[13px] text-muted">
          <KeyRound aria-hidden className="size-4" /> Diğer ayarları yalnız yöneticiler görebilir.
        </p>
      ) : null}
    </>
  );
}
