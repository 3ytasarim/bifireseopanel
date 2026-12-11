# Bifire SEO–GEO Control — Teknik durum

> 11 Aralık 2026 · Kapsam: Faz 1–5 sonrası panel (`feature/raporlar-genisletme` dalı, Faz 5 değişiklikleri henüz commit edilmedi).
> Kaynaklar: `docs/KAPSAM_KARSILAMA.md` (gereksinim bazında tablo), `docs/FAZ_5_PLAN.md` (adım adım yapılanlar), `docs/SECURITY_AUDIT.md`, `docs/BACKUP.md`, `docs/DEPLOY.md`.

İki ayrı durum kullanılır:

- **Çalışıyor:** kod hazır ve gerçek veriyle görüldü.
- **Hazır, gerçek veri bekliyor:** kod ve testler hazır, ama ilgili API anahtarı panele henüz girilmedi. Bugün panel veritabanında 8 entegrasyonun hepsi "yapılandırılmadı" durumunda ve hiç API kullanım kaydı yok. DataForSEO, Google ve OpenAI verisiyle çalışan her ekran bu gruptadır.

Panel canlıya alınmadı. Kurulum adımları `docs/DEPLOY.md`'de.

---

## 1. Tamamlanan modüller

| Menü | İçerik | Durum |
|---|---|---|
| Genel Bakış | Metrikler, uyarılar, kurulum adımları, önemli sıralama değişimleri, AI özeti, haftanın görevleri | Hazır, gerçek veri bekliyor |
| Raporlar | Haftalık ve aylık rapor (HTML, e-posta, PDF, **Excel**, **CSV**), genel değerlendirme, arşiv | Hazır, gerçek veri bekliyor |
| Görevler | Kaynaktan (tarama, kontroller, öneriler) açılan görevler, yeniden taramayla kapanış, CSV | Çalışıyor (tarama verisiyle) |
| Sayfalar & İndeksleme | URL envanteri (569 sayfa), sayfa türü, durum zinciri, sayfa detayı, CSV | Çalışıyor (envanter); indeks ve GSC kısmı anahtar bekliyor |
| Anahtar Kelimeler | DataForSEO sıralaması (organik + harita, mobil/masaüstü, en fazla 8 ek konum), kelime × rakip sırası, GSC ve Bing sekmeleri, CSV | Hazır, gerçek veri bekliyor |
| Teknik SEO | Kendi tarayıcımız: indekslenebilirlik, canonical, robots, yönlendirme, kırık bağlantı, başlık/meta, iç bağlantı haritası, kopya/benzer içerik; CSV | Çalışıyor |
| Rakipler & Backlinkler | Referans alan adları, anchor, yeni/kayıp, rakip boşluğu, Labs kelime fırsatları, organik rakip keşfi; CSV | Hazır, gerçek veri bekliyor |
| AI Görünürlüğü | 4 model, soru seti (OpenAI ile üretim), marka ve rakip anılması, kaynak URL'ler, LLM Mentions pilotu | Hazır, gerçek veri bekliyor |
| Yerel SEO & İtibar | Harita sıralaması, işletme profili ve yorumlar, web'de anılmalar (Content Analysis), Apple/Bing Places/Yandex elle takip listesi | Elle liste çalışıyor; diğerleri anahtar bekliyor |
| İçerik & Bağlantılar | Rehberler (1–131), takvim (132–167, CSV içe aktarım), ürün grupları, yerel sayfalar, dış yayınlar (haftalık ücretsiz bağlantı kontrolü), güncelleme fırsatları, 5 tüketici yaklaşımı | Çalışıyor (envanter + dış yayın kontrolü); GSC'ye dayalı kısımlar anahtar bekliyor |
| DataForSEO · 12 API | 12 aile, 46 uç; etkin/pasif anahtarı, son kullanım, bu ay maliyet | Çalışıyor (katalog ve kapı); hesap doğrulaması anahtar bekliyor |
| Veri Kaynakları | Search Console, Analytics, Bing, PageSpeed/CrUX sekmeleri; GA4 dönüşüm olayı seçimi | Hazır, gerçek veri bekliyor |
| API Control Center | Bağlantılar, Bütçe & Maliyet, Görevler, Hata & Denetim (§5) | Çalışıyor |
| Ayarlar | Kullanıcılar ve roller, Hesabım (2FA, anahtar yenileme, oturumlar), ölçüm, uyarılar, entegrasyonlar | Çalışıyor |

