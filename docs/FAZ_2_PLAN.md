# Faz 2 — Kelimeler, rakipler, görevler · Uygulama Planı

> Sürüm 1.0 · 6 Aralık 2026 · Durum: **onay bekliyor**
> Üst belge: `docs/PROJECT_PLAN.md` §4–§7, §11. Faz 1b kodu tamamlandı (envanter, tarama, Google, haftalık rapor, kurulum kiti).

## 1. Hedef

Fazın sonunda panel, sizin girdiğiniz kelimelerde Bifire'nin ve rakiplerin Google sırasını her hafta ölçer.
Bulgular görev olarak takip edilir ve yeniden taramayla doğrulanır. Her ayın 1'inde aylık rapor gelir.
Bu fazda ilk kez **ücretli** veri kaynağı (DataForSEO) kullanılır. Her çağrının gerçek maliyeti kaydedilir.

**Kabul ölçütleri (PROJECT_PLAN §11, ölçülebilir hale getirildi):**

| # | Ölçüt | Nasıl doğrulanır |
|---|---|---|
| K1 | Panelden eklenen kelime bir sonraki çalıştırmada ölçülür | Kelime eklenir, "şimdi ölç" ya da pazar çalıştırması sonrası kelime detayında sıra görünür |
| K2 | 5 kelimenin sırası elle yapılan aramayla tutarlı | Gizli pencerede, Türkiye konumunda 5 kelime aranır. Organikte ±2 sıra tolerans (kişiselleştirme ve ölçüm saati farkı) |
| K3 | Maliyet kaydı DataForSEO panosuyla eşleşir | Aynı gün için panel toplamı ile DataForSEO "Usage" ekranı, kuruşu kuruşuna (6 ondalık) |
| K4 | Görev döngüsü çalışır | Tarama sorunundan açılan görev, sorun düzelince sonraki taramada kendiliğinden "Doğrulandı" olur |
| K5 | İlk aylık rapor (e-posta + PDF) üretilir ve arşivde değişmeden durur | Haftalık rapordaki dondurma kuralı aynen geçerli |

## 2. Maliyet tahmini (DataForSEO, Aralık 2026 fiyatları)

Kaynak: DataForSEO fiyat sayfaları. Fiyat konuma, dile ve cihaza göre değişmez.

| Çağrı | Kuyruk | Birim fiyat |
|---|---|---|
| Google Organik, ilk sayfa (ilk 10 sonuç) | Standart (≈ 5–45 dk) | 0,0006 USD |
| Google Organik, her ek 100 sonuç | Standart | 0,00045 USD |
| Google Maps, 100 sonuca kadar (masaüstü) | Standart | 0,0006 USD |
| Aynı çağrılar "canlı" (anında, ~6 sn) | Live | ≈ 3,3 kat |
| Arama hacmi (Google Ads), 1.000 kelimeye kadar tek görev | Standart | ≈ 0,05–0,075 USD (ilk çağrıda doğrulanacak) |

**Önerilen ölçüm** (kelime başına, haftalık): organik ilk 100 × mobil + masaüstü, Maps İstanbul × masaüstü.
= 2 × (0,0006 + 0,00045) + 0,0006 = **≈ 0,0027 USD / kelime / hafta**

| Aktif kelime | Haftalık | Aylık (4,3 hafta) | 50 USD ile |
|---|---|---|---|
| 50 | 0,14 USD | 0,58 USD | ~7 yıl |
| 150 | 0,41 USD | 1,74 USD | ~2 yıl |
| 300 | 0,81 USD | 3,48 USD | ~14 ay |

Rakipler için ayrı ücret yoktur: rakiplerin sırası aynı arama sonucundan okunur.
Faz 3'teki AI görünürlüğü ve backlink modülleri bakiyeyi daha hızlı tüketecek; bu tablo yalnız Faz 2 içindir.

## 3. İş paketleri (3 adım, her adım sonunda gösterim)

### Adım 1 — Kelime ve rakip yönetimi + SERP ölçümü (≈ 5 iş günü)

