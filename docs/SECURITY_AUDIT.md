# Güvenlik denetimi — Bifire SEO–GEO Control

> 6 Aralık 2026 · Faz 4 Adım 4 · Kapsam: panel (Next 16 + Prisma 7 + Neon), worker, panelin konuştuğu iki HMAC ucu (Bifire sitesi `/api/v1/seo/export/pages`, Bifire CRM `/api/v1/seo/summary`).
> Yöntem: kod incelemesi + üretim derlemesi (`next build` → `next start`, :3740) üzerinde çalışma anı testleri. Canlı site ve CRM'e dokunulmadı; onlar yalnız okundu.

## Özet

| Alan | Sonuç | Not |
|---|---|---|
| Bağımlılıklar (`npm audit`) | **Kabul edilen risk** | Üretimde 3 yüksek (Prisma CLI → `effect`), geliştirmede 2 kritik + 1 orta (vitest). Çalışma anı istek yolunda değil. Aşağıda. |
| Güvenlik başlıkları + CSP | **Geçti** | Her sayfada nonce'lu CSP, `strict-dynamic`, `frame-ancestors 'none'`, HSTS, nosniff, `X-Robots-Tag: noindex`. |
| Rol testi | **Geçti — 76/76** | Salt okur kullanıcı, arayüzü atlayıp her yönetici eylemini doğrudan çağırdı; hepsi reddedildi, veritabanında yalnız giriş kaydı oluştu. |
| Oran sınırları | **Geçti** | Giriş, 2FA, şifre sıfırlama, tüm yönetici eylemleri ve CRM özeti ucunda DB tabanlı sınır. |
| Sır taraması | **Geçti** | Repo ve geliştirme logunda sır yok; sırlar DB'de AES-256-GCM ile şifreli. |
| HMAC uçları | **Geçti / 1 düşük bulgu** | CRM ucu: süre + nonce tekrarı + hata sınırı. Site ucu: süre + imza, nonce saklamıyor (bilinçli; salt okuma). |

Açık yüksek ya da orta bulgu yok. Düşük bulgular ve öneriler en altta.

## 1. Bağımlılıklar

`npm audit --omit=dev` (yalnız üretim):

| Paket | Önem | Yol | Değerlendirme |
|---|---|---|---|
| `effect` ≤ 3.22 | Yüksek (ReDoS, `Schema.TemplateLiteral`) | `prisma` → `@prisma/config` → `effect` | Yalnız Prisma CLI'nin yapılandırma okumasında kullanılır (`prisma migrate`, `prisma generate`). Panelin çalışma anı istemcisi (`@prisma/client` + `@prisma/adapter-pg`) bu kodu yüklemez; kullanıcı girdisi buraya ulaşmaz. npm'in önerdiği "düzeltme" `prisma@6.12.0`'a **geri inmektir** — Prisma 7'den vazgeçmek demek, yapılmadı. Prisma 7 yaması çıkınca güncellenecek. |

Tam `npm audit` (geliştirme dahil) ayrıca:

| Paket | Önem | Değerlendirme |
|---|---|---|
| `vitest` / `tinypool` / `@vitest/mocker` | Kritik + orta | Yalnız test çalıştırırken. Sunucuya `npm ci --omit=dev` ile kurulduğunda yüklenmez. Öneri: ayrı bir iş olarak vitest 5'e geçiş (ana sürüm; test yapılandırması gözden geçirilmeli). |

## 2. Güvenlik başlıkları ve CSP

Üretim sunucusundan (`curl -I /giris`) ölçülen başlıklar:

- `Content-Security-Policy` (her istekte yeni nonce, `src/proxy.ts`):
  `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'`
  - `unsafe-eval` yalnız geliştirme modunda eklenir.
  - `style-src 'unsafe-inline'` kabul edilmiştir (React `style` öznitelikleri; betik çalıştıramaz).