## 2. Arka ucu eksik ya da sınırlı ekranlar

Panelde verisi olmayan sahte ekran yok. Bağlı olmayan kaynak, boş tablo yerine neyin eksik olduğunu yazar. Sınırlı kalan yerler:

| Yer | Sınır | Neden |
|---|---|---|
| DataForSEO kataloğu | 46 ucun 12'si panelde kullanılıyor; diğerleri katalogda tanımlı ama "panelde kullanılmıyor" (ücretli çağrı reddedilir) | İhtiyaç olunca tek tek bağlanır (§4) |
| Domain Analytics, Merchant, App Data | Ekranı yok, katalogda pasif | P2/P3; Merchant ve App Data müşteri kararıyla kapalı |
| Bing AI Performance | Yalnız CSV içe aktarımı | Bing'in API'si yok |
| Google Business Profile | İşletme verisi DataForSEO Business Data'dan | GBP API onay gerektiriyor |
| Apple / Bing Places / Yandex kayıtları | Elle takip listesi | API yok, ekranda öyle etiketli |
| Test ortamı (sandbox) | Sandbox verisi kayıt düzeyinde işaretlenmiyor | Sandbox yalnız ayrı (test) veritabanıyla kullanılmalı |
| Google OAuth kapsamları | Bağlantılar satırında mülk ve "salt okuma" yazıyor, kapsam listesi yok | Hizmet hesabı salt okur yetkiyle bağlanıyor |
| Doğrulama bekleyen DataForSEO işi | Sağlayıcıdan otomatik durum sorgusu yok | Karar yöneticide: "ücret alınmış, kapat" ya da onaylı yeniden kuyruğa alma |

## 3. Gerçek veriyle çalışan bağlantılar

| Kaynak | Bugün | Doğrulama yolu |
|---|---|---|
| Bifire sitesi (envanter) | Veritabanında 569 sayfa; son kontrol 5 Aralık. Sitedeki SEO dışa aktarım ucu Bifire sitesinin `feature/seo-export` dalında, sitenin canlısına alınmadı | Ayarlar › Entegrasyonlar › Site › Bağlantıyı test et |
| Kendi tarayıcımız | Bifire sayfalarını tarıyor, ücretsiz | Teknik SEO ekranı |
| Dış yayın kontrolü | Ücretsiz; yayın sayfasına haftada bir istek | İçerik & Bağlantılar › Dış yayınlar |
| DataForSEO | Anahtar girilmedi | Bağlantıyı test et (ücretsiz `appendix/user_data`) |
| Google Search Console, GA4 | Hizmet hesabı anahtarı girilmedi | Bağlantıyı test et (mülk listesi / temel etkinlik listesi, ücretsiz) |
| PageSpeed / CrUX | Anahtar girilmedi | Bağlantıyı test et (ana sayfa mobil ölçümü, ücretsiz) |
| Bing Webmaster | Anahtar girilmedi | Bağlantıyı test et (ücretsiz) |
| OpenAI | Anahtar girilmedi | Bağlantıyı test et (model doğrulama) |
| SMTP (e-posta) | Panelde yapılandırılmadı | Ayarlar › Entegrasyonlar › Test e-postası |

CRM bağlantısı kapsamdan çıkarıldı (10 Aralık). Panel hiçbir dış sisteme yazmaz; tek yazdığı yer kendi veritabanıdır.

## 4. Planlananlar

- **Faz 5 sonrası:** commit, canlıya alma ve çalışan worker. Faz 5 planındaki adımlar bitti; bunlar kullanıcı onayıyla ayrı yapılacak.
- **Gerçek anahtarlarla kabul (§10, katman B):** anahtarlar panele girildikten sonra yapılacak. Bu testlerde ilk gerçek veriyle görülecekler: GSC cihaz/ülke kırılımı, GA4 dönüşüm seçimi ve içerik fırsatları.
- **İhtiyaca göre açılacak DataForSEO uçları:** AI Mode, Bing Organic, Google Trends, LLM Scraper, On-Page API (microdata gibi kontroller). Her biri katalogda hazır; açmak için işleyici ve ekran yazılması gerekiyor (§9).
- **Yedek geri yükleme denemesi:** ayrı Neon dalı (`.env.restore`) açılınca `docs/BACKUP.md`'deki adımlarla yapılacak.

