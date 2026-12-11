# Kapsam-karşılama tablosu — Professional V3 gereksinimleri

> 10 Aralık 2026 · Girdi: müşterinin son değerlendirme metni (9 madde) + "Professional V3 Tasarımcı Paketi" (tıklanabilir HTML prototip, uygulama notları). Prototipteki bütün rakamlar temsilidir; dış API çağrısı yapmaz.
> Karşılaştırılan: `main@23fc187` + sonraki yerel değişiklikler (Faz 1–4 bitmiş panel).

Durum işaretleri: **Var** = gerçek veriyle çalışan kod mevcut · **Kısmen** = çekirdek var, istenen kapsamın bir kısmı eksik · **Yok** = yapılmadı · **Çelişki** = mevcut kod yeni kapsam kararına ters.

## 0. Özet

- Panel, istenen **analiz ekranlarının çoğunu gerçek veri akışıyla** zaten karşılıyor: SERP (organik + harita), kelime hacmi, backlink, Labs fırsatları, AI görünürlüğü (4 model + LLM Mentions pilotu), işletme profili/yorumlar, GSC, GA4, PSI/CrUX, Bing, teknik tarama, görev döngüsü, haftalık/aylık/genel analiz raporları, roller, 2FA, audit log, şifreli anahtar deposu, bakiye korumaları.
- Eksik olan, müşterinin "kritik" dediği üç konunun **yönetim katmanı**:
  1. **DataForSEO 12 aile / endpoint kataloğu** ayrı ana menü olarak yok. Bugün yalnız 6 ailenin kullanılan uçları kodda; aile/uç bazında durum, etkin/pasif anahtarı ve maliyet görünümü yok.
  2. **API Control Center** dağınık: Entegrasyonlar, Bakiye, Zamanlayıcılar ve Kayıtlar ayrı sayfalar. Aile/endpoint bazında bütçe limiti, bütçe rezervasyonu, ücretli işlemde kör tekrar koruması (idempotency), önbellek/yeniden kullanım ve hata geçmişi eksik.
  3. **Rapor dışa aktarımı** PDF + e-posta var; Excel yok, CSV yalnız bazı listelerde. *(Faz 5 Adım 6'da giderildi: her raporda Excel + CSV, beş ekran listesine daha CSV.)*
- **CRM çelişkisi giderildi (10 Aralık):** Faz 4'te eklenen CRM talep özeti (ekran, rapor bölümü, entegrasyon kartı, iş) panelden kaldırıldı (bkz. §1).
- **Acil güvenlik notu:** uygulama notları, bir ekran görüntüsünde 2FA kurulum QR'ının/anahtarının paylaşıldığını söylüyor. O anahtar yenilenmeli: Ayarlar › Hesabım › **Anahtarı yenile** (Faz 5 Adım 7'de eklendi; yeni anahtar onaylanınca eskisi çalışmaz). Kullanıcı işlemi.

## 1. Veri kaynakları

