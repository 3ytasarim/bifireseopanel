# Faz 5 — Professional V3: API Control Center, DataForSEO kataloğu, içerik ve rapor genişlemesi · Uygulama Planı

> Sürüm 0.1 · 10 Aralık 2026 · Durum: **taslak, onay bekliyor**. Girdi: `docs/KAPSAM_KARSILAMA.md`.
> İlke: mevcut tasarım dili ve ekranlar korunur; yeni şeyler eklenir, çalışan modüller yeniden yazılmaz. Veritabanında yalnız ekleme (tablo/sütun silinmez).

## 1. Hedef

Müşterinin "kritik" dediği üç konu: (1) DataForSEO 12 aile + endpoint mimarisi, (2) gerçekten yönetilebilen API Control Center, (3) Excel/CSV dışa aktarımlı, eksik bölümleri tamamlanmış haftalık/aylık raporlar. Yanında: CRM'in panelden çıkarılması, içerik yönetiminin Bifire'a özel genişlemesi, çoklu konum ve teknik durum dokümanı.

## 2. Menü (V3 prototipine göre, mevcut tasarımla)

- **Yönetim:** Genel Bakış · Raporlar · Görevler
- **SEO & GEO analizi:** Sayfalar & İndeksleme · Anahtar Kelimeler · Teknik SEO · Rakipler & Backlinkler · AI Görünürlüğü · Yerel SEO & İtibar · **İçerik & Bağlantılar** (yeni)
- **Veri sağlayıcıları:** **DataForSEO · 12 API** (yeni) · Google Search Console · Google Analytics 4 · Bing Webmaster Tools · PageSpeed & CrUX (yeni kaynak sayfaları; veriler zaten var)
- **Sistem:** **API Control Center** (yeni; Entegrasyonlar, Bakiye, Zamanlayıcılar, Kayıtlar buraya toplanır) · Ayarlar (kullanıcılar, hesabım, ölçüm, uyarılar)

## 3. İş paketleri (her adım sonunda gösterim + onay)

### Adım 0 — CRM'i kapsamdan çıkarma (≈ 0,5 gün) · **bitti 10 Aralık 2026**
Entegrasyon kartı, "Talep getiren sayfalar" ekranı, rapor bölümleri, CRM işi ve zamanlayıcısı kaldırılır. `crm_days` tablosu silinmez (veri kaybı yok, kullanılmaz). Eski raporlar kendi dondurulmuş içerikleriyle açılmaya devam eder.

*Yapılan:* CRM istemcisi, servisleri ve iş türü (`crm.summary`) silindi; Genel Bakış kartı, kurulum adımı, Sayfalar'daki "Talep (28 g)" sütunu, sayfa detayındaki talep kartı, Entegrasyonlar'daki CRM kartı ve aylık/genel raporun talep bölümü kaldırıldı. `npm run db:seed` CRM entegrasyon satırını, sırlarını ve zamanlayıcısını siler (sunucuda güncelleme adımında kendiliğinden çalışır). `crm_days` tablosu ve eski raporları çizen `reports/crm-sections.ts` duruyor. CRM tarafındaki `/api/v1/seo/summary` ucu varsayılan kapalı; CRM'in bir sonraki sürümünde silinebilir.

### Adım 1 — DataForSEO kataloğu (≈ 2 gün) · P1 · **bitti 10 Aralık 2026**
- Kodda katalog: 12 aile → endpoint (yol, açıklama, P1/P2/P3, kullanan panel modülü, fiyat kaynağı bağlantısı).
- DB: endpoint başına etkin/pasif, son doğrulama, son kullanım. Pasif endpoint'e iş **sunucu tarafında** kuyruğa girmez. Merchant ve App Data varsayılan pasif.
- Ücretsiz uçlarla doğrulama (`appendix/user_data`, `locations_and_languages`): hesabın erişebildiği aileler işaretlenir.
- Ekran: DataForSEO ana menüsü, 12 aile kartı, aile sayfasında endpoint tablosu (durum, son kullanım, bu ay maliyet).
- Her `ApiUsage` kaydı aile + endpoint'e eşlenir (geçmiş kayıtlar yoldan türetilir).

