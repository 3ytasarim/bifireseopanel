# Canlıya kurulum — Bifire SEO–GEO Control

> Hedef: `https://seo.bifiresomine.com`. Sunucuda `/var/www/bifire-seo-geo`, PM2 ile iki süreç: `bifire-seo-geo` (web, 127.0.0.1:3740) ve `bifire-seo-geo-worker`.
> Bifire sitesiyle ve CRM'le aynı makinede çalışabilir; ayrı dizin, ayrı süreç adı, ayrı port. Sitenin kodu ve veritabanı etkilenmez.
> Bu belgedeki adımlar **sizin onayınızla ve sizin sunucunuzda** uygulanır.

## 0. Ön koşullar

| Ne | Not |
|---|---|
| DNS | `seo.bifiresomine.com` için **A kaydı** → sunucunun IP'si (IPv6 varsa AAAA). Yayılması 5 dk – birkaç saat. |
| Node.js | Sitenin kullandığı sürüm yeterli (≥ 20; yerelde 24 ile test edildi). |
| Port 3740 | Sunucuda boş olmalı: `ss -ltnp \| grep 3740` boş dönmeli. Doluysa `deploy/ecosystem.config.cjs` ve nginx dosyasında birlikte değiştirin. |
| Veritabanı | Neon projesi (yerelde kullanılan `.env` ile aynı). Bütün migration'lar uygulanmış durumda. |
| SMTP | Rapor ve uyarı e-postaları için. CRM'deki Bifire hesabı kullanılabilir (bkz. §4). |
| Kod | Panel henüz bir git deposunda değil. Önerilen: **özel** GitHub deposu (sizin onayınızla açılır). Alternatif: yerelde paketleyip `scp` (§2b). |

## 1. Sunucuda `.env`

`/var/www/bifire-seo-geo/.env` elle oluşturulur, `chmod 600`. Git'e ve sohbete girmez.

```bash
DATABASE_URL=...          # Neon pooler adresi
DIRECT_URL=...            # Neon doğrudan adres (migration için; pooler'sız)
APP_URL=https://seo.bifiresomine.com
APP_ENV=production        # yönetici 2FA'sı zorunlu olur, APP_URL https olmalı
SESSION_SECRET=...        # yeni üretin (aşağıdaki komut)
DATA_ENCRYPTION_KEY=...   # YEREL .env'DEKİYLE AYNI (bkz. not)
SMTP_URL=...
SMTP_FROM=Bifire SEO <destek@bifiresomine.com>
# SMTP_TLS_INSECURE=true  # yalnız §4'teki sertifika sorunu sürüyorsa
```

- `SESSION_SECRET` üretmek: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`
- **`DATA_ENCRYPTION_KEY` yereldekiyle aynı olmalı.** Panelden girilen anahtarlar (Google hizmet hesabı, PSI, site sırrı) veritabanında bu anahtarla şifreli. Farklı anahtar verilirse panel bunları çözemez ve hepsinin yeniden girilmesi gerekir. Bu değeri parola yöneticisinde yedekleyin; kaybedilirse kurtarılamaz.

## 2a. İlk kurulum (git ile)

```bash
git clone <özel-depo> /var/www/bifire-seo-geo && cd /var/www/bifire-seo-geo
# .env'i oluşturun (§1), sonra:
npm ci                    # --omit=dev KULLANMAYIN: derleme ve migration geliştirme paketlerine ihtiyaç duyar
npx prisma migrate deploy # DIRECT_URL ile; "No pending migrations" beklenir
npm run db:seed           # tekrar çalıştırılabilir: proje, 8 entegrasyon, 19 zamanlayıcı; kapsamdan çıkan kayıtları (CRM) temizler
npm run build
pm2 start deploy/ecosystem.config.cjs && pm2 save
```

## 2b. İlk kurulum (git olmadan)

Yerelde (Windows, proje klasöründe) — `node_modules`, `.next` ve `.env` hariç paketleyin:

```bash
tar --exclude=node_modules --exclude=.next --exclude='.env*' --exclude=tsconfig.tsbuildinfo -czf bifire-seo-geo.tgz .
scp bifire-seo-geo.tgz <kullanıcı>@<sunucu>:/tmp/
```

Sunucuda: `mkdir -p /var/www/bifire-seo-geo && tar -xzf /tmp/bifire-seo-geo.tgz -C /var/www/bifire-seo-geo`, sonra §1 ve §2a'daki `npm ci` adımından devam.

### `npm run build` sunucuda kaynak yetmezliğinden düşerse

Aynı makinede site ve CRM de çalıştığı için derleme bellek sınırına takılabilir.
1. Önce sınırlı paralellikle deneyin: `UV_THREADPOOL_SIZE=2 NODE_OPTIONS=--max-old-space-size=1536 npm run build`
2. Yine düşerse yerelde derleyin (`npm run build`), oluşan `.next` klasörünü sunucuya kopyalayın (`.next/cache` hariç). Sunucuda `npm ci` yine çalıştırılır (yerel modüller — `@node-rs/argon2` — sunucu için kurulmalı).

## 3. nginx + HTTPS

```bash
sudo cp deploy/nginx.seo.conf.example /etc/nginx/sites-available/seo.bifiresomine.com
# Sertifika henüz yoksa önce yalnız 80 portlu bloğu etkinleştirip certbot'u çalıştırın:
sudo certbot --nginx -d seo.bifiresomine.com
sudo ln -s /etc/nginx/sites-available/seo.bifiresomine.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Sertifika certbot tarafından otomatik yenilenir (`systemctl list-timers | grep certbot`).

## 4. E-posta (SMTP)