| Gereksinim | Durum | Panelde bugün | Yapılacak |
|---|---|---|---|
| DataForSEO **SERP** | Kısmen | Google Organic (mobil+masaüstü, Türkiye) + Google Maps (İstanbul); task_post/tasks_ready/task_get + live | AI Mode, Bing Organic, YouTube vb. katalogda tanımlı ama pasif. **Çoklu konum eklendi (Faz 5 Adım 5)** |
| **On-Page API** | Kısmen | Kendi tarayıcımız (ücretsiz): indekslenebilirlik, canonical, robots/noindex, yönlendirme, kırık bağlantı, başlık/meta, iç bağlantı haritası | Kopya/benzer içerik tarayıcıya eklendi (Faz 5 Adım 5). Microdata gibi kontroller için On-Page API isteğe bağlı |
| **Backlinks API** | Var | summary, referring_domains, anchors, yeni/kayıp zaman serisi, rakip boşluğu | Katalog kaydı + maliyet görünümü |
| **Labs API** | Kısmen | ranked_keywords (kelime fırsatları) | serp_competitors + domain_intersection eklendi (Faz 5 Adım 5, elle ve onaylı); search_intent katalogda |
| **Keywords Data API** | Kısmen | Google Ads search_volume | Google Trends / Bing uçları katalogda pasif |
| **AI Optimization API** | Kısmen | LLM Responses (4 model), LLM Mentions (pilot) | LLM Scraper + Mentions zaman serisi katalogda; açılması pilot sonucuna bağlı |
| **Business Data API** | Var | Google my_business_info + Google yorumları | — |
| **Reviews API** | Kısmen | Google yorumları (Business Data altında) | DataForSEO'da yorumlar Business Data ailesinin uçları (Trustpilot, Tripadvisor vb.); ayrı aile gibi görünüp aynı altyapıya bağlanır — doğrulanacak |
| **Content Analysis API** | Var | Aylık marka anılması araması (Yerel & İtibar › Web'de anılmalar), elle çalıştırma, bütçe korumalı (Faz 5 Adım 5) | Gerçek anahtarla kabul testi |
| **Domain Analytics API** | Yok | — | P2, katalogda pasif |
| **Merchant API** | Yok | — | P3, katalogda **pasif** (müşteri kararı) |
| **App Data API** | Yok | — | P3, katalogda **pasif** (müşteri kararı) |
| Google Search Console | Var | Search Analytics (sorgu/URL/gün), URL Inspection, sitemap | Cihaz + ülke kırılımı eklenecek |
| Google Analytics 4 | Var | Açılış sayfaları, organik oturumlar, olaylar | WhatsApp/telefon/form olaylarının "doğrulanmış dönüşüm" olarak işaretlenmesi |
| Bing Webmaster Tools | Var | Sorgu/sayfa/trafik/tarama sorunları API'den; AI Performance CSV içe aktarımı (API'si yok, öyle gösteriliyor) | — |
| PageSpeed / CrUX | Var | Lab + saha verisi ayrı | — |
| Google Business Profile API | Kısmen | GBP API onay gerektiriyor; işletme verisi DataForSEO Business Data'dan | Değişmez; erişim açılırsa eklenir |
| **CRM kapsam dışı** | Var (10 Ara: kaldırıldı) | CRM entegrasyon kartı, "Talep getiren sayfalar" ekranı, haftalık/aylık rapordaki CRM bölümü, `CrmDay` tablosu, CRM tarafında `/api/v1/seo/summary` ucu (varsayılan kapalı) | Panelden kaldır: kart, ekran, rapor bölümü, iş, zamanlayıcı. Tablo veri kaybı olmasın diye boş bırakılır (yalnız ekleme kuralı). CRM'deki uç kapalı kalır ya da sonraki CRM sürümünde silinir |
| **OpenSEO kapsam dışı** | Var | Panelde OpenSEO yok | — |
| OpenAI (soru üretimi) | Var | Müşteri listesinde yok; soru setini OpenAI üretiyor (kullanıcı kararı, 6 Aralık) | Katalogda "destekleyici servis" olarak kalır — müşteriye belirtilmeli |

## 2. API Control Center