## 5. API Control Center mimarisi

```
Zamanlayıcı (schedules) ──► İş kuyruğu (jobs) ──► Worker (ayrı süreç)
                                                   │
                         bakiye kapısı ◄──────────┤ ücretli iş mi?
                         bütçe + tazelik ◄────────┤ reserveBudget (api_reservations)
                         uç kapısı ◄──────────────┤ dataForSeoClient → call() (ağdan önce)
                                                   ▼
                                    Sağlayıcı ──► ApiUsage (aile + uç + tutar)
```

- **İş kuyruğu:** veritabanı tabanlı. Satır kilidi `FOR UPDATE SKIP LOCKED` ile alınır; iki worker aynı işi alamaz.
  - Hata alan iş üstel geri çekilmeyle (1 dk'dan 2 saate kadar) yeniden denenir.
  - Deneme hakkı dolunca iş `DEAD_LETTER` olur. 30 dakika tazelenmeyen kilit ise çökmüş iş sayılır.
  - Durumlar: bekliyor, çalışıyor, tekrar denenecek, başarılı, başarısız, atlandı, **doğrulama bekliyor**.
- **Ücretli işte üç kapı:**
  1. **Bakiye kapısı:** bakiye bilinmiyorsa ya da eşiğin altındaysa iş atlanır.
  2. **Bütçe kapısı:** aylık genel ve aile tavanına göre karar verilir. Süren işlere ayrılmış tutar da hesaba katılır. Zamanlanmış işlerde aynı sorgu, tazelik süresi içindeyse yeniden ödenmez.
  3. **Uç kapısı:** pasif aile, pasif uç ya da katalogda olmayan yol için ağ isteği hiç yapılmaz.
- **Tekrar ödeme koruması:** ücretli POST isteği yanıtsız kalırsa (zaman aşımı ya da ağ hatası) ücret alınmış olabilir. İş kendiliğinden tekrar denenmez, "doğrulama bekliyor" olur.
- **Bağlantılar sekmesi:** kaynak başına durum (aktif/pasif/hata/yetki sorunu/yapılandırılmadı), son başarılı çekim, son sorgu, sonraki çalışma, dönem kayıt sayısı, erişim kapsamı, ortam.
- **Bütçe & Maliyet sekmesi:** aylık genel ve 12 aile tavanı; %70/80/90/100 uyarısı; günlük toplam; tahmini, gerçekleşen ve bakiye düşüşü yan yana (mutabakat).
- **Görevler sekmesi:** 21 zamanlayıcı ve iş listesi. Elle çalıştırmada tahmini tutar ve kalan bütçe gösterilir, onay istenir.
- **Hata & Denetim sekmesi:** başarısız çağrılar, hata veren/atlanan/doğrulama bekleyen işler ve denetim kaydı; kaynağa, işleme ve kişiye göre süzülür.

## 6. Veri saklama, zamanlama, hata ve bütçe

**Zamanlama** (İstanbul saati, `scripts/seed.ts`; Ücretli = DataForSEO ya da OpenAI):

| Sıklık | İşler |
|---|---|
| Her gün | 03:30 bakım/temizlik · 06:00 site envanteri, DataForSEO bakiye kontrolü · 06:15 kritik kontroller · 07:00 GSC · 07:10 GA4 · 07:30 URL Denetimi · 07:45 Bing |
| Pazar | 02:00 tam site taraması · 03:00 sıralama ölçümü (ücretli) · 04:00 AI görünürlüğü (ücretli) · 05:00 PageSpeed, backlink (ücretli) · 06:00 işletme profilleri ve yorumlar (ücretli) |
| Pazartesi | 06:30 dış yayın kontrolü · 08:00 haftalık rapor |
| Ayın 1'i | 07:00 web'de anılmalar (ücretli) · 09:00 aylık rapor |
| Ayın 2–4'ü | 2'si arama hacmi · 3'ü bağlantı fırsatları · 4'ü Labs kelime fırsatları (hepsi 03:00, ücretli) |

Worker uzun süre kapalı kalırsa kaçırılan çalıştırmalar birikmez: tek iş açılır, sonraki zaman "şimdi"den hesaplanır.

**Veri saklama:**
- Ölçüm verisi silinmez. Eğilim ve rapor için tutulur.
- Raporlar üretildikleri anki halleriyle dondurulur; eski raporlar kendi düzenleriyle açılır.
- Veritabanında yalnız ekleme yapılır: tablo ya da sütun silinmez. Örnek: CRM tablosu boş bırakıldı.
- Günlük bakım işi şunları siler:
  - süresi dolmuş ya da kapatılmış oturumlar (7 gün sonra);
  - kullanılmış/süresi dolmuş giriş bağlantıları (30 gün sonra);
  - eski oran sınırı kayıtları;
  - başarılı ve atlanan iş kayıtları (90 gün sonra). Hatalı işler inceleme için kalır.
- Yedekleme: `docs/BACKUP.md`. Neon'un zaman noktasına dönüş özelliği (önerilen pencere en az 7 gün) ve sunucuda günlük `pg_dump` (14 günlük + 8 haftalık). Şifreli anahtarlar `DATA_ENCRYPTION_KEY` olmadan geri yüklenemez.

**Hata:**
- Sağlayıcı hataları kodlarına göre açık Türkçe mesaja çevrilir: kimlik, hız sınırı, bakiye, beklenmeyen yanıt.
- Yetki hatası ayrı durum olarak gösterilir.
- Hata metni rapora girmez. Raporun "Veri kaynakları" tablosu kaynak başına bağlı değil / veri yok / API hatası / sıfır / veri var ayrımını yapar.

**Bütçe:** §5'teki kapılar. Varsayılan değerler:
- aylık tavan 0 (sınırsız; yönetici belirler);
- bakiye uyarısı 10 USD;
- ücretli işleri durdurma eşiği 2 USD;
- tek çalıştırma üst sınırı 3 USD.

Tazelik süreleri: SERP, backlink, işletme ve yorum 6 gün; Labs ve hacim 25 gün.

## 7. Güvenlik

Ayrıntı `docs/SECURITY_AUDIT.md`'de.

- **Kimlik:**
  - Şifreler argon2id ile saklanır; en az 12 karakter.
  - Oturum 12 saat kayan, en fazla 7 gün; çerez httpOnly.
  - Hatalı denemede hesap kilitlenir; oran sınırları uygulanır.
- **2FA:**
  - TOTP; anahtar şifreli saklanır.
  - Kod tek kullanımlık: aynı kod ikinci kez kabul edilmez (Faz 5 Adım 7).
  - Hesabım › **Anahtarı yenile**: yeni anahtar onaylanınca eskisi çalışmaz, diğer oturumlar kapanır.
  - `APP_ENV=production` iken yöneticiye zorunlu: 2FA'sız yönetici yalnız Hesabım'a girer, yönetici işlemleri reddedilir.
- **Yetki:**
  - Roller yönetici ve salt okur.
  - Her yönetici sunucu eylemi `assertAdmin` ile başlar. Bunu kabul testi kaynak taramasıyla doğrular; korumasız yeni eylem eklenirse test düşer.
  - Çalışma anında salt okur kullanıcıyla 76 eylemin 76'sı reddedildi.
  - Dışa aktarım ve rapor dosyası rotaları oturum ister.
  - Yönetici sayfaları yetkiyi sayfanın kendisinde de denetler. Yalnız düzende yapılan kontrol yetmez, çünkü Next düzeni ve sayfayı paralel çizer. Kabul testinde API Control Center'da bu açık bulundu ve kapatıldı (`docs/SECURITY_AUDIT.md` D6).
- **Anahtarlar:**
  - AES-256-GCM ile şifreli saklanır; yalnız sunucuda.
  - Arayüzde yalnız son 4 karakter görünür. İstemci paketinde anahtar olmadığı denetlendi.
- **Dışa aktarım:** CSV hücrelerinde formül enjeksiyonu koruması var. Excel'de "=…" ile başlayan metin formül olarak çalışmaz.
- **Dış istekler:** dış yayın kontrolü yalnız http(s) ile çalışır. Yerel/özel IP adreslerine istek atmaz (her yönlendirmede DNS yeniden çözülür). 3 MB ve 20 sn sınırı vardır.
- **Kullanıcıya kalan işler:**
  - ekran görüntüsünde paylaşılmış 2FA anahtarını **Anahtarı yenile** ile yenilemek;
  - canlıda `APP_ENV=production` ayarını kontrol etmek.

## 8. Öncelikler

1. **Anahtarları panele girmek:** DataForSEO, Google hizmet hesabı (GSC + GA4), PageSpeed, Bing, OpenAI, SMTP. Ardından her birinde "Bağlantıyı test et" (ücretsiz).
2. **Bütçe tavanlarını belirlemek:** API Control Center › Bütçe. Varsayılan sınırsızdır; bakiye eşikleri yine de korur.
3. **Kabul testleri katman B** (§10): önce ücretsizler, sonra onaylı en küçük ücretli çağrı.
4. **Kendi 2FA anahtarınızı yenilemek.**
5. **Commit ve canlıya alma:** `docs/DEPLOY.md`. Gerekenler: `APP_ENV=production`, worker'ın ayrı süreç olarak çalışması, `migrate deploy` + `db:seed`.
6. **Yedek geri yükleme denemesi.**

## 9. Ek iş ve maliyet etkisi

**API maliyeti** (DataForSEO birim fiyatları koddaki tahminler; gerçek tutar her yanıttan okunup kaydedilir):

| İş | Birim | Sıklık |
|---|---|---|
| Sıralama (organik) | standart kuyrukta görev başı ~0,0006 USD (ilk 100 sonuç) | Haftalık; kelime × cihaz × konum |
| Sıralama (harita) | görev başı ~0,0006 USD | Haftalık; kelime × konum |
| AI görünürlüğü | çağrı başı ~0,02 USD (model ve uzunluğa göre değişir) | Haftalık; soru × 4 model |
| Backlink | istek başı ~0,024 USD + satır başı ~0,000036 USD | Haftalık (Bifire + 5 rakip), aylık boşluk |
| Labs | görev başı ~0,012 USD + öğe başı ~0,00012 USD | Aylık |
| Arama hacmi | görev başı ~0,075 USD | Aylık |
| İşletme profili | sorgu başı ~0,0054 USD; yorumlar 10'da ~0,00075 USD | Haftalık |
| LLM Mentions pilotu | görev ~0,1 USD + satır ~0,001 USD | Elle |

Örnek: 50 kelime, ana konum, mobil + masaüstü + harita = 150 görev ≈ 0,09 USD/hafta. Her ek konum, organik ve harita görevlerini kelime sayısı kadar artırır. Ayarlar'da konum başına ve toplam tahmin gösterilir.

**Ek iş:**
- Yeni DataForSEO ucunu açmak, uç başına işleyici + ekran + test ister. Yaklaşık 0,5–2 gün; Domain Analytics gibi yeni bir ekran ise daha uzun sürer.
- Sandbox verisinin kayıt düzeyinde işaretlenmesi yaklaşık 1 gün sürer (bugün ayrı veritabanıyla çözülüyor).
- Doğrulama bekleyen işler için sağlayıcıdan otomatik durum sorgusu yaklaşık 1 gün sürer.

## 10. Kabul testleri

### Katman A — anahtarsız, ücretsiz, otomatik (11 Aralık 2026'da çalıştırıldı)

**`npm run kabul`** (`scripts/kabul.ts`):
- Gerçek veritabanında geçici bir "QA Kabul" projesi açar ve testleri gerçek servis koduyla çalıştırır.
- Ağ isteği engellidir; istek denenirse test kalır.
- Bitince projeyi siler. Ana projeye dokunmaz. Sonuç: **9/9 geçti.**

| No | Test | Sonuç |
|---|---|---|
| K1 | Bütçe: aile tavanı 0,5 USD iken 0,6 USD'lik iş; aylık tavan 1 USD iken 1,2 USD'lik iş | İkisi de reddedildi |
| K2 | Bütçe: 0,4 USD ayrılmışken ikinci 0,4 USD (toplam > 0,5) | Reddedildi |
| K3 | Tekrar ödeme: aynı sorgu tazelik süresinde zamanlanmış işte | Reddedildi; elle başlatma ve farklı girdi geçti |
| K4 | Pasif uç: harita pasif, aile pasif | Ücretli çağrı reddedildi, 0 istek; ödenmiş görevin sonucunu alma (ücretsiz) geçti |
| K5 | Zaman aşımı: ücretli POST yanıtsız | İş `VERIFY_PENDING`, yeniden kuyruğa girmedi; ücretsiz GET hatası belirsiz sayılmadı |
| K6 | Bakiye kapısı: bakiye bilinmiyor | Ücretli iş atlandı, işleyici çalışmadı |
| K7 | Kaynak etiketi: bağlantısız proje | 8 kaynağın hepsi "Bağlı değil" |
| K8 | Ağ | 0 istek |
| T | Temizlik | Geçici proje silindi |

**Birim testleri** (`npm test`, 299 test; ilgili dosyalar):
- `tests/acceptance.test.ts`:
  - her yönetici sunucu eylemi korunuyor (istisnalar gerekçeli: kişisel 2FA/oturum eylemleri ve giriş akışı);
  - rapor ve dışa aktarım rotaları oturum istiyor;
  - yönetici düzeni altındaki her sayfa kendi `requireAdmin`'ini çağırıyor;
  - hiçbir rota kendine yönlenmiyor;
  - takvim şablonu içe aktarıcıyla hatasız okunuyor.
- `tests/mfa.test.ts`: 2FA zorunluluğu, kodun tek kullanımı, yenilemeden sonra eski anahtarın reddi.
- Diğerleri:
  - `tests/budget.test.ts` (bütçe kararı, eşikler, parmak izi, belirsiz ödeme);
  - `tests/dataforseo-catalog.test.ts` (uç kapısı ağdan önce);
  - `tests/reports-export.test.ts` (veri durumu ayrımı, Excel/CSV).

Kabul testleri sırasında bulunan ve düzeltilen iki hata (ikisi de artık testle korunuyor):

- **Takvim şablonu:** `/icerik/takvim/sablon` kendine yönleniyordu; CSV şablonu Adım 4'teki taşımadan beri inmiyordu. Şablon geri kondu, yaklaşım sütunu da eklendi.
- **API Control Center yetkisi:** salt okur kullanıcı `/yetkisiz`'e yönlenirken yanıt gövdesinde sayfa içeriği de geliyordu (bütçe, bağlantı durumu; anahtar yok). Her sayfa artık kendi yetki kontrolünü yapıyor. Salt okur oturumla yeniden denendi: içerik gelmiyor. Panel canlıda olmadığı için dışarı sızıntı olmadı.

### Katman B — gerçek anahtarlarla (anahtarlar girildikten sonra)

Ücretsiz olanlar sırayla:

1. **Bağlantı:** her entegrasyonda "Bağlantıyı test et".
   - Beklenen: API Control Center › Bağlantılar'da durum "aktif", son kontrol zamanı dolu.
   - Yanlış anahtarla "yetki sorunu" görünmeli.
2. **Kaynak etiketi:** GSC ve GA4 bağlandıktan sonraki ilk günlük çekimden sonra Veri Kaynakları ekranında veri, kaynak ve ölçüm tarihi rozeti görünmeli.
   - "Şimdi üret" ile üretilen haftalık raporun "Veri kaynakları" tablosunda bu kaynaklar "Veri var" olmalı.
3. **Bütçe limiti:** Bütçe'de SERP aile tavanı 0,01 USD yapılır, Görevler › Sıralama ölçümü › Şimdi çalıştır.
   - Beklenen: tahmini tutar gösterilir ve iş reddedilir. Ücret alınmaz.
4. **Pasif uç:** DataForSEO › SERP › Google Maps pasif yapılır, sıralama ölçümü elle başlatılır.
   - Beklenen: harita görevleri açılmaz, organik açılır. Ardından uç yeniden açılır.
5. **Yetki:** salt okur kullanıcıyla API Control Center ve Ayarlar işlemleri denenir; erişim reddedilmeli.
6. **2FA:** Hesabım › Anahtarı yenile; eski anahtarla giriş reddedilmeli.

Ücretli olan, **yalnız kullanıcı onayından sonra**:

7. **En küçük gerçek ölçüm:** 1 kelime × 1 cihaz × ana konum sıralama ölçümü (~0,0006 USD).
   - Beklenen: `ApiUsage` kaydı aile "SERP API" ve doğru uçla görünür.
   - Mutabakat kartında tahmini ve gerçekleşen tutar yan yana görünür; aynı sorgu 6 gün içinde zamanlanmış işte yeniden ödenmez.
8. **Zaman aşımı:** gerçek ortamda benzetilmez. Katman A'da sahte zaman aşımıyla doğrulandı (K5).
