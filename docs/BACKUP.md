# Yedekleme ve geri yükleme — Bifire SEO–GEO Control

> 6 Aralık 2026 · Faz 4 Adım 4. Geri yükleme denemesinin ölçümleri (§5) ayrı Neon dalı hazır olunca eklenecek.

Panelin tek kalıcı verisi Neon PostgreSQL veritabanıdır. Panel dosya saklamaz (PDF'ler dondurulmuş rapor verisinden istenince üretilir), bu yüzden sunucu diskinde yedeklenecek uygulama verisi yoktur. İki katman kullanılır:

| Katman | Neye karşı | Ne kadar geriye | Kim yönetir |
|---|---|---|---|
| **Neon PITR** (zaman noktasına dönüş) | Yanlış silme, hatalı migration, kötü toplu güncelleme | Planın geçmiş saklama süresi kadar (§3) | Neon, otomatik |
| **Günlük `pg_dump`** (sunucuda) | Neon hesabına erişim kaybı, PITR penceresinin dışında kalan hata, başka sağlayıcıya taşınma | 14 gün günlük + 8 hafta haftalık | `deploy/pg-backup.sh` + cron |

## 1. Neyi kaybetmek pahalıdır

- Dondurulmuş haftalık/aylık raporlar (`reports`): yeniden üretilemez, o haftanın verisiyle donmuştur.
- Search Console geçmişi: Google 16 aydan eskisini vermez. Panel biriktirdikçe bu geçmiş yalnız bizde kalır.
- Sıralama ve AI görünürlüğü ölçümleri: her biri DataForSEO/OpenAI'ye para ödenerek alındı ve geçmişe dönük tekrar alınamaz.
- İçerik takvimi, görevler, uyarı ve sorun geçmişi, audit log.

## 2. Anahtarlar yedeğin parçasıdır

- Panele girilen API anahtarları (DataForSEO, OpenAI, Google hizmet hesabı, PSI, site ve CRM sırları) veritabanında `DATA_ENCRYPTION_KEY` ile AES-256-GCM şifreli durur. **Bu anahtar olmadan yedek geri yüklense de anahtarlar çözülemez** ve hepsinin panelden yeniden girilmesi gerekir. `DATA_ENCRYPTION_KEY` ve `SESSION_SECRET` parola yöneticisinde saklanmalı.
- Yedek dosyası kullanıcı e-postalarını, argon2id parola özetlerini ve şifreli anahtarları içerir. Bu yüzden yalnız root okuyabilir (betik `umask 077` ile yazar) ve sunucu dışına çıkarken şifrelenmelidir (§4.3).

## 3. Neon PITR

- Neon her yazmayı geçmiş olarak saklar; seçilen bir zaman noktasından **yeni bir dal** açılır, mevcut veri bozulmaz.
- Pencere plana bağlıdır. 2025 itibarıyla Neon'un yayımladığı sınırlar: Free 6 saat, Launch 7 güne kadar, Scale 30 güne kadar (varsayılan değerler daha kısa olabilir). Geçerli değer Neon konsolunda **proje › Settings › Instant restore / History retention** altında görünür ve oradan ayarlanır; plan değişirse bu satır güncellenmeli.
- Öneri: en az **7 gün**. Haftalık rapor döngüsünde bir hata en geç bir sonraki raporda fark edilir.

**PITR ile geri dönüş:**
1. Neon konsolu › Branches › ana dal › **Restore** (ya da "Create branch from point in time"), saati seçin. Önce yeni dal olarak açıp kontrol etmek daha güvenlidir.
2. Yeni dalın havuzlu adresini `DATABASE_URL`, havuzsuz adresini `DIRECT_URL` olarak sunucudaki `.env`'e yazın.
3. `pm2 restart bifire-seo-geo bifire-seo-geo-worker --update-env`
4. Panelde Ayarlar › Kayıtlar'da son kayıtların beklenen saate kadar geldiğini kontrol edin.

## 4. Günlük `pg_dump` (sunucu)

### 4.1 Kurulum

`pg_dump` sürümü sunucununkinden eski olamaz. Neon şu an PostgreSQL 18 çalıştırıyor, bu yüzden istemci 18 olmalı:

```bash
sudo apt install -y postgresql-common && sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
sudo apt install -y postgresql-client-18
pg_dump --version   # 18.x
```

```bash
cd /var/www/bifire-seo-geo
chmod 700 deploy/pg-backup.sh
sudo ./deploy/pg-backup.sh          # ilk çalıştırma; "tamam: panel-YYYY-MM-DD.dump ..." beklenir
sudo crontab -e
# 30 4 * * * /var/www/bifire-seo-geo/deploy/pg-backup.sh >> /var/log/bifire-seo-geo-backup.log 2>&1
```

04:30 seçildi: varsayılan gece işleri (ör. pazar 03:00 sıralama ölçümü) bitmiş olur. Ayarlar › Zamanlayıcılar'da saatler değiştirilirse bu saat de gözden geçirilmeli.

### 4.2 Betik ne yapar

- Adresi `.env`'deki `DIRECT_URL`'den okur (havuzlu adres `pg_dump` ile uyumsuz olabilir), ekrana ya da loga yazmaz.
- `pg_dump -Fc` (sıkıştırılmış, tablo tablo geri yüklenebilir biçim) ile `/var/backups/bifire-seo-geo/daily/panel-YYYY-MM-DD.dump` yazar.
- Dosyayı `pg_restore --list` ile açıp tablo verisi içerdiğini doğrulamadan "tamam" demez; yarım dosya `.partial` olarak kalır ve silinir.
- Pazar yedeğini `weekly/` klasörüne de kopyalar.
- Saklama: **günlük 14 gün, haftalık 8 hafta**. Değiştirmek için `KEEP_DAILY` / `KEEP_WEEKLY` ortam değişkenleri.
- Ölçülen boyut 6 Aralık 2026'da 1,5 MB, süre 13 sn. Veri büyüdükçe günde birkaç yüz KB artması beklenir; 22 dosya yılda bile birkaç yüz MB'ı geçmez.

### 4.3 Sunucu dışına kopya (önerilir)

Yedek ile veritabanı aynı yerde değil, ama yedek ile uygulama aynı sunucuda. Sunucu kaybına karşı haftalık yedeğin şifreli kopyası başka bir yere gitmeli. Örnek (age ile şifreleyip Cloudflare R2'ye):

```bash
age -r <açık-anahtar> -o panel.dump.age weekly/panel-YYYY-MM-DD.dump
rclone copy panel.dump.age r2:bifire-yedek/seo-geo/
```

Özel anahtar sunucuda durmamalı. Bu adım henüz kurulmadı; sağlayıcı seçimi size kalmış.

### 4.4 İzleme

- `tail /var/log/bifire-seo-geo-backup.log` → her gün bir "tamam" satırı.
- `ls -lh /var/backups/bifire-seo-geo/daily | tail -3` → bugünün dosyası var, boyutu dünküne yakın.

## 5. Geri yükleme

### 5.1 Prosedür (yedekten, yeni bir veritabanına)

Asıl veritabanının üzerine geri yüklenmez. Her zaman yeni, boş bir veritabanı/dal açılır, kontrol edilir, sonra uygulama oraya çevrilir.

1. Neon'da yeni boş bir dal ya da proje açın, havuzsuz adresini alın.
2. `pg_restore --no-owner --no-privileges --exit-on-error -d "<yeni-adres>" panel-YYYY-MM-DD.dump`
3. Kontrol: `select count(*) from _prisma_migrations;` repodaki `prisma/migrations` klasör sayısıyla aynı olmalı; birkaç ana tablonun (`pages`, `keywords`, `reports`) satır sayısı beklenen düzeyde olmalı.
4. Sunucuda `.env` içindeki `DATABASE_URL` / `DIRECT_URL`'i yeni adrese çevirin, `pm2 restart bifire-seo-geo bifire-seo-geo-worker --update-env`.
5. Yedek alındıktan sonra girilen veri kayıptır. Search Console verisi panelin bir sonraki çekiminde yeniden gelir; DataForSEO/AI ölçümleri gelmez.

### 5.2 Deneme sonucu

**Bekliyor.** Yedek alındı (6 Aralık 2026, `pg_dump` 18.4 → Neon 18.7, 69 tablo, 1,5 MB, 13 sn). Geri yükleme ayrı bir Neon dalına yapılıp iki taraf tablo tablo karşılaştırılacak:
- her tabloda satır sayısı ve tüm satırların içerik özeti (md5),
- en büyük üç tablodan örnek kayıtlar,
- migration kaydı sayısı ve sonuncusu.

Sonuç ve süre buraya yazılacak; deneme dalı sonra boşaltılıp Neon'dan silinecek.