Rapor, uyarı, davet ve şifre sıfırlama e-postaları buradan gider. SMTP yoksa panel çalışır, raporlar üretilip arşive girer; e-posta gönderilmediği panelde açıkça yazar.

CRM'deki hesapla aynı ayar kullanılabilir:
- `SMTP_URL=smtp://destek%40bifiresomine.com:<şifre>@mail.kurumsaleposta.com:587` (kullanıcı adındaki `@` → `%40`, şifredeki özel karakterler URL-kodlu)
- `SMTP_TLS_INSECURE=true` — 587 portunun sertifikası süresi dolmuş ve ad uyuşmuyor (CRM kurulumunda tespit edildi). Bu ayar sertifika doğrulamasını kapatır ama şifreli bağlantıyı (STARTTLS) zorunlu tutar. Sağlayıcı sertifikayı yenileyince satırı silin ya da `smtps://…:465`'e geçin.
- Değişiklikten sonra: `pm2 restart bifire-seo-geo bifire-seo-geo-worker --update-env`

## 5. İlk yönetici ve panel ayarları

```bash
npm run user:create-admin -- --email <yönetici e-postası> --name "<Ad Soyad>"
```

Komut tek kullanımlık bir şifre belirleme bağlantısı yazdırır (7 gün geçerli). Bağlantıyı açın, şifre belirleyin, girişte iki adımlı doğrulamayı kurun (canlıda zorunlu).

Panelde sırayla:
1. **Ayarlar › Entegrasyonlar › Bifire web sitesi:** "Yeni sır üret" → değeri sitenin `.env`'ine `SEO_EXPORT_HMAC_SECRET` olarak yazın, `SEO_EXPORT_ENABLED=true`, siteyi yeniden başlatın → "Bağlantıyı test et". (Site tarafındaki uç `feature/seo-export` dalında; canlıya alınana kadar panel site haritasından okur.)
2. **Google:** `docs/KURULUM_GOOGLE.md`.
3. **Ayarlar › Kritik kontroller ve uyarılar:** rapor ve uyarı alıcıları → "Deneme e-postası gönder".
4. **Raporlar:** "Önizle", sonra "Şimdi üret ve bana gönder" → e-posta ve PDF eki gelmeli.
5. **Sayfalar › İçerik takvimi:** takvim CSV'si (132–167).

## 6. Kontrol listesi (canlı sonrası)

- [ ] `curl -fsS https://seo.bifiresomine.com/api/health` → `{"ok":true}`
- [ ] `curl -sI https://seo.bifiresomine.com/giris` → `X-Robots-Tag: noindex, nofollow`, `Strict-Transport-Security`
- [ ] `https://seo.bifiresomine.com/robots.txt` → `Disallow: /`
- [ ] `pm2 status` → iki süreç `online`; `pm2 logs bifire-seo-geo-worker --lines 50` → "[worker] başladı", 30 sn'de bir zamanlayıcı taraması, hata yok
- [ ] Davet → şifre → giriş → 2FA
- [ ] Ayarlar › Zamanlayıcılar: 10 iş, "sonraki çalışma" saatleri İstanbul saatiyle doğru
- [ ] Ertesi sabah: envanter (06:00), kontroller (06:15), Google (07:00–07:30) işleri `SUCCESS` (bağlanmamış kaynaklar `SKIPPED`)
- [ ] İlk pazartesi 08:00: haftalık rapor arşivde ve e-postada

## 7. Güncelleme

```bash
cd /var/www/bifire-seo-geo && git pull            # ya da §2b ile yeni paket
npm ci && npx prisma migrate deploy && npm run db:seed && npm run build
pm2 reload bifire-seo-geo && pm2 restart bifire-seo-geo-worker
curl -fsS https://seo.bifiresomine.com/api/health
```

Migration'lar yalnız **ekleyicidir** (tablo/kolon ekleme). Silme veya yeniden adlandırma gerekirse iki sürüme bölünür: önce kod uyumu, sonra temizlik.

## 8. Geri dönüş

1. Önceki sürümün koduna dönün (`git checkout <önceki etiket>` ya da önceki paket), `npm ci && npm run build && pm2 reload bifire-seo-geo && pm2 restart bifire-seo-geo-worker`.
2. Migration'lar ekleyici olduğundan eski kod yeni şemayla çalışır; veritabanı geri alınmaz.
3. Paneli tamamen kapatmak: `pm2 stop bifire-seo-geo bifire-seo-geo-worker`. Site ve CRM etkilenmez.

## 9. Yedekleme

Ayrıntı, günlük `pg_dump` kurulumu (`deploy/pg-backup.sh` + cron) ve geri yükleme prosedürü: [`docs/BACKUP.md`](BACKUP.md).

- **Veritabanı:** Neon, belirli bir ana geri dönüşü (point-in-time restore) destekler. Geri dönüş penceresi Neon planınıza bağlıdır; Neon konsolunda **Settings › History retention** altında görünür. Geri yükleme yeni bir dal (branch) olarak yapılır; `DATABASE_URL`/`DIRECT_URL` o dala çevrilip süreçler yeniden başlatılır.
- **Neyi kaybetmek pahalıdır:** dondurulmuş haftalık raporlar (`reports`), Search Console geçmişi (Google 16 aydan eskisini vermez; panel ilk bağlantıda 16 ay çeker ve sonra biriktirir), içerik takvimi, uyarı/sorun geçmişi.
- **`DATA_ENCRYPTION_KEY` ve `SESSION_SECRET`:** parola yöneticisinde saklayın. `.env` sunucu yedeğine dahil edilecekse yedeğin kendisi şifreli olmalı.
- Panel dosya saklamaz (PDF'ler istenince dondurulmuş veriden üretilir); sunucu diskinde yedeklenecek veri yok.