**1.1 Kelime yönetimi** (Anahtar Kelimeler › Kelime listesi; yalnız yönetici düzenler)
- Tek ekleme ve **toplu yapıştırma**: her satıra bir kelime, en fazla 500 satır.
  - Türkçe küçük harfe çevrilir ve boşluklar sadeleştirilir; tekrarlar atlanır. Sonuçta "eklendi / zaten vardı / geçersiz" sayısı gösterilir.
- Alanlar: kelime, **grup** (ör. "şömine", "barbekü", "ilçe"), **hedef URL** (envanterden seçilir), aktif/pasif, not.
- **GSC'den öner:** gösterimi yüksek ama listede olmayan ilk 50 sorgu tek tıkla eklenir.
- Pasife alınan kelimenin geçmişi silinmez, yalnız ölçülmez.
- Aktif kelime üst sınırı ayardan gelir (varsayılan 300). Bakiye tahmini ekleme anında gösterilir: "Bu ekleme haftalık maliyeti ≈ 0,05 USD artırır".

**1.2 Rakip yönetimi** (Rakipler & Bağlantılar › Rakip listesi)
- Alan adı (www ve alt alan adları aynı rakip sayılır), görünen ad, aktif/pasif.
- Maps eşleşmesi için isteğe bağlı **işletme adı**: Maps sonuçlarında alan adı yoksa ad ile eşleşir.
- **Arama sonuçlarından öner:** ilk ölçümden sonra, kelimelerinizde en sık ilk 10'da çıkan 10 alan adı listelenir. Pazar yerleri (Trendyol, Hepsiburada vb.) ayrı işaretlenir, eklenip eklenmeyeceğine siz karar verirsiniz.

**1.3 DataForSEO SERP istemcisi**
- Uçlar: `serp/google/organic/task_post`, `serp/google/maps/task_post`, `serp/tasks_ready`, `task_get/advanced`. "Şimdi ölç" için `live/advanced`.
- Konum ve dil **Ayarlar › Ölçüm varsayılanları**'ndan gelir: Türkiye (2792), Türkçe, mobil + masaüstü, Maps merkezi İstanbul (enlem/boylam/yakınlaştırma).
- Her yanıt Zod ile doğrulanır. Yanıttaki `cost` her çağrı için `api_usage`'a yazılır (görev kimliği ile birlikte), tahmin değil gerçek tutar.
- Geliştirmede DataForSEO'nun ücretsiz **sandbox** adresi kullanılır (`DATAFORSEO_API_URL`). Gerçek bakiyeye dokunulmaz.

**1.4 Ölçüm işi** (pazar 03:00, ücretli)
- İki aşamalı çalışır, çünkü standart kuyrukta sonuç 5–45 dk sonra hazır olur:
  1. `serp.post`: aktif kelimeler × cihaz için görevleri gönderir, görev kimliklerini saklar.
  2. `serp.collect`: 5 dakikada bir `tasks_ready` (ücretsiz) ile hazır olanları çeker. Tümü bitince ya da 6 saat dolunca çalıştırma kapanır; sonuç gelmeyen görevler "zaman aşımı" olarak işaretlenir.
- **Bütçe kuralları** (PROJECT_PLAN §7, mevcut altyapıya bağlanır):
  - Göndermeden önce tahmini maliyet hesaplanır. Tek çalıştırma üst sınırı (varsayılan 3 USD) aşılıyorsa iş çalışmaz ve uyarı açılır.
  - Bakiye 2 USD altındaysa ücretli iş çalışmaz (mevcut kural). 10 USD altında uyarı e-postası (mevcut kural).
  - "Şimdi ölç" (tek kelime ya da seçili kelimeler) önce tahmini maliyeti gösterir, onaydan sonra canlı kuyrukla çalışır.