| Gereksinim | Durum | Panelde bugün | Yapılacak |
|---|---|---|---|
| Tek merkez (ayrı ana modül) | **Var (Adım 2)** | Ana menü **API Control Center** (yalnız yönetici): Bağlantılar · Bütçe & Maliyet · Görevler · Hata & Denetim. Eski Zamanlayıcılar/Bakiye/Kayıtlar sayfaları buraya yönlenir | — |
| Servis + aile adı, kullanılan endpoint | **Var (Adım 1)** | 12 aile / 46 uç kataloğu; her çağrı yoluyla aile ve uca eşlenir | — |
| Durum: aktif/pasif/hata/yetki sorunu/yapılandırılmadı | **Var** | Bağlantılar tablosunda kaynak başına beş durum; 401/403/yetki hataları "yetki sorunu" olarak ayrılır; DataForSEO ailesinde pasif anahtar ve son çağrının başarısı da hesaba katılır | — |
| Son başarılı çekim / son sorgu / sonraki çalışma | **Var** | Bağlantı satırında üçü birlikte (iş kuyruğu + zamanlayıcı + ApiUsage) | — |
| İşlenen kayıt / görev sayısı | **Var** | Satırda bu ayki başarılı iş sayısı; DataForSEO'da çağrı sayısı ve tutarı | — |
| Hata mesajı ve hata geçmişi | **Var** | Hata & Denetim: başarısız çağrılar + hata veren/atlanan/doğrulama bekleyen işler, kaynağa göre süzülür; satırdan "Hata geçmişi" bağlantısı | — |
| API izinleri, erişim kapsamı | Kısmen | Satırda kapsam: GSC/GA4 mülkü, salt okuma; DataForSEO'da "hesapta var/görülmedi" (user_data) | Google OAuth kapsamlarının listelenmesi (Adım 3) |
| Test ortamı mı, gerçek mi | Kısmen | Satırda ve başlıkta ortam etiketi; sandbox açıkken "test verisi" uyarısı | Sandbox verisini kayıt düzeyinde işaretleyip raporlardan dışlamak yok: sandbox yalnız ayrı (test) veritabanıyla kullanılmalı |
| Aile/endpoint bazında maliyet | **Var** | Aile bazında bu ay harcanan/ayrılan; son 30 günün günlük toplamı; DataForSEO menüsünde uç kırılımı | — |
| Tahmini vs gerçekleşen vs sağlayıcının doğruladığı tüketim | **Var** | Mutabakat kartı: kapanan işlerin tahmini · gerçekleşen · bütün çağrılar · ayın bakiye düşüşü (yükleme varsa uyarı) | — |
| Aile/endpoint limitleri, eşik uyarısı, limitte durdurma | **Var** | Aylık genel + aile bütçesi; %70/80/90/100 uyarısı (en yüksek geçilen eşik, e-posta günlük bakiye işinde); aşacak yeni ücretli iş reddedilir / zamanlanmışsa atlanır. Bakiye eşikleri ve iş başı üst sınır sürüyor | — |
| Bütçe rezervasyonu | **Var** | `api_reservations`: başlatmada tahmini tutar ayrılır, çalıştırma bitince gerçek tutarla kapanır; ayrılan tutar bütçe kontrolüne dahil | — |
| Önbellek / aynı sorguyu tekrar etmeme | **Var** | Sorgu parmak izi + aile tazelik süresi (SERP/backlink/AI/işletme 6 gün, Labs/hacim 25 gün); zamanlanmış işte süre içinde aynı sorgu yeniden ödenmez | — |
| Ayrı çalışma sıklığı | Var | Görevler sekmesi; sonraki çalışma Bağlantılar satırında | — |
| Görev durumları | **Var** | PENDING, PROCESSING, RETRY, SUCCESS, DEAD_LETTER, SKIPPED + yeni **VERIFY_PENDING** (doğrulama bekliyor); durum süzgeci | — |
| Güvenli yeniden deneme, ücretli işte kör tekrar yok | **Var** | Ücretli POST yanıtsız kalırsa (zaman aşımı/ağ) iş tekrar denenmez, "doğrulama bekliyor" olur; yönetici "ücret alınmış, kapat" ya da onaylı "yeniden kuyruğa al" der. SERP'te "gönderildi" işareti bu durumda geri alınmaz | Sağlayıcıdan otomatik durum sorgusu yok: canlı (live) uçlarda DataForSEO istek kimliğiyle sorgu sunmuyor |
| Anahtarlar yalnız sunucuda | Var | AES-256-GCM, arayüzde yalnız son 4 karakter, `server-only` | — |
| Rol bazlı yetki | Var | Admin / salt okur; Control Center yalnız yönetici | — |
| Manuel çalıştırma ve otomasyon değişikliği kaydı | **Var** | Denetim kaydı işlem grubu ve kişiye göre süzülür; elle çalıştırmada tahmini tutar + kalan bütçe onaylanır | — |
| Mükerrer istek / eşzamanlılık | Var | İş kilidi, oran sınırı, süren çalıştırma kontrolü, parmak izi | — |
| Yedekleme ve geri yükleme | Kısmen | `docs/BACKUP.md`, `deploy/pg-backup.sh`; geri yükleme denemesi ayrı Neon dalını bekliyor | Deneme |

## 3. DataForSEO ana menüsü ve alt API mimarisi

| Gereksinim | Durum | Yapılacak |
|---|---|---|
| Ayrı ana menü, 12 aile | Var (10 Ara) | **DataForSEO** ana menüsü: 12 aile kartı (P1/P2/P3 etiketi), aile sayfasında endpoint listesi |
| Endpoint: kullanılabilir / yapılandırılmış / aktif / pasif | Var (10 Ara) | Kodda katalog (aile → endpoint, açıklama, birim fiyat kaynağı, panelde kullanan modül); DB'de etkin/pasif + son kullanım |
| Hepsi sürekli çalışmasın | Var (10 Ara: sunucu kapısı) | Pasif endpoint'e iş kuyruğa girmez (sunucu tarafında kontrol); Merchant, App Data varsayılan pasif |
| Güncel destek, yetki, koşul, maliyet doğrulaması | Kısmen (hesap bilgisi; fiyat yanıttan) | Ücretsiz uçlarla doğrulama (`appendix/user_data`, aile `locations_and_languages`); sonuç katalog satırında "doğrulandı: tarih" |

## 4. SEO–GEO analiz ekranları