- `Strict-Transport-Security: max-age=63072000; includeSubDomains`
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
- `X-Robots-Tag: noindex, nofollow` (panel arama motorlarında görünmez)
- `X-Powered-By` gönderilmez; `next/image` optimizasyon ucu kapalı.
- `Cache-Control: private, no-store` (oturumlu sayfalar önbelleğe alınmaz).

Oturum çerezi `sgeo_session`: `HttpOnly`, `SameSite=Lax`, `APP_URL` https ise `Secure`. Sunucu eylemleri Next'in Origin denetiminden geçer (CSRF).

## 3. Rol testi (salt okur kullanıcı hiçbir eylemi çalıştıramaz)

Yöntem: geçici `VIEWER` kullanıcısı (QA, testten sonra silindi) gerçek giriş eylemiyle oturum açtı. Ardından derlemenin `server-reference-manifest.json` dosyasındaki **tüm** `(app)` sunucu eylemleri, arayüz hiç kullanılmadan doğrudan HTTP ile (`Next-Action` başlığı) çağrıldı. Kimlik bağlamalı eylemler (`updatePrompt`, `updateKeyword`, `updateCompetitor`, `updateTask`) doğru imzayla yeniden denendi.

- Kişisel eylemler kapsam dışıdır, çünkü her kullanıcı kendisi için çalıştırabilmelidir: 2FA kur/onayla/kapat/anahtarı yenile, diğer oturumları kapat, tema.
- **Sonuç: 76 eylemin 76'sı reddedildi** ("Bu işlem için yetkiniz yok.").
- Salt okur kullanıcının veritabanındaki tek izi iki `login` denetim kaydı oldu; hiçbir veri değişmedi.
- Kod düzeyinde: her proje eylemi önce `assertAdmin()` çağırır (doğrudan ya da dosyadaki `guard()` yardımcısıyla). `assertAdmin` üretimde yöneticiden 2FA da ister.
- Salt okur kullanıcının açabildiği GET uçları (CSV dışa aktarma, rapor PDF'i, takvim şablonu) yalnız okuma yapar ve oturum ister.

## 4. Oran sınırları

DB tabanlı sabit pencere (`rate_limit_buckets`, tek atomik UPSERT; birden çok process'te tutarlı).

| Ne | Sınır |
|---|---|
| Giriş | IP başına 20 / 15 dk + e-posta başına 10 / 15 dk |
| 2FA doğrulama | Oturum başına 6 / 15 dk; 2FA kurulumu 10 / 15 dk; anahtar yenileme başlatma 6 / 15 dk. Kod tek kullanımlık: son kabul edilen adım `users.mfaLastStep`'te, koşullu güncellemeyle (11 Aralık, Faz 5 Adım 7) |
| Şifre sıfırlama isteği | IP başına 5 / saat |
| Yönetici eylemleri | Kullanıcı başına 20–120 / saat (eylem grubuna göre); rapor üret 6, genel değerlendirme 4, tarama 6, test e-postası 5 / saat |
| Zamanlanmış işi elle çalıştır | İş başına 1 / 5 dk |
| CRM özeti ucu (CRM tarafı) | Başarısız imza: IP başına 30 / 10 dk |

Ücretli sağlayıcı çağrıları ayrıca bakiye eşiği ve tek çalıştırma üst sınırıyla korunur (Ayarlar › Bakiye).

## 5. Sır taraması

- **Repo:** API anahtarı, Google anahtarı, parola içeren bağlantı dizesi, özel anahtar ve token desenleriyle tarandı (node_modules, .next ve .env hariç). Tek eşleşme `tests/google.test.ts` içindeki sahte, bozuk anahtar örneği.
- `.env` ve `.env.*` `.gitignore`'da (`.env.example` hariç, o dosyada değer yok).
- **Loglar:** `.next/dev/logs/next-development.log` aynı desenlerle tarandı: 0 eşleşme. Kodda `console` çağrıları yalnız hata mesajını yazar; istek gövdesi, başlık ya da sır yazmaz.
- **Veritabanı:** entegrasyon sırları (`DataForSEO`, `OpenAI`, `Bing`, `Google hizmet hesabı`, site ve CRM HMAC sırları) `AES-256-GCM` ile şifreli saklanır. Ekranda yalnız son 4 karakterlik ipucu gösterilir. Denetim kaydına yalnız alan adı yazılır, değer yazılmaz.
- Parolalar argon2id ile özetlenir.

## 6. HMAC uçları (süre ve tekrar koruması)

İmza: `v1=` + hex(HMAC-SHA256(sır, `zaman.nonce.GET yol+sorgu`)); karşılaştırma `timingSafeEqual`.

| Uç | Süre penceresi | Tekrar (nonce) | Hata sınırı | Kapalıyken |
|---|---|---|---|---|
| CRM `/api/v1/seo/summary` | ±300 sn | **Var:** nonce saklanır, tekrar 409 | IP başına 30 / 10 dk | 404 (`SEO_SUMMARY_ENABLED=false` varsayılan); sır < 32 karakterse 503 |
| Site `/api/v1/seo/export/pages` | ±300 sn | Yok (bilinçli: salt okuma, TLS) | Yok | 404 (`SEO_EXPORT_ENABLED` varsayılan kapalı); sır < 32 karakterse 404 |

CRM ucu Adım 2'de iki taraflı test edildi (23/23): eski zaman, yanlış imza, tekrar ve aralık dışı istekler reddedildi.

## 7. Bulgular ve öneriler

| # | Önem | Bulgu | Öneri |
|---|---|---|---|
| D1 | Düşük | Site dışa aktarma ucu 5 dk içinde aynı imzalı isteğin tekrarını kabul eder ve oran sınırı yoktur. Uç yalnız yayınlanmış sayfa envanterini döndürür (zaten herkese açık içerik); sır olmadan istek üretilemez. | Site reposunda, CRM ucundaki gibi nonce saklama + başarısız imza sınırı eklenebilir. Canlı siteye dokunulmadı; site ekibinin kararıdır. |
| D2 | Düşük | `src/lib/action.ts` beklenmeyen eylem hatasında hata nesnesinin tamamını loglar (Prisma hatasında sorgu ayrıntısı olabilir; sır olmaz). | İstenirse yalnız `name` + `message` loglanır. |
| D3 | Bilgi | Prisma CLI → `effect` ReDoS (yukarıda). | Prisma 7 yaması çıkınca `npm update prisma`. |
| D4 | Bilgi | vitest kritik açıkları yalnız geliştirme ortamında. | vitest 5'e geçiş ayrı iş. |
| D5 | Bilgi | Yerelde `APP_ENV=development` olduğu için yönetici 2FA'sı zorunlu değil. | Sunucu `.env`'inde `APP_ENV=production` olmalı (DEPLOY.md'de var); canlıya geçişte kontrol edilecek. |
| D6 | Orta · **giderildi 11 Aralık** | API Control Center'ın 4 sayfası yönetici kontrolünü yalnız düzende (layout) yapıyordu. Next düzeni ve sayfayı paralel çizdiği için salt okur kullanıcı `/yetkisiz`'e yönlenirken yanıt gövdesinde sayfa içeriği de geliyordu (bağlantı tablosu, bütçe formu ve değerleri; anahtar yok). Panel canlıda olmadığından dışarı sızıntı yok. Faz 5 Adım 8 kabul testlerinde bulundu. | Her sayfa kendi `requireAdmin()`'ini çağırıyor; `tests/acceptance.test.ts` yönetici düzeni altındaki her sayfayı denetliyor. Salt okur oturumla yeniden denendi: gövdede yönetici içeriği yok. |

## Yeniden çalıştırma

```bash
npm audit --omit=dev
curl -sI https://seo.bifiresomine.com/giris
```

Rol testi bir defalık QA betiğiyle yapıldı (geçici kullanıcı, testten sonra silindi). Tekrar gerekirse aynı yöntem: salt okur kullanıcıyla giriş, sonra `.next/server/server-reference-manifest.json` içindeki her `(app)` eylemine `Next-Action` başlıklı POST.