- Saklanan sonuç (kelime × tür × cihaz × tarih):
  - Bifire'nin sırası (organik ve tüm sonuçlar içindeki mutlak sıra), sıralanan URL, sonuç türü.
  - Her aktif rakibin sırası ve URL'si.
  - İlk 20 sonucun özeti (alan adı, URL, başlık, tür) ve sayfada görülen özellikler (yerel paket, "Diğer kullanıcılar şunları da sordu", görsel, video, AI Genel Bakış).
  - Ham yanıt saklanmaz (yer kaplar); yalnız bu özet.

**1.5 Sıralama ekranları**
- **Sıralama matrisi** (Anahtar Kelimeler): kelime × (mobil, masaüstü, Maps) son sıra, önceki haftaya göre değişim, en iyi rakip.
  - Grup, hedef URL ve "ilk 3 / 4–10 / 11–20 / 21–100 / yok" filtresi; CSV dışa aktarım.
- **Hedef URL uyuşmazlığı:** sıralanan URL hedef URL'den farklıysa işaretlenir (kanibalizasyon ipucu).
- **Sıralama karşılaştırması** (Rakipler): kelime gruplarında Bifire ve rakiplerin ilk 3 / ilk 10 sayısı ve ortalama sırası; en çok kazandığı/kaybettiği kelimeler.
- **Yerel & İtibar › Harita sıralaması:** Maps sonuçları. İşletme profili açılana kadar Bifire'nin satırı "profil yok" olarak görünür, rakiplerin harita sırası yine ölçülür.
- **Genel Bakış:** "Ortalama sıra" ve "İlk 10'daki kelime" kartları dolar.

### Adım 2 — Detay sayfaları ve görev döngüsü (≈ 4 iş günü)

**2.1 Kelime detayı** (`/anahtar-kelimeler/[id]`)
- Sıra eğrisi: mobil, masaüstü, Maps (haftalık noktalar, en fazla 52 hafta). Seçili rakipler aynı grafikte.
- Son ölçümün ilk 20 sonucu: Bifire ve rakipler renkli, sayfa özellikleri rozet.
- Aynı sorgunun GSC verisi: tıklama, gösterim, ortalama konum (GSC konumu ile DataForSEO sırası yan yana; neden farklı olabileceği kısa notla).
- Hedef URL, sıralanan URL, uyuşmazlık geçmişi. "Şimdi ölç" (maliyet onaylı).

**2.2 URL detayına ekleme** (`/sayfalar/[id]`)
- "Bu sayfanın sıralandığı takip edilen kelimeler" ve "bu sayfayı hedefleyen kelimeler" tabloları.
- Sayfaya bağlı açık görevler.

**2.3 Görevler** (Teknik SEO & Görevler › Görevler)
- Durumlar: **Açık → Uygulandı → Doğrulandı**, ayrıca "Vazgeçildi" (gerekçe zorunlu).
- Görev kaynakları:
  - Tarama sorunu ya da kritik uyarıdan "görev aç" (sorun ve URL bağlı gelir).
  - Haftalık/aylık rapordaki önerilen işten "görev aç".
  - Kelime detayından (ör. "başlığı hedef kelimeye göre düzenle").
  - Elle görev.
- Alanlar: başlık, açıklama, bağlı URL'ler, bağlı kelime, sorumlu (panel kullanıcısı), son tarih, öncelik.
- **Doğrulama kuralı:**
  - Tarama sorununa bağlı görev: "Uygulandı" denince ilgili URL'ler **hemen yeniden taranır** (ücretsiz, yalnız o URL'ler). Sorun kalkmışsa "Doğrulandı" olur; kalkmamışsa görev "Uygulandı"da kalır ve not düşülür. Haftalık tam taramada da aynı kontrol yapılır.
  - Kelimeye bağlı görev: doğrulama otomatik değildir (sıra birçok nedenle değişir). Uygulandıktan sonraki 4 haftalık sıra değişimi görevde gösterilir, "Doğrulandı"yı kullanıcı işaretler.
  - Bağsız görev: elle doğrulanır.
- Her durum değişikliği kim/ne zaman ile görev geçmişine ve işlem kaydına (audit) yazılır.
- Gecikmiş görevler haftalık rapora girer.

