# BIFIRE SEO–GEO CONTROL

Bifire Şömine (www.bifiresomine.com) için SEO, GEO ve dijital performans yönetim paneli.
Kapsam ve fazlar: `docs/PROJECT_PLAN.md` · Mimari gerekçeler: `docs/TEKNIK_DEGERLENDIRME.md`.

## Yığın
Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind v4 · Prisma 7 + PostgreSQL · ayrı worker süreci.

## Kurulum

```bash
npm install
cp .env.example .env        # DATABASE_URL, DIRECT_URL, APP_URL, SESSION_SECRET, DATA_ENCRYPTION_KEY
npm run db:deploy           # migration'ları uygular (shadow veritabanı KULLANMAZ)
npm run db:seed             # Bifire projesi + entegrasyon satırları + zamanlayıcılar (idempotent)
npm run user:create-admin -- --email ad@alanadi.com --name "Ad Soyad"   # tek kullanımlık şifre belirleme bağlantısı yazdırır
npm run dev                 # http://localhost:3740
npm run worker              # ayrı terminalde: zamanlayıcı + iş kuyruğu
```

> `prisma migrate dev` ve `--shadow-database-url` gerçek bir veritabanına karşı çalıştırılmaz (shadow veritabanını sıfırlar).
> Şema değişikliği: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` ile SQL üretilir, yeni migration klasörüne yazılır, `npm run db:deploy` ile uygulanır.

## Kontroller
`npm run check` → tsc + eslint + vitest.

## Güvenlik notları
- API anahtarları `.env`'de değil, panelde (Ayarlar › Entegrasyonlar) girilir; `secrets` tablosunda AES-256-GCM ile şifreli tutulur. `DATA_ENCRYPTION_KEY` kaybolursa anahtarlar yeniden girilmelidir — yedekleyin.
- Yönetici hesaplarında 2FA production'da zorunludur (`REQUIRE_ADMIN_MFA`).
- Her sayfada nonce'lu CSP (`src/proxy.ts`), `noindex`, güvenlik başlıkları (`next.config.ts`).
- Sistem siteye, CRM'e veya işletme profillerine yazmaz; yalnız okur ve raporlar.

## Faz durumu
- **1a — Temel altyapı:** giriş + 2FA + roller, işlem kaydı, şifreli sır deposu, iş kuyruğu + worker, bakiye/maliyet kaydı, 9 menülü panel, Ayarlar ekranları.
- 1b ve sonrası: `docs/PROJECT_PLAN.md` §11.