| Modül | Durum | Var olan | Eksik |
|---|---|---|---|
| Genel Bakış | Var | Metrikler, uyarılar, kurulum adımları, önemli sıralama değişimleri, AI görünürlüğü özeti, haftanın öncelikli görevleri (Faz 5 Adım 5) | — |
| Anahtar kelimeler & SERP | Var | Mobil/masaüstü, en iyi rakip, sıralanan URL, önceki ölçümle değişim, GSC ayrı sekme | Eklendi (Faz 5 Adım 5): çoklu konum (en fazla 8 ek), kelime × rakip sıraları |
| Teknik SEO & indeksleme | Var | noindex/canonical/robots/sitemap, 404/yönlendirme, başlık/meta, kırık iç bağlantı, URL bazlı görev ve yeniden taramayla kapatma | Duplicate/benzer içerik (On-Page görevi ya da tarayıcıya eklenti) |
| Rakipler & backlinkler | Var | Referans alan adları, anchor, yeni/kayıp, rakip boşluğu, kelime fırsatları | Eklendi (Faz 5 Adım 5): organik rakip keşfi ve ortak kelimeler |
| AI görünürlüğü / GEO | Var | Gerçek sorular, 4 model, marka + rakip anılması, Bifire URL'si kaynak mı, üçüncü taraf kaynaklar, tarih, eğilim, "örneklem" uyarısı | — (soruya yaklaşım etiketi Faz 5 Adım 4'te eklendi; yaklaşıma göre AI sonuç kırılımı yok) |
| Yerel SEO & itibar | Var | Google Maps sıralaması (tek konum), işletme profili, yorumlar, yerel rakipler | Eklendi (Faz 5 Adım 5): ek konumlarda harita sıralaması, Apple / Bing Places / Yandex / diğer kayıtlar için elle takip listesi |
| İçerik & bağlantı yönetimi | Var | **İçerik & Bağlantılar** menüsü (/icerik): rehber arşivi, takvim, ürün grupları, yerel sayfalar, dış yayınlar (haftalık bağlantı kontrolü), güncelleme fırsatları (Faz 5 Adım 4) | — |
| Filtre, detay, veri kaynağı açıklaması | Var | Her metrikte kaynak + tür + ölçüm tarihi rozeti | — |

## 5. Bifire'a özel içerik yönetimi