### Adım 3 — Aylık rapor ve haftalık rapora sıralama (≈ 3 iş günü)

**3.1 Aylık rapor** (ayın 1'i 09:00, önceki tamamlanmış takvim ayı)
- İçerik:
  - Organik görünürlüğün aylık ve 3 aylık eğilimi (GSC tıklama, gösterim, CTR, ortalama konum).
  - Sayfa türü katkısı (kategori / ürün / rehber / bölge) ve aya göre değişimi.
  - İçerik takviminin gerçekleşme oranı: planlanan, yayınlanan, indekslenen, trafik alan; gecikenler.
  - Sıralama: ilk 3 / ilk 10 kelime sayısı, en çok yükselen ve düşen 5 kelime.
  - Rakip karşılaştırması: gruplara göre ilk 10 sayısı, Bifire'yi geçen rakipler.
  - GA4 organik oturum ve dönüşümler (aylık ve önceki ay).
  - Görevler: açılan, uygulanan, doğrulanan, geciken.
  - Bakiye: ay içindeki harcama, kalan bakiye, kalan tahmini süre.
  - **Gelecek ayın öncelikleri:** kurallardan türetilen en fazla 5 iş (yapay zekâ yazmaz), açık görevlerle birleştirilir.
- Backlink ve AI görünürlüğü bölümleri "Faz 3'te eklenecek" diye görünür, uydurma rakam konmaz.
- Haftalık rapordaki kurallar aynen geçerli: dondurulur, HTML e-posta + PDF eki, panel arşivi, "önizle" ve "şimdi üret".
- Zamanlayıcıya **aylık** tür eklenir (şu an yalnız günlük ve haftalık var).

**3.2 Haftalık rapora sıralama bölümü**
- Önemli sıralama hareketleri (eşik üstü: ilk 10'a giren/çıkan ya da ±5 sıra), Bifire'yi geçen rakipler, açılan ve doğrulanan görevler, bakiye satırı.
- Şu an "Faz 2'de eklenecek" yazan bölüm gerçek veriyle dolar. Rapor sürüm numarası artar; eski raporlar eski görünümüyle açılmaya devam eder.

**3.3 Aylık arama hacmi** (ayın 2'si, ücretli, isteğe bağlı — bkz. §6 soru 3)
- Aktif kelimelerin Google Ads arama hacmi (Türkiye), tek görevde. Matriste ve kelime detayında "aylık hacim" sütunu.

**Uygulama durumu (6 Aralık 2026): kod bitti, tarayıcı QA'sı bekliyor.**
- Haftalık rapor sürüm 2: sıralama, görevler ve bakiye bölümleri; iki yeni öneri kuralı (geciken görev, ilk 10'dan düşen kelime). Sürüm 1 raporlar ek bölümsüz, eski düzenle açılır.
- Aylık rapor: `src/lib/reports/monthly.ts` (tip, dönem, bölümler), `src/lib/services/report-monthly.ts` (veri). Aynı bölümler hem e-posta/panel HTML'ine hem PDF'e çizilir (`doc.ts`, `doc-html.ts`, `doc-pdf.tsx`).
- Panel: arşivde tür rozeti, "Haftalığı/Aylığı önizle", "Haftalığı/Aylığı şimdi üret"; aylık raporun önceliklerinden görev açılabilir.
- Zamanlayıcılar eklendi (seed çalıştırıldı): `report-monthly` ayın 1'i 09:00, `keywords-volume` ayın 2'si 03:00 (ücretli).
- Arama hacmi canlı uçtan alınır (`google_ads/search_volume/live`, görev başı ≈ 0,075 USD; standart kuyruk ≈ 0,05 USD). Ayda bir çağrı olduğu için fark ihmal edilebilir; sonuç beklemesi yok.
- PDF alt bilgisi: sayfa numarası kaldırıldı. @react-pdf 4.9'da `render` ile yazılan metin çizilmiyor ve aynı kutudaki diğer metni de götürüyordu (Adım 1'den beri haftalık PDF'te alt bilgi hiç görünmüyordu). Artık her sayfada sabit alt bilgi var.
- Doğrulama: 121 birim testi, tsc, eslint, `next build` temiz; gerçek veriyle iki rapor üretilip PDF'leri incelendi; aylık rapor kaydet→oku→sil denendi (iz kalmadı).

## 4. Veri modeli eklemeleri (tek migration, Adım 1 başında)

| Tablo | Amaç |
|---|---|
| `KeywordGroup` | Kelime grupları |
| `Keyword` | Kelime, normal hali (tekil), grup, hedef sayfa, aktif, kaynak (elle / toplu / GSC önerisi) |
| `Competitor` | Alan adı, görünen ad, Maps işletme adı, aktif |
| `SerpRun` | Bir ölçüm çalıştırması: tetik (zamanlı / elle), tahmini ve gerçek maliyet, durum |
| `SerpTask` | DataForSEO görevi: kelime × tür × cihaz, sağlayıcı görev kimliği, durum, maliyet |
| `RankObservation` | Kelime × tür × cihaz × tarih × (Bifire ya da rakip): sıra, mutlak sıra, URL |
| `SerpSnapshot` | Ölçüm başına ilk 20 sonuç özeti ve SERP özellikleri (JSON) |
| `KeywordVolume` | Kelime × ay arama hacmi (§3.3 onaylanırsa) |
| `Task`, `TaskEvent` | Görev ve durum geçmişi; tarama sorunu, uyarı, sayfa ve kelimeye bağlantılar |

Mevcut tablolara eklemeler: `ReportKind` += `MONTHLY`; `ScheduleKind` += `MONTHLY` (ayın günü alanıyla).
Migration önceki fazlardaki gibi `migrate diff` ile üretilir, önce incelenir, sonra uygulanır. Yalnız ekleyicidir; hiçbir tablo ya da kolon silinmez.

**Yeni zamanlayıcılar** (seed 10 → 13; Adım 1 sonunda 11):

| İş | Ne zaman | Ücret |
|---|---|---|
| `serp.post` | Pazar 03:00 | Ücretli |
| `serp.collect` | Zamanlayıcı değil: `serp.post` gönderimden 5 dk sonrasına kurar, çalıştırma bitene kadar kendini 5 dk sonrasına yeniden kurar (boşta iş kaydı birikmez) | Ücretsiz (`tasks_ready`) — sonuç çekme ücreti gönderimde ödenmiştir |
| `serp.live` | Zamanlayıcı değil: "şimdi ölç" ile kuyruğa girer | Ücretli |
| `report.monthly` | Ayın 1'i 09:00 | Ücretsiz |
| `keywords.volume` | Ayın 2'si 03:00 | Ücretli (§6 soru 3) |

## 5. Kalite ve güvenlik

- DataForSEO yanıtları Zod ile doğrulanır. Sandbox ve sahte sunucuyla testler yazılır: görev gönderme, hazır olmayan görev, zaman aşımı, bakiye hatası, hız sınırı.
- Sıralama ayrıştırması saf fonksiyondur ve kayıtlı örnek yanıtlarla test edilir: www/alt alan adı eşleşmesi, aynı alan adının iki kez çıkması (ilk sıra alınır), Maps'te alan adı yok → işletme adıyla eşleşme.
- Ücretli bir işin tekrar denemesi aynı görevleri **yeniden göndermez**: önce gönderilmiş görev kimlikleri sorgulanır (çift ödeme olmaz).
- Kelime ve rakip formları yönetici yetkisi, hız sınırı ve işlem kaydıyla çalışır. Toplu yapıştırma 500 satır ve 100 karakter/kelime ile sınırlıdır.
- Her adım sonunda tsc, lint, test ve build temiz olur; tarayıcıda uçtan uca QA yapılır. QA verisi "QA" işaretli kayıtlarla yapılır ve kimliğe göre silinir.

## 6. Onayınızı istediğim kararlar

| # | Soru | Önerim |
|---|---|---|
| 1 | Organik ölçüm derinliği | **İlk 100.** İlk 10'la sınırlarsak 11–100 arasındaki ilerleme görünmez; fark kelime başına haftada 0,00045 USD. |
| 2 | Maps cihazı | **Yalnız masaüstü.** DataForSEO mobil Maps'i 20 sonuçta bir faturalandırıyor; masaüstü 100 sonuç tek birim. Harita sırası cihazlar arasında büyük ölçüde aynı. |
| 3 | Aylık arama hacmi | **Evet** (ayda ~0,07 USD). Matriste kelimelerin önemini görmek için gerekli. |
| 4 | Rakip kelime fırsatları (DataForSEO Labs: rakibin sıralandığı ama Bifire'nin olmadığı kelimeler) | **Faz 3'e bırakalım**, backlink karşılaştırmasıyla birlikte. Faz 2 rakipleri yalnız sizin kelimelerinizde karşılaştırır. |

## 7. Sizden gerekenler (sırası geldiğinde)

| Ne | Ne zaman | Not |
|---|---|---|
| §6'daki 4 karar | Başlamadan | Önerilerimle de ilerleyebilirim |
| DataForSEO hesabı + 50 USD | Adım 1 sonu (gerçek ölçüm için) | API kullanıcı adı ve API parolası panelden girilir (hesap parolası değil). Geliştirme sandbox'la yapılır, hesap olmadan da ilerlerim |
| İlk kelime listesi | Adım 1 sonu | Panelden toplu yapıştırma; isterseniz GSC önerileriyle başlarız |
| Rakip listesi | Adım 1 sonu | 3–8 alan adı; ilk ölçümden sonra panel öneri de sunar |
| K2 için 5 kelimenin elle araması | Adım 1 sonu | Birlikte yapabiliriz |
| Yönetici hesabı (panele giriş) | Gösterimden önce | Faz 1b'den beri bekliyor |

## 8. Bu fazda olmayanlar

AI görünürlüğü, backlink profili ve karşılaştırması, rakip kelime fırsatları (Labs), genel analiz raporu, Bing Webmaster (Faz 3); işletme profili ve yorumlar (Faz 4).

## 9. Riskler

| Risk | Önlem |
|---|---|
| Elle arama ile ölçüm farklı çıkar (kişiselleştirme, saat, konum) | K2'de ±2 tolerans; elle arama gizli pencerede ve "Türkiye" konumunda yapılır; ekranda ölçüm tarihi ve konumu yazar |
| Bifire'nin işletme profili yok → Maps'te sıra yok | Bifire satırı "profil yok"; rakiplerin harita sırası yine ölçülür; profil açılınca kendiliğinden dolar |
| Standart kuyrukta sonuçların gecikmesi ya da kaybolması | 6 saat bekleme, sonra zaman aşımı; gönderilmiş görev yeniden ödenmez, sonraki hafta normal devam |
| DataForSEO fiyat değişikliği | Tahmin yalnız onay ekranı için; kayıt her zaman yanıttaki gerçek `cost` ile; iş başı 3 USD üst sınırı |
| Kelime listesi büyür, bakiye beklenenden hızlı biter | Aktif kelime üst sınırı (300), ekleme anında maliyet etkisi, kalan tahmini süre Genel Bakış'ta |
| GSC konumu ile DataForSEO sırası farklıdır | İkisi yan yana, farkın nedeni ekranda kısaca açıklanır (GSC ortalama, DataForSEO tek an ölçümü) |

---

Kaynaklar (fiyatlar, 6 Aralık 2026'da kontrol edildi):
- https://dataforseo.com/apis/serp-api/serp-api-pricing
- https://dataforseo.com/update/organic-serp-api-pricing-changes-now-in-effect
- https://dataforseo.com/pricing/serp/google-maps-serp-api
- https://dataforseo.com/help-center/above-100-results-with-serp-api
- https://docs.dataforseo.com/v3/serp/google/maps/task_post/
