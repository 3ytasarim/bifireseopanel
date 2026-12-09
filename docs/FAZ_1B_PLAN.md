# Faz 1b — Site ve Google · Uygulama Planı

> Sürüm 1.0 · 5 Aralık 2026 · Durum: **onay bekliyor**
> Üst belge: `docs/PROJECT_PLAN.md` §8, §11. Faz 1a tamamlandı (altyapı, Neon DB, tarayıcı QA).

## 1. Hedef

Fazın sonunda panel gerçek veriyle çalışır. Yönetici her pazartesi sabah haftalık raporu e-postayla alır.
Bu fazdaki her veri kaynağı **ücretsizdir**. DataForSEO'ya bu fazda dokunulmaz.

**Kabul ölçütleri (PROJECT_PLAN §11, ölçülebilir hale getirildi):**

| # | Ölçüt | Nasıl doğrulanır |
|---|---|---|
| K1 | Sayfalar ekranında canlı sitedeki ~570 URL türüyle birlikte listelenir | Site haritasındaki URL sayısı ile panel envanteri birebir aynı |
| K2 | Sayfa ve tarih aralığı aynı olduğunda GSC tıklama/gösterim panelle **birebir** tutar | Search Console ekranından 3 sayfa × 7 gün elle karşılaştırılır |
| K3 | Tarama, iç bağlantıları ve teknik sorunları bulur | Bilinen bir bağlantı (ör. rehber → kategori) haritada görünür; elle bozulan bir test URL'si sorun olarak düşer |
| K4 | Kritik uyarı e-postayla ulaşır ve çözülünce "kapandı" e-postası gider | Test modunda sahte bir 404 tetiklenir |
| K5 | İlk haftalık rapor (HTML e-posta + PDF) yöneticiye gider ve panel arşivinde değişmeden durur | Rapor üretildikten sonra veri değişse de arşivdeki rapor aynı kalır |
| K6 | Panel `seo.bifiresomine.com` adresinde HTTPS ile çalışır, worker sürekli açıktır | pm2 durumu + sağlık ucu |

## 2. İş paketleri (3 adım, her adım sonunda gösterim)

### Adım 1 — Site envanteri, tarama, kritik kontroller (≈ 5 iş günü)

**1.1 Bifire sitesine salt okunur dışa aktarım ucu** (Bifire reposunda)
- Uç: `GET /api/v1/seo/export/pages`. İmzası CRM ucuyla aynı (`X-Bifire-Signature`, HMAC-SHA256, ±5 dk).
  Ayrı bir sır kullanır: `SEO_EXPORT_HMAC_SECRET`. Uç varsayılan olarak kapalıdır, kapalıyken 404 döner.