| Gereksinim | Durum | Not |
|---|---|---|
| İlk 131 rehber | Var | Rehberler sekmesi: no, kategori, yaklaşım, indeks, Güncellendi, GSC tıklama/gösterim, dış bağlantı sayısı; yaklaşım/kategori filtresi |
| 132–167 takvimi | Var | /icerik/takvim: CSV (yaklaşım sütunu dahil); aşama siteden izlenir; takvimde olmak yayında sayılmaz |
| Ürün grupları (odunlu, elektrikli, diğer) | Var | Sitedeki yol ve kategoriden türetilir; grup ve alt kategori başına sayfa + GSC |
| Yerel hizmet sayfaları | Var | İl/ilçe/hizmet türleri |
| 5 tüketici yaklaşımı | Var | Sayfa, takvim yazısı, dış yayın ve AI sorusunda elle etiket (otomatik tahmin yok) |
| Durumlar: planlandı, hazırlandı, yayımlandı, indekslendi, **güncellendi**, **bağlantı uygulandı** | Var | Zincir: Planlandı, Yazıldı, Yayında, İndekslendi, Trafik alıyor; ayrı işaretler: Güncellendi (tarih) ve Bağlantılar tamam, ikisi de veriden türetilir |
| Dış blog → Bifire URL izleme | Var | Dış yayın kaydı (platform, URL, tarih, hedef URL'ler, anchor, yaklaşım); haftalık ücretsiz kontrol: açılıyor mu, bağlantı duruyor mu, nofollow/ugc/sponsored, noindex, canonical; kayıpta uyarı |
| Otomatik yayımlanmış kabul etmeme | Var | Aşama yalnız siteden doğrulanınca ilerliyor |

## 6. GSC, GA4, Bing ekranları

| Gereksinim | Durum | Yapılacak |
|---|---|---|
| Bağımsız veri kaynağı ekranları | Var | **Veri Kaynakları** menüsü (/kaynaklar): Search Console, Analytics, Bing, PageSpeed/CrUX sekmeleri; DataForSEO'dan ayrı (Faz 5 Adım 3) |
| GSC: tıklama, gösterim, CTR, ortalama konum, sorgu/URL | Var | — |
| GSC: cihaz ve ülke kırılımı | Var | Haftalık sorgu/URL × cihaz × ülke (gsc_segment_weeks); gerçek veriyle henüz görülmedi |
| GSC: sayfa türü ayrımı | Var | Envanterdeki türle birleştiriliyor |
| GSC ortalama konum ≠ DataForSEO sırası | Var | Ekranlarda ve raporlarda ayrı adlandırılıyor |
| GA4: organik oturum, açılış sayfası, kaynaklar | Var | — |
| GA4: WhatsApp / telefon / form dönüşümleri | Var | Yönetici olayları seçer; raporlarda yalnız seçilenler "Doğrulanmış dönüşüm", seçim yoksa "doğrulanmamış" etiketi |
| Bing: performans, sitemap/indeksleme, AI Performance | Var | AI Performance yalnız CSV (API yok, böyle gösteriliyor) |

## 7. Raporlama

| Gereksinim | Durum | Not |
|---|---|---|
| Haftalık rapor içeriği | Var | Kelime değişimleri, GSC, teknik hatalar, indeksleme, backlink, yerel + GEO, öncelikli aksiyonlar |
| Aylık yönetim raporu | Var | Eğilimler, sıra dağılımı, rakip/backlink, AI, yerel, öncelikler; Faz 5 Adım 6 ile ilk 3/10/**50** bandı, kategori ve ürün performansı, rehber katkısı, teknik sorun **çözülme oranı** (rapor v5) |
| PDF | Var | — |
| **Excel** | Var | Rapor detayında ve arşivde .xlsx: Özet + Öneriler + her tablo ayrı sayfa, sayılar sayı olarak (Faz 5 Adım 6; bağımlılıksız yazıcı) |
| CSV | Var | Rapor tabloları (tek dosya) + ekran listeleri: sayfalar, sıralama (konum dahil), rakip sıraları, teknik sorunlar, görevler, backlink alan adları, kelime fırsatları, takvim |
| Kaynak, dönem, güncelleme, veri türü (ölçüm / tahmin / örneklem) | Var | Raporlarda ve ekranlarda rozetle |
| Veri yok ≠ sıfır ≠ API hatası | Var | Haftalık (v5) ve aylık (v5) raporun sonunda "Veri kaynakları" tablosu: bağlı değil / veri yok / API hatası / sıfır / veri var; bölüm kutuları da hatayı ayrı yazar |
| Rapordan CRM bölümünü çıkarma | Var | 10 Aralık'ta kaldırıldı (§1) |

## 8. Kullanıcı güvenliği

| Gereksinim | Durum | Not |
|---|---|---|
| 2FA güvenli kurulum | Var | TOTP, kurulumda kodla doğrulama; anahtar şifreli saklanır |
| Paylaşılmış 2FA anahtarının iptali | Var (kullanıcı işlemi) | Hesabım › Anahtarı yenile: güncel kodla başlar, yeni anahtarın koduyla onaylanır; eski anahtar silinir, diğer oturumlar kapanır (Faz 5 Adım 7). Yapılması kullanıcıya kalıyor |
| Yöneticiye 2FA zorunluluğu | Var | `APP_ENV=production` (ya da `REQUIRE_ADMIN_MFA=true`) iken 2FA'sız yönetici yalnız Hesabım'a girer, yönetici eylemleri reddedilir, yönetici 2FA'yı kapatamaz. Kod tek kullanımlık (aynı kod ikinci kez kabul edilmez) |
| Roller ve erişim sınırları | Var | Admin / salt okur |
| Yetki değişikliklerinin kaydı | Var | Audit log |
| Oturum sonlandırma, parola güvenliği | Var | Tüm oturumları kapatma; argon2id; en az 12 karakter kuralı; oran sınırı |
| Anahtarlar istemcide yok | Var | Güvenlik denetiminde doğrulandı (`docs/SECURITY_AUDIT.md`) |
| Onaylı logo ve tasarım dili | Var | Orijinal logo dosyaları kullanılıyor |

## 9. Teslimat ve kabul

Müşterinin istediği 10 başlıklı teknik doküman `docs/TEKNIK_DURUM.md` olarak yazıldı (11 Aralık). Anahtarsız kabul testleri `npm run kabul` ile 9/9 geçti; gerçek anahtarlı adımlar §10 katman B'de. Gerçek veriyle kabul testleri anahtarlar girildikten sonra yapılabilir (bugün panelde DataForSEO, OpenAI, Google, Bing anahtarı girili değil).

**Kapsam dışı (müşteri teyidi):** sitede otomatik içerik yayımlama, müşteriye mesaj gönderme, başka sistemlerde değişiklik. Panel bugün de yalnız okuyor; tek yazma site/CRM'e değil, kendi veritabanına.
