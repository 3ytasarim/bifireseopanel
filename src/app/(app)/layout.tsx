import { Sidebar } from "@/components/shell/sidebar";
import { getCurrentUser } from "@/lib/auth/session";
import { ROLE_LABEL } from "@/lib/auth/permissions";
import { redirect } from "next/navigation";
import { logout } from "../(auth)/actions";

/**
 * Uygulama kabuğu. Oturum burada okunur; sayfalar ayrıca requireActor/requireAdmin ile yetki kontrolü yapar
 * (2FA zorunluluğu sayfa düzeyinde uygulanır ki kurulum ekranı erişilebilir kalsın).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/giris");
  return (
    <div className="min-h-dvh">
      <a href="#icerik" className="sr-only z-[60] rounded-lg bg-surface px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        İçeriğe geç
      </a>
      <Sidebar user={{ name: user.name, roleLabel: ROLE_LABEL[user.role], isAdmin: user.role === "ADMIN" }} logoutAction={logout} />
      <main id="icerik" className="min-w-0 lg:pl-[272px]">
        <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</div>
      </main>
    </div>
  );
}