- Site haritası mantığı ortak bir fonksiyona taşınır. Site haritası ile dışa aktarım **aynı listeyi** üretir, iki ayrı liste tutulmaz.
- Döndürdüğü alanlar: URL, tür (ana sayfa / kategori / ürün / model / rehber / il / ilçe / hizmet / etiket / statik), başlık, rehber no, kategori, yayın durumu, yayın ve güncelleme tarihi, canonical, noindex.
- Ek olarak **yayında olmayan rehber taslakları** (rehber no'su olanlar) "yazıldı, yayında değil" olarak döner. Bu, Planlandı → Yazıldı → Yayında zincirinin "Yazıldı" halkasıdır.
- Testler: imza doğrulama, kapalı uç 404, site haritasıyla aynı URL kümesi.
- Canlıya alma sizin onayınızla, sizin deploy'unuzla yapılır. Uç canlıya alınana kadar panel **site haritasından** okur (tür ve rehber no olmadan, rozetle belirtilir).

**1.2 URL envanteri** (panel)
- Yeni tablolar: `Page` (URL, tür, durum, ilk/son görülme) ve günlük `PageSnapshot` (canonical, noindex, başlık, yayın durumu; yalnız değişince yeni satır).
- Günlük 06:00 senkron. Siteden kalkan URL silinmez, "kaldırıldı" olarak işaretlenir.
- **Sayfalar ekranı:**
  - Tür, durum ve rehber no'ya göre filtre, arama, CSV dışa aktarım.
  - **URL detay sayfası:** durum geçmişi, gelen ve giden iç bağlantılar, açık sorunlar, GSC eğrisi (Adım 2).

**1.3 İçerik takvimi (132–167)**
- `ContentPlanItem`: no, başlık, hedef kelime, hedef URL, planlanan tarih, planlanan iç bağlantılar.
- Panelden CSV/Excel içe aktarım yapılır. Elle düzenleme de mümkündür.
- Durum zinciri otomatik ilerler, elle işaretlenmez:
  - **Planlandı:** takvimde var.
  - **Yazıldı:** sitede taslak var.
  - **Yayında:** siteden yayında bilgisi geldi.
  - **İndekslendi:** URL Inspection sonucu (Adım 2).
  - **Trafik alıyor:** GSC'de gösterimi var (Adım 2).
- Gecikenler (plan tarihi geçmiş, yayında değil) ayrıca listelenir.

**1.4 Kendi tarayıcımız** (haftalık pazar 02:00 + "şimdi tara")
- Kibar tarama ayarları:
  - Saniyede 1 istek.
  - Kimliği açık User-Agent: `BifireSEOGEO/1.0`.
  - robots.txt kurallarına uyar.
  - Yalnız bifiresomine.com taranır.
  - ~570 sayfa ≈ 10–12 dk sürer.
- Her sayfadan toplananlar:
  - HTTP durumu, yönlendirme zinciri, yanıt süresi.
  - title, meta description, canonical, meta robots, H1 sayısı.
  - Kelime sayısı, alt metni eksik görseller.
  - Sayfa içi iç bağlantılar (hedef + bağlantı metni).
- `CrawlRun`, `InternalLink` (ilk/son görülme), `CrawlIssue` (tür, önem, ilk görülme, çözülme).
- Sorun kuralları (ilk set):
  - 4xx/5xx
  - Yönlendirme zinciri
  - Canonical başka sayfayı gösteriyor
  - Sitemap'te olup noindex olan sayfa
  - Title eksik, çok uzun veya kopya
  - Meta description eksik veya kopya
  - H1 yok veya birden fazla
  - Hiç iç bağlantı almayan sayfa (yetim sayfa)
  - Kırık iç bağlantı
  - Alt metni eksik görsel
  - Yavaş yanıt (> 2 sn)
- **Planlanan iç bağlantı kontrolü:** takvimdeki her bağlantı ancak taramada canlı sayfada görülünce "uygulandı" olur.
- **Teknik SEO ekranı:** sorun listesi (önem, ilk görülme, etkilenen URL'ler). Sorun düzelince bir sonraki taramada kendiliğinden "çözüldü" olur.

**1.5 Günlük kritik kontroller** (06:15)
- Kontrol edilenler:
  - Önemli URL listesi: ana sayfa, kategoriler, iletişim, teklif. Liste panelden düzenlenir.
  - Her önemli URL için: HTTP durumu, beklenmeyen noindex, canonical değişimi.
  - robots.txt erişimi ve `Disallow: /` engeli.
  - Sitemap erişimi ve URL sayısında %10'dan büyük düşüş.
  - SSL sertifikasının bitişine kalan gün (≤ 14 gün uyarı).
- `Alert` tablosu: aynı sorun için tek açık kayıt tutulur. Sorun açılınca bir e-posta, kapanınca bir e-posta gider. Her gün tekrar e-posta gitmez.
- SMTP: CRM'deki Bifire e-posta hesabı kullanılabilir.
- Ayarlar > Bildirimler: rapor ve uyarı alıcıları ile **"test e-postası gönder"** düğmesi.

### Adım 2 — Google verileri (≈ 4 iş günü)

**2.1 Bağlantı yöntemi — öneri: Google hizmet hesabı (service account)**
- Google Cloud'da bir hizmet hesabı açılır. Bu hesabın e-postası Search Console'a **tam kullanıcı**, GA4'e **görüntüleyici** olarak eklenir.
- JSON anahtar panelden yüklenir ve şifreli saklanır.
- Neden OAuth değil:
  - Test modundaki OAuth uygulamalarında yenileme belirteci 7 günde düşer. Yayınlamak için de Google doğrulaması gerekebilir.
  - Hizmet hesabının süresi dolmaz ve kişisel Google hesabına bağlı değildir.
- Ek kütüphane yok. Google imzası (RS256 JWT) Node'un kendi kripto modülüyle atılır.
- Kurulum adımlarını ekran ekran `docs/KURULUM_GOOGLE.md` dosyasına yazacağım.

**2.2 Search Console** (günlük 07:00)
- Search Analytics verisi:
  - Sayfa × gün.
  - Sorgu × sayfa (haftalık toplam).
  - Cihaz kırılımı.
- 25.000 satırlık sayfalama, `dataState=final`. Veri 2–3 gün gecikmeli gelir ve ekranda böyle belirtilir.
- İlk bağlantıda geriye dönük **16 ay** çekilir.
- **URL Inspection:**
  - Her gün dönüşümlü bir parti çalışır (günlük kota ≤ 2.000; ~570 URL haftada en az bir kez).
  - Önce yeni ve yayına yeni giren sayfalar.
  - Sonuç İndekslendi halkasını besler.
- Genel Bakış'taki "Organik tıklama (7 gün)" kartı gerçek veriyle dolar.

**2.3 GA4** (günlük 07:00)
- Organik kanaldan gelen oturum, etkileşimli oturum ve dönüşüm olayları, açılış sayfasına göre (Data API `runReport`).
- **Not:** Site kodunda WhatsApp, telefon ve form için özel bir dataLayer olayı yok. Bu olaylar GTM tıklama tetikleyicileriyle tanımlanmış olabilir.
  - Bağlandığımızda GA4'teki "temel etkinlikler" listesini okuyacağım.
  - Eksikse dışa aktarım ucuyla aynı site değişikliğine `whatsapp_tikla`, `telefon_tikla`, `form_gonderildi` olaylarını eklemeyi öneririm (onayınızla).
- Çerez onayı (Consent Mode) nedeniyle GA4 eksik sayar. Raporda bu açıkça yazılır; trafik için ana kaynak GSC'dir.

**2.4 PageSpeed Insights** (haftalık pazar 05:00)
- Önemli URL listesi × mobil/masaüstü.
- Lighthouse skorları + CrUX saha verisi (varsa LCP/INP/CLS).
- Ücretsiz API anahtarı gerekir (aynı Google Cloud projesinden).

### Adım 3 — Haftalık rapor v1 ve canlıya kurulum (≈ 4 iş günü)

**3.1 Haftalık rapor** (pazartesi 08:00, önceki tamamlanmış pazartesi–pazar)
- İçerik:
  - GSC tıklama, gösterim, CTR ve ortalama konumdaki değişim (önceki hafta ve 4 haftalık ortalamaya göre).
  - En çok kazanan ve kaybeden 5 sayfa ve sorgu.
  - Sayfa türü katkısı: rehber, kategori, ürün, bölge.
  - Bu hafta yayına girenler ve takvimde gecikenler.
  - Yeni ve kapanan teknik sorunlar.
  - Açık kritik uyarılar.
  - GA4 organik dönüşümler.
  - PSI özeti.
  - **Önerilen 3 iş:** kurallardan türetilir, yapay zekâ yazmaz. Örnek: "gösterimi yüksek, CTR'si düşük 3 sayfanın başlığını gözden geçirin".
- Fazında henüz bağlanmamış kaynakların bölümleri (sıralama, backlink, AI) raporda "Faz 2/3'te eklenecek" diye görünür. Uydurma rakam konmaz.
- Rapor üretildiği anda **dondurulur**: anlık görüntü JSON olarak saklanır ve arşivdeki rapor sonradan değişmez.
- Çıktılar:
  - Mobilde okunur HTML e-posta.
  - **PDF eki** (Türkçe font gömülü, `@react-pdf/renderer`).
  - Panelde Raporlar arşivi, "önizle" ve "şimdi üret ve bana gönder" düğmeleri.

**3.2 Canlıya kurulum** (sizin sunucunuzda, Bifire ile aynı Hetzner makinesi önerilir)
- Teslim edilecek kurulum kiti:
  - `ecosystem.config.cjs` (pm2: web + worker)
  - nginx sunucu bloğu
  - certbot komutu
  - `docs/DEPLOY.md`
  - Yedekleme notu (Neon zaman noktası geri yükleme)
- Gereken DNS kaydı: `seo.bifiresomine.com` → sunucu IP (A kaydı).
- Canlıda yönetici 2FA'sı zorunludur. Panel `noindex` olarak çalışır ve dışarıya kapalıdır.

## 3. Veri modeli eklemeleri (tek migration, Adım 1 başında)

`Page`, `PageSnapshot`, `ContentPlanItem`, `PlannedLink`, `CrawlRun`, `CrawlPage`, `InternalLink`, `CrawlIssue`, `Alert`, `GscPageDaily`, `GscQueryPageWeekly`, `UrlInspection`, `Ga4LandingDaily`, `PsiRun`, `Report`.
Migration Faz 1a'daki gibi çevrimdışı üretilir, önce incelenir, sonra doğrudan bağlantıyla uygulanır. Hiçbir tablo silinmez.

## 4. Kalite ve güvenlik

- Dış servis yanıtlarının her biri Zod ile doğrulanır. Google ve site ucu için sahte sunucuyla testler yazılır.
- Tarayıcı yalnız kendi alan adında çalışır. Dış bağlantılara yalnız HEAD isteği atılır, onlar da sınırlıdır.
- Sırlar şifreli saklanır, loglara ve işlem kayıtlarına düşmez: hizmet hesabı anahtarı, PSI anahtarı, site HMAC sırrı.
- Her adım sonunda tsc, lint, test ve build temiz olur; tarayıcıda uçtan uca QA yapılır.

## 5. Sizden gerekenler (sırası geldiğinde)

| Ne | Ne zaman | Not |
|---|---|---|
| Asıl yönetici e-postası ve adı | Hemen | İlk yönetici hesabı için |
| Rapor ve uyarı alıcı(lar)ı | Adım 1 | Bifire yöneticisi + siz |
| SMTP (CRM'deki hesap kullanılabilir) | Adım 1 | Sunucuda ortam değişkeni |
| İçerik takvimi dosyası (132–167) | Adım 1 | Excel/CSV; elinizdeki takvim |
| Bifire site değişikliğinin canlıya alınması | Adım 1 sonu | Sizin deploy'unuz |
| Google Cloud: hizmet hesabı + PSI anahtarı | Adım 2 başı | Rehberi ben yazacağım, 10–15 dk |
| GSC'ye tam kullanıcı, GA4'e görüntüleyici ekleme | Adım 2 başı | Hizmet hesabının e-postası |
| DNS A kaydı + sunucuda kurulum | Adım 3 | Komutlar kitte hazır olacak |

## 6. Bu fazda olmayanlar

Sıralama takibi, rakipler ve kelime yönetimi (Faz 2), aylık rapor (Faz 2), AI görünürlüğü, backlink ve genel analiz (Faz 3), işletme profili (Faz 4).

## 7. Riskler

| Risk | Önlem |
|---|---|
| Site ucu canlıya geç alınır | Panel site haritasından çalışır; tür ve rehber no sonradan dolar |
| GSC verisi 2–3 gün gecikmeli | Rapor dönemi "veri olgunlaştı" kuralıyla kesilir, raporda belirtilir |
| GA4'te dönüşüm olayları tanımsız | Olay listesi okunur; eksikse site olayları önerilir (onayla) |
| Tarama siteyi yorar | Saniyede 1 istek, gece saatleri; sitenin rate limit'i tetiklenmez |
| Tek sunucuda Bifire + panel | Panel hafif (worker ~100 MB); `next build` sunucuda kaynak sınırına takılırsa yerelde derleme seçeneği kitte olacak |
