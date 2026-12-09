import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import { THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Bifire SEO–GEO Control", template: "%s · Bifire SEO–GEO" },
  description: "Bifire Şömine SEO, GEO ve dijital performans yönetimi",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f1eb" },
    { media: "(prefers-color-scheme: dark)", color: "#15171a" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get(THEME_COOKIE)?.value;
  return (
    <html lang="tr" data-theme={theme === "light" || theme === "dark" ? theme : undefined} className={inter.variable}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