*Yapılan:*
- Katalog `src/lib/dataforseo/catalog.ts`: 12 aile, 46 uç (12'si panelde kullanılıyor). Yol desenleri `ApiUsage.endpoint` biçiminde; geçmiş kayıtlar yoldan aileye/uca eşlenir.
- Tablo `dfs_endpoint_states` (migration `20261210120000_dfs_endpoint_states`, yalnız ekleme): yalnız varsayılandan farklı kararlar saklanır.
- Kapı: bütün DataForSEO çağrıları `call()` içinden geçer; `dataForSeoClient()` her isteğe `guard` ekler. Ücretli yol yalnız katalogda + panelde kullanılan + ailesi ve kendisi etkin ise gider; aksi halde ağ isteği yapılmadan `EndpointDisabled` (işler "atlandı"). Ücretsiz uçlar (task_get, tasks_ready, konum listeleri, hesap bilgisi) her zaman açık: ödenmiş SERP/yorum sonuçları uç sonradan pasif yapılsa da toplanır. SERP'te organik/harita biri pasifse yalnız o türün görevleri gerekçeyle kapanır.
- Hesap doğrulaması: `appendix/user_data` (ücretsiz) yanıtındaki `rates.limits`, `money.limits`, `price` anahtarları entegrasyon kaydına yazılır; aile kartında "hesapta görüldü". Görülmemesi erişim yok demek değildir (belge biçimi kesin değil).
- Ekranlar: ana menü "DataForSEO · 12 API" (`/dataforseo`), aile sayfası `/dataforseo/[aile]` (uç tablosu, bu ay çağrı/maliyet, son çağrı hatalı rozeti). Etkin/pasif yalnız yönetici; her değişiklik audit log'da (`dataforseo_state_changed`).
- Testler `tests/dataforseo-catalog.test.ts` (8): panelin çağırdığı her ücretli yolun katalogda olduğu, pasif/katalog dışı yolun reddi, ücretsiz yolların geçişi, kapının ağdan önce çalıştığı.
- Sunucuda: `git pull` sonrası güncelleme adımı (`migrate deploy` + `db:seed` + build) yeterli; worker da yeniden başlatılmalı (`pm2 restart bifire-seo-geo-worker`), yoksa eski Prisma istemcisiyle çalışır.
- Açık: SERP maliyet tahmini harita pasifken de harita görevlerini sayıyor (fazla tahmin, güvenli yön); Adım 2'de bütçe rezervasyonuyla düzeltilecek.

### Adım 2 — API Control Center (≈ 4 gün) · P1 · **bitti 10 Aralık 2026**
- **Bağlantılar:** tüm kaynaklar tek tabloda (DataForSEO aileleri + GSC, GA4, Bing, PSI/CrUX, OpenAI): durum (aktif/pasif/hata/yetki sorunu/yapılandırılmadı), son başarılı çekim, son sorgu, sonraki çalışma, dönem kayıt sayısı, erişim kapsamı, ortam (test/gerçek). Satırdan hata geçmişi.
- **Bütçe & maliyet:** aylık genel + aile bazında bütçe, %70/80/90 uyarı (e-posta), aşımda yeni ücretli işi reddetme; günlük/aylık toplam; tahmini · gerçekleşen · bakiye farkıyla mutabakat yan yana.
- **Bütçe rezervasyonu:** ücretli iş kuyruğa girerken tahmini tutar ayrılır, bitince gerçek tutarla kapanır; ayrılmış tutar bütçe kontrolüne dahil.
- **Idempotency:** her ücretli iş için istek parmak izi; aynı parmak izli başarılı sonuç tazelik süresi içindeyse yeniden kullanılır (aile başına süre). Zaman aşımında önce sağlayıcıdan durum sorgulanır; sonuç belirsizse iş "doğrulama bekliyor" olur, kendiliğinden tekrar ödenmez.
- **Görevler:** zamanlayıcılar + iş kuyruğu (bekliyor, çalışıyor, tekrar denenecek, başarılı, başarısız, atlandı), manuel çalıştırma (maliyet onaylı).
- **Hata & denetim:** hata geçmişi + audit log filtreli görünüm.
- Test ortamı: DataForSEO sandbox adresi seçilebilir; sandbox verisi ekran ve raporlarda "test verisi" etiketli, raporlara girmez.

**Yapılan (Adım 2):**
- Veri: `api_reservations` tablosu + `JobStatus.VERIFY_PENDING` (migration `20261210150000_api_reservations`, yalnız ekleme, panel DB'ye uygulandı). Ayar anahtarı `budget` (aylık genel + aile bazında, 0 = sınır yok).
- Bütçe: `lib/budget.ts` (saf karar/eşik/parmak izi) + `services/budget.ts` (rezervasyon, kapanış, eşik uyarıları). SERP, AI, backlink, Labs, Mentions başlatmada ayırır; hacim ve işletme profili eşzamanlı ayırıp kapatır. Uyarılar `budget_threshold` türünde, yalnız en yüksek geçilen eşik açılır; e-posta günlük `dataforseo.balance` işinde.
- Tekrar ödeme: zamanlanmış işte parmak izi + tazelik süresi; ücretli POST yanıtsız kalırsa `DataForSeoError.uncertain` → iş `VERIFY_PENDING`, otomatik tekrar yok.
- SERP tahmini ve planı pasif ucu (ör. harita) artık saymıyor (Adım 1'den açık not kapandı).
- Arayüz: `/api-control-center` (4 sekme, yalnız yönetici, menüde). Eski `/ayarlar/{zamanlayicilar,bakiye,kayitlar}` yönlendirir.
- Doğrulama: tsc + eslint temiz, vitest 21 dosya / 222 test. Gerçek DB'de geçici kayıtla: aile tavanı reddi, ayrılan tutar dahil red, tazelik reddi, eşik uyarısı açılış/kapanış; tarayıcıda 4 sekme + bütçe formu (hata/kayıt) + 375 px taşma yok. QA kayıtları kimlikle silindi.
- Açık: sandbox verisi kayıt düzeyinde işaretlenmiyor (sandbox yalnız ayrı DB ile); live uçlarda sağlayıcıdan otomatik durum sorgusu yok (karar yöneticide). Canlıya alırken worker yeniden başlatılmalı.

### Adım 3 — Veri kaynağı sayfaları + eksik boyutlar (≈ 2 gün) · P1 · **bitti 10 Aralık 2026**
- GSC, GA4, Bing, PageSpeed/CrUX sayfaları (mevcut veriden).
- GSC: sorgu/URL × cihaz ve ülke kırılımı (yeni çekim boyutu).
- GA4: dönüşüm sayılacak olayların seçimi (WhatsApp, telefon, form); raporlarda yalnız seçilenler "doğrulanmış dönüşüm".

**Tasarım (10 Aralık):**
- Yeni ana menü **Veri Kaynakları** (herkes görür): Search Console · Analytics · Bing · PageSpeed sekmeleri, yalnız mevcut/çekilen veriden; kaynak bağlı değilse ne eksik olduğu yazılır.
- GSC: yeni tablo `gsc_segment_weeks` (hafta × sorgu/sayfa × cihaz × ülke). Sorgu×sayfa haftalık çekimiyle aynı haftalar (ilk bağlantıda 16, sonra son 2) için iki ek istek: `[query, device, country]` ve `[page, device, country]`. Mevcut tablolar değişmez.
- GA4: `ga4_event_days`'e `eventCount` sütunu (eklemeli; mevcut `count` = temel etkinlik sayısı kalır). Olay raporu artık bütün organik olayları (eventCount + keyEvents) çeker.
- Ayar `conversions` = seçili olay adları (yönetici, Analytics sekmesinde, son 90 günde görülen olaylardan). Raporlarda: seçim varsa **Doğrulanmış dönüşüm** = seçili olayların organik eventCount toplamı; seçim yoksa eski değer "GA4 temel etkinlik (doğrulanmamış)" etiketiyle. Eski raporlar olduğu gibi açılır.

**Yapılan:**
- Migration `20261210200000_gsc_segments_ga4_event_count` (panel Neon'una uygulandı): `gsc_segment_weeks` + `ga4_event_days.eventCount`.
- `google.gsc` haftalık döngüsü iki ek istekle kırılımı yazar (hafta sil + yaz; aynı anahtar/cihaz/ülke birleştirilir, konum gösterim ağırlıklı). `google.ga4` olay raporu `eventCount` + `keyEvents` çeker.
- Ayar `conversions` (en fazla 20 olay); `services/conversions.ts` (seçili olay toplamı, son 90 günde görülen olaylar); `reports/conversion.ts` tek etiket kuralı: alan yok → "Dönüşüm" (eski rapor), seçim yok → "GA4 temel etkinlik" + "Doğrulanmamış" notu, seçim var → "Doğrulanmış dönüşüm" + sayılan olaylar. Haftalık/aylık rapor (HTML, e-posta, PDF) ve Genel Bakış bu kuralı kullanır.
- `/kaynaklar` (menü: Veri Kaynakları, herkes): Search Console (28 gün özet, cihaz/ülke, sorgu ve sayfa × cihaz + yurt dışı ülkeler, son 4 hafta), Analytics (oturum, dönüşüm göstergesi, olay listesi, açılış sayfaları; yönetici olay seçer + elle ad yazar, audit `settings_updated`), Bing (özet + ilk 10 sorgu/sayfa, ayrıntı mevcut Bing ekranında), PageSpeed/CrUX (sayfa × cihaz son ölçüm, lab + saha, "site geneli" işareti). Bağlı olmayan kaynak ne gerektiğini yazar.
- Testler: `tests/sources.test.ts` (dönüşüm etiketi, ayar sınırı, kırılım birleştirme, ülke adı). vitest 228/228, tsc + eslint temiz. Tarayıcı QA geçici yönetici + işaretli örnek satırlarla (seçim 9+3=12 doğru, 375 px taşma yok); hepsi kimlikle silindi.
- Gerçek GSC/GA4 verisiyle kırılım henüz görülmedi (bağlantı bekliyor).

### Adım 4 — İçerik & Bağlantılar modülü (≈ 3 gün) · P1 · **bitti 10 Aralık 2026**
- Ana menü: rehber arşivi (1–131), takvim (132–167), ürün grupları (sitedeki kategoriden), yerel sayfalar.
- **5 tüketici yaklaşımı** etiketi (içerik + AI soruları; mevcut niyet etiketinin yanına).
- Aşamalara **Güncellendi** ve **Bağlantılar tamam** eklenir.
- **Dış yayınlar:** Blogger, WordPress, Medium, Tumblr, Substack kayıtları (URL, tarih, hedef Bifire URL'leri, anchor). Haftalık kontrol: sayfa açılıyor mu, bağlantı duruyor mu, noindex/nofollow var mı (ücretsiz, kendi tarayıcımızla).
- İçerik güncelleme fırsatları: gösterimi düşen, 11–20 arası sıralanan, eski tarihli rehberler.

**Tasarım (10 Aralık):**
- Yeni ana menü **İçerik & Bağlantılar** (`/icerik`, herkes görür, düzenleme yalnız yönetici). Sekmeler: Rehberler (1–131) · Takvim (132–167) · Ürün grupları · Yerel sayfalar · Dış yayınlar · Fırsatlar. Takvim `/sayfalar/takvim`'den buraya taşınır (eski adres yönlenir; CSV şablonu da).
- **5 tüketici yaklaşımı** (ihtiyaç listesindeki sırayla): Firma ve güvenilirlik · Fiyat ve bütçe · Evime uygunluk · Güvenlik, kullanım ve teknik · Tavsiye ve karşılaştırma. Yeni enum, üç yerde isteğe bağlı alan: `pages.approach` (rehber ve diğer sayfalar), `content_plan_items.approach` (CSV'de `yaklasim` sütunu), `ai_prompts.approach` (mevcut niyet etiketinin yanında). Takvim yazısı yayına girince yaklaşımı boşsa sayfaya geçer. Etiketleme elle: Rehberler sekmesinde toplu, sayfa detayında tek tek, AI sorusunda formda. Otomatik tahmin yok.
- **Durumlar ayrı tutulur:** mevcut zincir (Planlandı → Yazıldı → Yayında → İndekslendi → Trafik alıyor) korunur. Yanına iki ayrı işaret, ikisi de veriden türetilir, elle işaretlenmez:
  - **Güncellendi (tarih):** sitenin bildirdiği güncelleme zamanı hem yayından en az 1 gün sonra hem panelin sayfayı ilk gördüğü andan sonra (ilk envanterdeki toplu güncellemeler sayılmaz).
  - **Bağlantılar tamam:** takvim yazısının planlı iç bağlantılarının hepsi tarayıcıda canlı görüldü (en az bir planlı bağlantı varsa).
- **Ürün grupları:** sitedeki yol ve kategoriden türetilir: Odunlu (yolda/kategoride "odunlu"), Elektrikli (`/elektrikli-somineler`, `/urun/elektrikli-somine`), Diğer (bioethanol, barbekü, bahçe, aksesuar). Grup ve alt kategori başına sayfa sayısı, 28 günlük GSC tıklama/gösterim.
- **Yerel sayfalar:** il, ilçe ve hizmet sayfaları; tür başına toplam, en çok tıklananlar, hiç gösterim almayan sayfa sayısı.
- **Dış yayınlar:** tablolar `external_publications` (platform: Blogger/WordPress/Medium/Tumblr/Substack/Diğer, URL, başlık, yayın tarihi, yaklaşım, not, son kontrol sonucu: HTTP durumu, açılıyor mu, noindex, canonical) + `external_links` (hedef Bifire URL'si, beklenen anchor, eşleşen panel sayfası, durum Kontrol edilmedi/Var/Yok, bulunan anchor, rel: nofollow/ugc/sponsored, ilk/son görülme, kayıp tarihi). Sayfada görülen ama kaydedilmemiş Bifire bağlantıları da "keşfedilen" olarak saklanır.
  - Kontrol: haftalık iş `content.external` (pazartesi 06:30, ücretsiz, yayın başına tek istek, aralarda 2 sn) + yayın satırında "Şimdi kontrol et". Sayfa açılmazsa bağlantılar "Yok" sayılmaz, yayın "Erişilemedi" olur. www/şema farkı ve `utm_*` yok sayılır.
  - Güvenlik: yalnız http(s), yerel/özel IP adreslerine istek yok (DNS çözümü dahil, her yönlendirmede yeniden), 3 MB ve 20 sn sınırı.
  - Uyarı: beklenen bağlantı "Var"dan "Yok"a düşerse `extlink_lost` açılır, yeniden görülünce kapanır (site kontrollerinin mutabakatına girmez).
- **Fırsatlar** (sayfa başına neden etiketiyle, "Görev aç" bağlantısı): gösterimi düşen (son 28 gün önceki 28 güne göre en az %30 düşüş, önceki dönem ≥ 100 gösterim), ilk sayfaya yakın (28 gün GSC ortalama konum 11–20, ≥ 50 gösterim), eski rehber (son güncelleme/yayın 12 aydan eski). GSC bağlı değilse ilk ikisinin neden boş olduğu yazılır.

**Yapılan:**
- Migration `20261210230000_content_links` (panel Neon'una uygulandı): enum `ConsumerApproach`, `pages/content_plan_items/ai_prompts.approach`, `external_publications`, `external_links`. Yalnız ekleme; mevcut veri değişmedi.
- `/icerik` menüsü 6 sekme. Takvim `/icerik/takvim`'e taşındı; `/sayfalar/takvim` ve şablonu yönlenir. Takvim CSV'sine `Yaklaşım` sütunu (1–5, kod ya da ad); takvim yazısının yaklaşımı sayfanın etiketi boşsa sayfaya geçer.
- Saf kurallar `src/lib/content/core.ts` (yaklaşımlar, ürün grubu, Güncellendi, Bağlantılar tamam, fırsat kuralları, dış sayfa ayrıştırma, özel adres kontrolü). "odunluk" (aksesuar) odunlu sayılmaz.
- Dış yayın: `services/external.ts` (güvenli istek, kayıt, kontrol, `extlink_lost` uyarısı); iş `content.external` + zamanlayıcı `content-external` (pazartesi 06:30; seed çalıştırıldı, 20 zamanlayıcı). Erişilemeyen sayfada bağlantılar "Yok" sayılmaz.
- Yaklaşım etiketi: Rehberler sekmesinde toplu, sayfa detayında tek, AI sorusu ekleme/düzenleme formunda. Sayfa detayına "Dış yayınlardan gelen bağlantılar" kartı ve "Güncellendi işareti" eklendi.
- Testler `tests/content.test.ts` (20). vitest 248/248, tsc + eslint temiz. Tarayıcı QA geçici yönetici + "QA" işaretli sayfa/takvim satırıyla: toplu etiket, filtreler, takvim işaretleri, ürün grupları, yerel, fırsatlar, dış yayın ekleme/doğrulama/kontrol (example.com'a tek istek), kayıp uyarısı bir kez açıldı, 127.0.0.1 istek atılmadan reddedildi, 375 px taşma yok. Hepsi kimlikle silindi.
- Gerçek dış yayın listesi ve GSC verisiyle fırsatlar henüz görülmedi; Medium gibi platformlar bot isteğini engellerse yayın "Erişilemedi (HTTP 403)" görünür.

### Adım 5 — Analiz ekranlarındaki eksikler (≈ 3 gün) · P1/P2 · **bitti 11 Aralık 2026**
- Çoklu konum: kelime sıralaması ve Maps için konum listesi (Türkiye, İstanbul, Tuzla, Pendik, Kartal, Gebze, Sarıyer…); maliyet konum sayısıyla çarpılır, ekranda önceden gösterilir.
- Kelime başına tüm takip edilen rakiplerin sırası.
- Rakipler: Labs `serp_competitors` + `domain_intersection` (P1, isteğe bağlı çalıştırma).
- Yerel: Apple / Bing Places / Yandex / diğer kayıtlar için elle takip listesi (API yok, öyle etiketli).
- Genel Bakış: önemli sıralama değişimleri, AI özeti, haftanın öncelikli görevleri.
- Teknik: duplicate/benzer içerik kontrolü (tarayıcıya eklenti; On-Page API gerekirse ayrı ücretli görev).
- Content Analysis (P1): marka anılması araması, aylık tek görev, bütçe korumalı.

**Tasarım (11 Aralık):**
- **Çoklu konum.** Ana konum mevcut ölçüm ayarıdır (organik Türkiye, harita İstanbul) ve değişmez; raporlar, Genel Bakış, uyarılar ve görevler yalnız ana konumu kullanır. Ek konumlar ayarı (en fazla 8): ad, enlem/boylam, organik ve harita ayrı açılır. Hazır öneriler: İstanbul, Tuzla, Pendik, Kartal, Gebze, Sarıyer. Organik ek konum `location_coordinate` (enlem,boylam,yarıçap), harita ek konum zoom ile gönderilir.
  - Veritabanı: `serp_tasks`, `rank_observations`, `serp_snapshots` tablolarına `location` ("" = ana konum). Mevcut veri ana konum sayılır.
  - Görev sayısı = kelime × (cihaz + harita) × konum. Ayarlar'da konum başına ve toplam tahmini maliyet; tek çalıştırma üst sınırı aşılırsa ret (mevcut kural). Haftalık ölçüm aktif ek konumları da ölçer; "Şimdi ölç" yalnız ana konum.
  - Ekran: Sıralamalar tablosunda konum seçici; kelime detayında "Konumlara göre" tablosu.
- **Kelime başına rakip sıraları.** Kelime detayında takip edilen her rakibin son sırası (mobil, masaüstü, harita) ve önceki ölçüme göre değişim. Anahtar Kelimeler'de "Rakip sıraları" sekmesi: kelime × rakip tablosu (cihaz seçilir), en iyi olan vurgulu.
- **Labs rakip analizi (ücretli, elle, onaylı).** Rakipler › "Organik rakip keşfi": `serp_competitors` (aktif kelimeler, en fazla 200) → alan adı, ortalama sıra, kesişen kelime, görünürlük; takip edilenler işaretli, "Rakip olarak ekle". `domain_intersection` (Labs): Bifire × seçilen rakip, ikisinin de sıralandığı kelimeler (en fazla 100). Sonuçlar `analysis_runs` tablosunda (tür, parametre, maliyet, kısaltılmış sonuç). Bütçe ayrımı (reserveBudget) ve tek çalıştırma sınırı geçerli.
- **Content Analysis (marka anılması).** Aylık tek iş `content.mentions` (ücretli, ayın 1'i 07:00): marka adıyla `content_analysis/search/live`, en fazla 100 sonuç, Bifire'ın kendi alan adı dışarıda. Uç pasifse iş ücret almadan atlanır. Ekran: Yerel & İtibar › "Web'de anılmalar" (kaynak, başlık, tarih, duygu); elle "Şimdi çalıştır" (onaylı).
- **Yerel elle takip listesi.** Yerel & İtibar › "Diğer kayıtlar": Apple Haritalar, Bing Places, Yandex, Foursquare, Yelp, Facebook, diğer. Alanlar: durum (Kontrol edilmedi / Yok / Onay bekliyor / Yayında / Düzeltilmeli), NAP tutarlı mı, son kontrol tarihi, adres, not. Ekranda "API yok, elle tutulur" etiketi.
- **Kopya / benzer içerik (ücretsiz, tarayıcıda).** Tarama sırasında ana metnin özeti (tam eşleşme özeti + simhash). Kurallar: `content_duplicate` (aynı metin, farklı sayfa) ve `content_similar` (simhash farkı ≤ 3, en az 150 kelime). Teknik SEO sorunlarında gruplu görünür. On-Page API ile kopya kontrolü gerekmedikçe açılmaz.
- **Genel Bakış.** Üç kart: önemli sıralama değişimleri (ana konum, son iki ölçüm; en az 5 sıra ya da ilk 3/10 sınırı geçişi, en fazla 8), AI görünürlüğü özeti (son çalıştırma anılma oranı ve önceki ile fark), haftanın öncelikli görevleri (açık görevler, öncelik ve son tarihe göre ilk 5).

**Yapılan:**
- Migration `20261211090000_analysis_gaps` (yalnız ekleme): `location` alanları (`serp_tasks` eşsiz anahtarına dahil), `crawl_pages.text_hash/simhash`, `analysis_runs`, `local_listings`. Panel veritabanına uygulandı. Planlanan ayrı `tracked_locations` tablosu yerine ek konumlar `locations` ayarında tutuluyor (en fazla 8).
- Ayarlar › Ölçüm: ana konum kartı + ek konumlar (hazır ilçeler, özel konum, organik/harita ayrı aç-kapa, pasife alma, silme, konum başına ve toplam haftalık/aylık maliyet). Ayarlardan silinen konumun bekleyen görevleri ücret almadan kapanır.
- Anahtar Kelimeler: konum seçici, "Rakip sıraları" sekmesi (kelime × rakip, cihaz/harita ve konum seçilir); kelime detayında "Rakiplerin sırası" ve "Konumlara göre" kartları.
- Rakipler › "Organik rakip keşfi": `serp_competitors` ve `domain_intersection`, elle ve onaylı, bütçe rezervasyonlu; sonuç `analysis_runs` tablosunda. DataForSEO bağlı değilken çalıştır düğmesi gizli.
- Yerel & İtibar › "Web'de anılmalar" (Content Analysis, aylık zamanlayıcı `content-mentions` seed ile eklendi) ve "Diğer kayıtlar" (elle takip; 90 günden eski kontrol "yeniden bakılmalı").
- Tarayıcı: `content_duplicate` (aynı metin) ve `content_similar` (simhash ≤ 3, en az 150 kelime) kuralları; yalnız listede, noindex olmayan, canonical'ı kendisi olan sayfalar. Özetler bir sonraki taramada dolar.
- Genel Bakış: AI metriği artık dolu; üç yeni kart.
- Testler: `tests/analysis-gaps.test.ts` (18 test), toplam 266/266; tsc ve eslint temiz. Tarayıcı QA geçici yönetici ve "QA" işaretli veriyle yapıldı, sonra kimlikle silindi. Ücretli çalıştırma (Labs, Content Analysis) gerçek anahtarla denenmedi; Adım 8 kabul testlerinde onayla yapılacak.
- QA sırasında düzeltilen: konum formunda aralık dışı enlem/boylam için anlamlı hata; kayıt ve dış yayın formlarında hata dönüşünde seçili değerlerin kaybolması.

### Adım 6 — Raporlar (≈ 2 gün) · P1 · **bitti 11 Aralık 2026**
- Aylık: ilk **50** bandı, kategori/ürün performansı, rehber katkısı, teknik sorun çözülme oranı.
- "Veri yok", "sıfır", "API hatası" raporlarda ayrı.
- **Excel (.xlsx)** ve **CSV** dışa aktarım: her raporun tablo verisi; ekran listelerinde CSV.

**Tasarım (11 Aralık):**
- **Aylık rapor v5** (eski raporlar kendi düzeniyle açılır; alanlar yalnız eklenir):
  - *Sıralama bantları:* ilk 3 / ilk 10 / **ilk 50**, önceki ay sonuyla fark (yalnız iki ölçümü olan kelimelerde).
  - *Kategori ve ürün performansı:* Search Console'a göre ayın en çok tıklanan 10 kategori ve 10 ürün sayfası; tıklama, önceki ay, fark, gösterim.
  - *Rehber katkısı:* rehberlerin tıklama payı, tıklama alan rehber sayısı / yayındaki rehber, bu ay yayınlanan rehberler ve aldıkları tıklama, en çok tıklanan 10 rehber; GA4 bağlıysa rehberlerden başlayan oturum ve dönüşüm.
  - *Teknik sorun çözülme oranı:* ay başında açık + ay içinde açılan sorunlardan ay içinde çözülenlerin oranı, önem derecesine göre tablo, ortalama çözülme süresi. Yeniden açılan sorun tek kayıt sayılır (not olarak yazılır).
- **Veri durumu ayrımı:** haftalık (v5) ve aylık raporun sonunda "Veri kaynakları" tablosu: Search Console, GA4, PageSpeed, Bing, SERP sıralaması, backlink, AI görünürlüğü, işletme profili. Her kaynak için tek durum: **Bağlı değil** / **Veri yok** (bağlı, dönemde satır yok) / **API hatası** (dönemde işi başarısız oldu ve veri gelmedi) / **Sıfır** (veri geldi, değer 0) / **Veri var**; son veri tarihi ve başarısız deneme sayısı. Bölüm içi kutular da aynı ayrımı kullanır (`Unavailable` türüne `error` eklenir; entegrasyon durumu ERROR ve veri yoksa). Hata metninin kendisi rapora yazılmaz (iç ayrıntı sızmasın); "API Control Center › Kayıtlar"a yönlendirilir.
- **Excel / CSV:**
  - Rapor detayında PDF'in yanına **Excel** ve **CSV** düğmeleri. Excel: "Özet" sayfası (tüm göstergeler) + her tablo ayrı sayfa; sayılar sayı olarak, başlık satırı kalın ve sabit. CSV: tüm tablolar art arda, her biri başlık satırıyla. Haftalık raporun ana gövdesi için dışa aktarımda kullanılan bölüm tarifi eklenir.
  - Excel yazıcısı kendi kodumuz (Node zlib ile ZIP + SpreadsheetML); yeni bağımlılık yok.
  - Ekran listelerine CSV: Teknik SEO sorunları, Görevler, Backlink alan adları, Kelime fırsatları, Rakip sıraları (mevcut Sayfalar ve Sıralamalar CSV'si ortak yardımcıya taşınır). Formül enjeksiyonu koruması ve UTF-8 BOM + noktalı virgül korunur.

**Yapılan:**
- Aylık rapor v5 (`lib/reports/monthly-extra.ts`): ilk 50 bandı, kategori/ürün ilk 10, rehber katkısı (GA4 bağlıysa rehberden başlayan oturum ve dönüşüm dahil), teknik sorun çözülme oranı. Haftalık rapor v5. Eski raporlar kendi düzeniyle açılır.
- Veri durumu (`lib/reports/data-status.ts`, `services/report-data-status.ts`): sekiz kaynak; başarısız iş = DEAD_LETTER ya da belirsiz biten ücretli istek. `Unavailable` türüne `error` eklendi; GSC/GA4/PageSpeed kutuları entegrasyon hata durumundaysa "verisi alınamadı" yazar (hata metni rapora girmez).
- Excel: `lib/export/xlsx.ts` (Node zlib ile ZIP, satır içi metin, sayı/yüzde hücresi, kalın ve sabit başlık, belirlenimci çıktı). `lib/reports/export.ts`: bölüm tarifinden Özet/Öneriler/tablolar; haftalık gövde için dışa aktarım tarifi. Rotalar `/raporlar/[id]/excel` ve `/csv`; rapor detayında Excel ve CSV düğmeleri, arşivde Excel bağlantısı.
- CSV: `lib/export/csv.ts` ortak yardımcı; `services/list-filters.ts` ekran ve CSV'nin aynı filtreyi okuması için. Yeni rotalar: `/teknik-seo/disa-aktar`, `/teknik-seo/gorevler/disa-aktar`, `/rakipler/backlink/disa-aktar`, `/rakipler/kelime-firsatlari/disa-aktar`, `/anahtar-kelimeler/rakipler/disa-aktar`. Sıralama CSV'si artık seçili konumu da alır.
- Testler: `tests/reports-export.test.ts` (16 test), toplam 282/282; tsc ve eslint temiz. Örnek ve gerçek rapor .xlsx dosyaları makinedeki Excel'de açıldı (sayılar sayı, yüzde biçimli, başlık kalın, "=..." metni formül olarak çalışmıyor). Tarayıcı QA geçici yönetici ve e-postasız üretilen QA raporlarıyla yapıldı; hepsi kimlikle silindi.
- Bilinen sınır: veri yokken bölüm kutularındaki "API hatası" yalnız GSC/GA4/PageSpeed entegrasyon durumuna bakar; DataForSEO kaynaklarının hatası "Veri kaynakları" tablosunda görünür.

### Adım 7 — Güvenlik ekleri (≈ 0,5 gün) · P1 · **bitti 11 Aralık 2026**
- Yöneticiye 2FA zorunluluğu (kurmamış yönetici yalnız Hesabım'a erişir).
- 2FA yeniden kurulumunda eski anahtarın geçersiz olduğunun testi; paylaşılan anahtarın kullanıcı tarafından yenilenmesi.

**Tasarım (11 Aralık):**
- **Mevcut durum:** zorunluluk zaten var: `REQUIRE_ADMIN_MFA` (production'da varsayılan açık) iken 2FA'sı kapalı yönetici her sayfadan Hesabım'a yönlenir, yönetici eylemleri reddedilir, yönetici 2FA'yı kapatamaz. Eksikler aşağıda.
- **Anahtar yenileme (Hesabım):** 2FA açıkken "Anahtarı yenile": önce güncel kod istenir; doğruysa yeni anahtar üretilir (QR + metin), yeni uygulamadaki kodla onaylanınca eski anahtar silinir, diğer oturumlar kapanır, denetim kaydı `mfa_rotated`. Onaylanana kadar eski anahtar çalışmaya devam eder; "Vazgeç" bekleyen anahtarı siler. Hesabım'daki notta paylaşılmış/görülmüş anahtarın bu yolla yenilenmesi önerilir.
- **Kod tekrarına karşı koruma:** kullanılan TOTP adımı `users.mfaLastStep` alanında tutulur (yalnız ekleme migration'ı). Aynı kod (ya da daha eski adım) ikinci kez kabul edilmez: giriş doğrulaması, 2FA kapatma, yenileme başlatma. Güncelleme koşullu (`mfaLastStep < adım`) yapılır; eşzamanlı iki istekten yalnız biri geçer. Kurulum/yenileme onayında da adım kaydedilir (onay kodu girişte yeniden kullanılamaz).
- **Eylemlerde yönlendirme:** `failure()` Next'in yönlendirme/404 hatalarını yutmaz, yeniden fırlatır (2FA'sız yöneticinin eylemi "beklenmeyen hata" yerine Hesabım'a yönlenir).
- **Testler:** TOTP adım eşleşmesi ve tekrar reddi; yenilemeden sonra eski anahtarın kodu reddedilir; `requireActor`/`assertAdmin` zorunluluk kuralları (sahte oturumla); `failure()` yönlendirmeyi geçirir. Tarayıcı QA: geçici yönetici (bilinen test anahtarıyla) giriş → yenileme → eski anahtarla giriş reddi → yeni anahtarla giriş.

**Yapılan:**
- Migration `20261211180000_mfa_last_step`: `users.mfaLastStep` (yalnız sütun ekleme), Neon'a uygulandı.
- `lib/auth/totp.ts`: `matchTotp` (eşleşen adımı döner, kullanılmış adımı reddeder), `totpStep`. `lib/auth/mfa.ts`: `consumeTotp` (koşullu güncellemeyle tek kullanım), `matchPendingTotp`.
- Giriş doğrulaması, 2FA kapatma ve yenileme başlatma `consumeTotp` kullanıyor. Kurulum/yenileme onayı bekleyen anahtarı koşullu değiştiriyor (başka sekmede yeniden başlatılmışsa onaylamaz), son adımı yazıyor, diğer oturumları kapatıyor, `mfa_enabled` ya da `mfa_rotated` denetim kaydı bırakıyor ve Hesabım'a bildirimle dönüyor.
- Hesabım: 2FA açıkken "Anahtarı yenile" (güncel kodla), yeni QR + "Doğrula ve anahtarı değiştir", "Yenilemeyi bırak" / "Kurulumu bırak". Yönetici 2FA sıfırlaması `mfaLastStep`'i de temizler.
- `failure()` Next yönlendirmelerini yutmuyor (`unstable_rethrow`).
- Bekleyen (yeni) anahtarın kodu, yenilemeyi başlatan kodla aynı 30 sn içinde de kabul edilir (QA'da bulundu: yoksa kullanıcı boşuna bekliyordu); son adım geriye gitmez.
- Testler: `tests/mfa.test.ts` (10 test), toplam 292/292; tsc ve eslint temiz. Tarayıcı QA: geçici yönetici, bilinen test anahtarı. Giriş → aynı kod tekrar reddedildi → yenileme başlatıldı → eski anahtarın koduyla onay reddedildi → yeni kodla onay (oturum 3 → 1) → çıkış → eski anahtarla giriş reddedildi → yeni anahtarla giriş → "Yenilemeyi bırak" → ikinci yenileme ve bildirim. Kullanıcı ve kayıtları kimlikle silindi.
- Zorunluluk yerelde kapalı (`APP_ENV=development`); birim testleri açık bayrakla sınıyor. Canlıda `APP_ENV=production` olmalı (SECURITY_AUDIT D5).
- Kullanıcıya kalan: paylaşılmış anahtarı Hesabım › Anahtarı yenile ile yenilemek.

### Adım 8 — Teknik durum dokümanı + kabul testleri (≈ 2 gün) · **bitti 11 Aralık 2026 (katman A; katman B anahtar bekliyor)**
- `docs/TEKNIK_DURUM.md`: müşterinin 10 başlığı (tamamlanan modüller, arka ucu eksik ekranlar, gerçek veriyle çalışan bağlantılar, planlananlar, Control Center mimarisi, veri saklama/zamanlama/hata/bütçe, güvenlik, öncelikler, ek iş ve maliyet etkisi, kabul testleri).
- Kabul testleri gerçek anahtarlarla: bağlantı, yetki, kaynak etiketi, bütçe limiti (düşük limitle reddetme), pasif endpoint'in çalışmaması, idempotency (zaman aşımı benzetimi), 2FA. Gerçek ücret harcayan testler önce onaylanır.

**Tasarım (11 Aralık):**
- **Durum:** panel veritabanında 8 entegrasyonun hepsi "yapılandırılmadı" (anahtar girilmemiş), API kullanım kaydı 0. Gerçek anahtarlı testler bugün yapılamaz; iki katmana ayrılır.
- **Katman A — anahtarsız, ücretsiz, otomatik (`npm run kabul`):** `scripts/kabul.ts` gerçek veritabanında **geçici "QA Kabul" projesi** açar (`qa-kabul-<zaman>` kısa adı; panel yalnız ana projeyi okuduğu için ekranlara karışmaz), testleri gerçek servis koduyla çalıştırır, sonunda projeyi kimlikle siler (bağlı tüm satırlar projeyle birlikte silinir). Ağ isteği yapılamaz: `fetch` başta engellenir, çağrılırsa test düşer. Kapsam:
  - Bütçe: düşük aylık/aile tavanıyla tahmin aşımı reddi; ayrılmış tutarın sonraki işi reddettirmesi; elle başlatılan işin tavanı aşamaması.
  - Tekrar ödeme: aynı parmak izli başarılı sonuç tazelik süresindeyse zamanlanmış iş reddedilir, elle başlatma geçer.
  - Zaman aşımı: ücretli POST yanıtsız kalınca (sahte `fetch` zaman aşımı) iş `VERIFY_PENDING` olur, yeniden kuyruğa girmez.
  - Pasif uç: aile ya da uç pasifken ücretli çağrı ağdan önce reddedilir (`fetch` hiç çağrılmaz); ücretsiz uç (görev sonucu alma) geçer.
  - Bakiye kapısı: bakiye bilinmiyorsa ücretli iş "atlandı".
  - Kaynak etiketi: bağlantısız projede raporun "Veri kaynakları" tablosu her kaynak için "Bağlı değil" der; sıfır/veri yok/hata ayrımı.
  - Yetki ve 2FA: birim testleri (`tests/acceptance.test.ts` + `tests/mfa.test.ts`): her yönetici sunucu eyleminin `assertAdmin`/`guard` ile başladığını kaynak taramasıyla doğrular (yeni eklenen eylem korumasızsa test düşer); 2FA zorunluluk ve tek kullanım.
  - Çıktı: her test için GEÇTİ/KALDI satırı; betik kalırsa çıkış kodu 1. Sonuç `TEKNIK_DURUM.md` §10'a işlenir.
- **Katman B — gerçek anahtarlarla (kullanıcı anahtarları panelde girdikten sonra):** `TEKNIK_DURUM.md` §10'da adım adım liste: ücretsiz bağlantı testleri (her entegrasyonun "Bağlantıyı test et" düğmesi), kaynak etiketinin gerçek veride görünmesi, düşük bütçeyle ücretli işin reddi (ücret yok), en küçük ücretli çağrı (ör. 1 kelime × 1 cihaz SERP ≈ 0,002 USD) yalnız onaydan sonra.
- **`docs/TEKNIK_DURUM.md`:** müşterinin 10 başlığı; mevcut belgelerden ve koddan derlenir, her iddia dosya/ekran adıyla. "Çalışıyor (gerçek veriyle görüldü)" ile "kodu hazır, gerçek veriyle görülmedi" ayrı yazılır.

**Yapılan:**
- `docs/TEKNIK_DURUM.md` 10 başlıkla yazıldı (modüller, sınırlı ekranlar, bağlantılar, plan, Control Center mimarisi, zamanlama/saklama/hata/bütçe, güvenlik, öncelikler, maliyet, kabul).
- `npm run kabul` (`scripts/kabul.ts`): geçici "QA Kabul" projesinde, ağ engelli, ücretsiz 8 test + temizlik: **9/9 geçti** (bütçe tavanı, ayrılmış tutar, tazelik, pasif uç, zaman aşımı → VERIFY_PENDING, bakiye kapısı, kaynak etiketi, ağ yok). Ana projeye dokunmaz.
- `tests/acceptance.test.ts` (7): sunucu eylemlerinde yönetici kapısı (kaynak taraması, gerekçeli istisnalar), rota oturumu, yönetici düzeni altındaki sayfaların kendi kontrolü, kendine yönlenen rota yok, takvim şablonu okunuyor. Toplam 299/299; tsc ve eslint temiz.
- Bulunan ve düzeltilen hatalar: (1) `/icerik/takvim/sablon` kendine yönleniyordu (Adım 4 taşımasında şablon kodu kaybolmuş); şablon `PLAN_CSV_TEMPLATE` olarak geri kondu, yaklaşım sütunuyla. (2) API Control Center'ın 4 sayfası yetkiyi yalnız düzende denetliyordu; salt okur yanıtında sayfa içeriği geliyordu (SECURITY_AUDIT D6). Her sayfaya `requireAdmin()` eklendi; salt okur oturumla `curl` ile yeniden denendi, içerik yok.
- QA: geçici salt okur kullanıcı + oturum (betikle), kimlikle silindi.
- Kalan: katman B (gerçek anahtarlar; ücretli tek adım onaylı), bkz. TEKNIK_DURUM §10.

**Toplam:** ≈ 19 iş günü (tarayıcı QA her adımın içinde).

## 4. Veri modeli eklemeleri (yalnız ekleme)
- `dfs_endpoints` (aile, yol, öncelik, etkin, doğrulama tarihi), `ApiUsage`'a aile + endpoint + rezervasyon/parmak izi alanları, `budgets` (kapsam: genel/aile, aylık USD, eşikler), `api_reservations`, `external_publications` + `external_links`, `ContentPlanItem`'a yaklaşım + yeni aşamalar, `tracked_locations`, `listing_checks` (elle takip), GSC cihaz/ülke tabloları, GA4 dönüşüm olayı ayarı.

## 5. Sizden gerekenler
- Bu planın ve sıranın onayı; CRM'in panelden kaldırılmasının teyidi.
- DataForSEO hesabı (Adım 1'in doğrulaması ve Adım 8 kabul testleri gerçek hesapla).
- Takip edilecek konum listesi ve aylık bütçe tutarı (genel + aile).
- Dış yayın URL listesi (5 platform) ve 131 rehberin sitedeki numaralandırmasının doğruluğu.
- Paylaşılmış 2FA anahtarının yenilenmesi (Hesabım › 2FA'yı kapat → yeniden kur).

## 6. Kapsam dışı
CRM ve OpenSEO entegrasyonu; sitede otomatik yayın; müşteriye mesaj; başka sistemlerde değişiklik; Merchant ve App Data'nın veri çekmesi (katalogda pasif durur).

## 7. Riskler
| Risk | Önlem |
|---|---|
| Endpoint listesi ve fiyatlar sağlayıcıda değişebilir | Katalog kodda tek yerde; ücretsiz uçla düzenli doğrulama; gerçek maliyet her yanıttan kaydedilir |
| Çoklu konum maliyeti katlar | Konum × kelime × cihaz ön hesabı ekranda; bütçe rezervasyonu |
| Dış blog platformları otomatik okumaya kapalı olabilir | Kontrol başarısızsa "erişilemedi" ayrı durum; elle doğrulama |
| Sandbox verisi gerçekle karışabilir | Ayrı etiket, raporlara girmez |
