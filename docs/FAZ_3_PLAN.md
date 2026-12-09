# Faz 3 — AI görünürlüğü, backlink, Bing, genel analiz · Uygulama Planı

> Sürüm 1.5 · 6 Aralık 2026 · Durum: **Adım 1–4 kodu tamamlandı (gerçek DataForSEO ve Bing çağrısı ile tarayıcı denemesi bekliyor)**
> Üst belge: `docs/PROJECT_PLAN.md` §11. Faz 2 kodu tamamlandı (kelime/rakip/SERP, görevler, aylık rapor, haftalık rapor v2, arama hacmi). Faz 2 Adım 2–3 tarayıcı testi sizin isteğinizle sonraya bırakıldı.

## 1. Hedef

Fazın sonunda panel şunları yapar:
- Bifire'nin yapay zekâ yanıtlarında (ChatGPT, Claude, Gemini, Perplexity) anılıp anılmadığını ve kaynak gösterilip gösterilmediğini her hafta ölçer.
- Backlink profilini (yeni/kaybedilen bağlantı, referans alan adları) rakiplerle karşılaştırmalı izler.
- Bing verisini çeker. Bing AI Performance raporunu CSV ile içeri alır.
- Kelime fırsatlarını (rakiplerin sıralandığı, Bifire'nin sıralanmadığı kelimeler) listeler.
- İstendiğinde **genel analiz raporu** üretir: önce tahmini maliyeti gösterir, onayınızdan sonra üretir, PDF olarak indirilir.

Haftalık ve aylık raporlardaki "Faz 3'te eklenecek" bölümleri gerçek veriyle dolar.

**Kabul ölçütleri (PROJECT_PLAN §11, ölçülebilir hale getirildi):**

| # | Ölçüt | Nasıl doğrulanır |
|---|---|---|
| K1 | Her AI sonucu tam yanıt metni, model, tarih ve maliyetle saklanır | AI Görünürlüğü › yanıt detayında dört alan da dolu. Maliyet DataForSEO `money_spent` alanıyla aynı (6 ondalık) |
| K2 | Marka ve rakip anılmaları doğru işaretlenir | 10 yanıt elle okunur. Panelin "anıldı / kaynak gösterildi" işaretleri okumayla aynı |
| K3 | Backlink sayıları DataForSEO panosuyla tutarlı | Bifire için referans alan adı ve backlink toplamı, DataForSEO Backlinks Explorer ile aynı gün karşılaştırılır |
| K4 | Bing verisi gelir | Bing bağlantısı "Bağlı", son 7 günün sorgu/sayfa tablosu Bing Webmaster ekranıyla tutarlı |
| K5 | CSV içe aktarma çalışır | Bing AI Performance dışa aktarımı yüklenir. Satır sayısı ve toplamlar dosyayla aynı. Aynı dosya ikinci kez yüklenince tekrar kayıt oluşmaz |
| K6 | Genel analiz maliyet onayıyla üretilir ve PDF iner | "Genel analiz" → tahmini maliyet ekranı → onay → rapor arşivde, PDF iner. Gerçek maliyet tahminin ±%30'u içinde |
| K7 | Haftalık/aylık raporlarda Faz 3 bölümleri gerçek veriyle dolar | Bir sonraki haftalık ve aylık raporda "Faz 3'te eklenecek" notu yok; backlink ve AI bölümleri var |

## 2. Maliyet tahmini (DataForSEO, Aralık 2026 fiyatları)

| Çağrı | Kuyruk | Birim fiyat | Kaynak |
|---|---|---|---|
| LLM Responses (ChatGPT, Claude, Gemini) | Standart (72 saate kadar) | 0,0002 USD + LLM ücreti (görev başına 0,01 USD ön ödeme, kullanılmayan iade) | [1] |
| LLM Responses (dört model, Perplexity yalnız burada) | Canlı (ort. ≤ 120 sn) | 0,0006 USD + LLM ücreti (`money_spent`) | [1] |
| Backlinks, canlı | Canlı | 0,024 USD / istek + 0,000036 USD / satır | [3] |
| AI Keyword Search Volume | Canlı | 0,01 USD / görev + 0,0001 USD / satır | [2] |
| LLM Mentions (isteğe bağlı) | Canlı | 0,1 USD / görev + 0,001 USD / satır | [2] |
| Labs (kelime fırsatları) | Canlı | İlk çağrıda doğrulanacak (fiyat sayfası okunmadı) | — |
| Bing Webmaster API | — | Ücretsiz | [4] |

**LLM ücreti modele ve yanıt uzunluğuna göre değişir.** Web araması açık bir yanıt için tahminim 0,005–0,03 USD. Gerçek değer ilk 20 çağrıda ölçülecek ve bu tablo güncellenecek. O zamana kadar aşağıdaki rakamlar **üst sınır tahminidir**.

**AI görünürlüğü** (haftalık, 4 model, web araması açık, Türkiye):

| Prompt sayısı | Haftalık çağrı | Haftalık (0,005–0,03 USD/çağrı) | Aylık (4,3 hafta) |
|---|---|---|---|
| 20 | 80 | 0,4–2,4 USD | 1,7–10,3 USD |
| 30 | 120 | 0,6–3,6 USD | 2,6–15,5 USD |
| 50 | 200 | 1,0–6,0 USD | 4,3–25,8 USD |

**Backlink** (alan adı başına: özet + yeni/kaybedilen zaman serisi + ilk 100 referans alan adı ≈ 0,075 USD):

| Kapsam | Haftalık | Aylık |
|---|---|---|
| Bifire + 5 rakip, haftalık | 0,45 USD | 1,9 USD |
| Bifire + 5 rakip, aylık | — | 0,45 USD |
| Rakip kesişimi (Bifire'da olmayan kaynaklar), aylık | — | ≈ 0,03 USD |

**Genel analiz raporu** (istendiğinde, tek seferlik): mevcut verinin üzerine taze backlink + kelime fırsatı + AI testi.
Tahmin ≈ 0,5–3 USD. Her seferinde üretim öncesi ekranda kalem kalem gösterilir.

**Önerilen başlangıç** (30 prompt, 4 model, haftalık; backlink haftalık Bifire + 5 rakip): **≈ 5–17 USD/ay**.
Faz 2'nin ölçüm maliyeti (≈ 1,7 USD/ay, 150 kelime) buna eklenir. Bakiye uyarısı ve "çalışma reddi" kuralı Faz 2'deki gibi geçerli.

**Harcama tavanı:** Ayarlardan aylık AI tavanı (varsayılan 15 USD). Tavan aşılacaksa haftalık AI testi çalışmaz, uyarı açılır.

## 3. İş paketleri (4 adım, her adım sonunda gösterim)

### Adım 1 — AI görünürlüğü (≈ 5 iş günü)

**1.1 Prompt seti** (AI Görünürlüğü › Promptlar; yalnız yönetici düzenler)
- Önerilen set: kelime gruplarından ve GSC sorgularından üretilen ~30 Türkçe soru. Örnek: "İstanbul'da şömine yaptırmak için hangi firmalar önerilir?", "Bioetanol şömine güvenli mi, hangi markalar iyi?". Set sizin onayınıza sunulur; siz düzenler, siler, ekler siniz.
- Alanlar: metin (≤ 500 karakter, DataForSEO sınırı), grup, niyet (marka / kategori / bilgi / yerel), aktif/pasif.
- Pasif promptun geçmişi silinmez.

**1.2 Ölçüm**
- Her pazar 04:00 (İstanbul), aktif promptlar × seçilen modeller. Web araması açık, ülke Türkiye.
- Saklanan: tam yanıt metni, model adı ve sürümü, tarih, maliyet, token sayıları, kaynaklar (başlık + URL), arama sorguları (fan-out).
- Yanıt dondurulur, sonradan değişmez (K1).
- Ücretli iş: bakiye kontrolü ve aylık tavan kontrolü yapılır.

**1.3 Analiz** (yapay zekâ kullanmadan, kural tabanlı)
- **Anılma:** yanıt metninde marka adı veya alan adı geçiyor mu (Bifire + her rakip; Türkçe büyük/küçük harf ve ek toleransı).
- **Kaynak gösterilme:** kaynak listesinde Bifire veya rakip alan adı var mı; hangi sayfa.
- **Sıra:** listede kaçıncı anıldı.
- Ekran: model × prompt matrisi (anıldı / kaynak / yok), haftalık trend, rakip payı, "hiçbir modelde anılmadığımız sorular" listesi.
- Önemli değişim (ör. 2 modelde birden anılma kaybı) uyarı ve görev önerisi açar.

**Uygulama durumu (6 Aralık 2026):**
- Veri modeli: `ai_prompts`, `ai_runs`, `ai_answers`, `ai_mentions` (migration `20261206150000_ai_visibility`, yalnız yeni tablolar, panel veritabanına uygulandı).
- Ekranlar: AI Görünürlüğü › Genel bakış (platform oranları, rakip payı, soru × platform matrisi, hiç anılmadığımız sorular, 8 testlik eğilim), Sorular (ekle, toplu ekle, 30 önerilen soru, Search Console'dan soru biçimli sorgular, seçilenleri şimdi sor), yanıt detayı (tam metin, model sürümü, tarih, maliyet, token, kaynaklar, bakılan sonuçlar, alt aramalar), Ayarlar (platform/model, ülke/şehir, marka yazımları, aylık tavan).
- İş: `ai.run`, zamanlayıcı `ai-weekly` her pazar 04:00 (ücretli; bakiye eşiği + aylık tavan kontrolü). Çalıştırma 12 dakikalık dilimlerle ilerler, kalan varsa iş kendini yeniden kuyruğa bırakır. Her çağrıdan önce `postedAt` yazılır: tekrar denemede aynı soru ikinci kez ödenmez.
- Uyarı: önceki testte en az 2 platformda anılan soru bu testte (en az 2 platform yanıtladıysa) hiçbirinde anılmıyorsa `ai_mention_lost` uyarısı açılır; yeniden anılınca kapanır. E-posta günlük uyarı gönderimiyle gider. Günlük kontrol bu uyarılara dokunmaz.
- Elle "şimdi sor" tek seferde en fazla 40 soru × platform (4 platformda 10 soru).
- Doğrulama: 14 yeni birim testi (toplam 135), tsc/eslint/build temiz. Sahte DataForSEO yanıtıyla iki turluk uçtan uca deneme: yanıt + anılma + maliyet kaydı, kısmi çalıştırma (Perplexity hatası, 0,0006 USD ücret kaydı), anılma kaybı uyarısı; QA kayıtları kimlikle silindi (kalan 0).
- **Doğrulanmadı:** gerçek DataForSEO çağrısı (hesap yok). Varsayılan model adları (`gpt-4.1-mini`, `claude-sonnet-4-5`, `gemini-2.5-flash`, `sonar`) ilk gerçek çağrıda doğrulanacak; reddedilirse Ayarlar'dan değişir. Sağlayıcı yanıt alanları belgeden okundu, gerçek yanıtla karşılaştırılacak. Tarayıcıda ekran denemesi yapılmadı.

### Adım 2 — Backlink + rakip karşılaştırması (≈ 4 iş günü)

- Bifire ve aktif rakipler için: toplam backlink, referans alan adı, dofollow oranı, domain rank, spam skoru.
- **Yeni/kaybedilen:** haftalık seri (`timeseries_new_lost_summary`) ve son haftanın yeni/kaybedilen referans alan adları listesi.
- Referans alan adları tablosu (ilk 100, rank sırasıyla), anchor dağılımı (ilk 20).
- **Rakip kesişimi:** en az 2 rakibe bağlantı veren ama Bifire'a vermeyen alan adları (bağlantı fırsatı). Tek tıkla görev açılır.
- Önemli kayıp (ör. rank'ı yüksek bir referans alan adının kaybı) uyarı açar.

**Uygulama durumu (6 Aralık 2026):**
- Veri modeli: `backlink_runs`, `backlink_snapshots`, `backlink_domains` (ilk 100 / yeni / kaybedilen), `backlink_anchors`, `backlink_gaps` (migration `20261206170000_backlinks`, yalnız yeni tablolar, panel veritabanına uygulandı).
- Haftalık çekim (`backlinks.weekly`, pazar 05:00, ücretli): Bifire için özet, 12 haftalık yeni/kayıp serisi, ilk 100 referans alan adı (rank), son 7 günün yeni ve kaybedilen alan adları, ilk 20 anchor (6 istek); takip edilen rakipler için özet + seri (rakip başına 2 istek). Takip edilen rakipler: aktif, pazar yeri olmayan, eklenme sırasıyla ilk 5. Tahmin 5 rakiple ≈ 0,40 USD/hafta (≈ 1,7 USD/ay).
- Aylık bağlantı fırsatı (`backlinks.gap`, ayın 3'ü 03:00): Bifire ve rakiplerin en güçlü 1000 referans alan adı okunur, en az 2 rakibe bağlanıp Bifire'a bağlanmayan ilk 100 alan adı saklanır (≈ 0,36 USD/ay). Plandaki `domain_intersection` yerine bu yol seçildi: "en az 2 rakip" kuralını doğrudan uygular.
- Uyarı: son 7 günde kaybedilen, rank ≥ 200 ve spam skoru ≤ 30 olan alan adı `backlink_lost` uyarısı açar; bir sonraki haftalık çekimde kapanır (bilgi amaçlı). Günlük kontrol bu uyarılara dokunmaz.
- Ekranlar: Rakipler & Bağlantılar sekmeleri — Sıralama karşılaştırması, Backlink (metrikler, rakip karşılaştırması, 12 hafta tablosu, yeni/kaybedilen, ilk 100, anchor), Bağlantı fırsatları (görev aç: `/teknik-seo/gorevler/yeni?firsat=`). Yönetici "Şimdi çek / Şimdi hesapla" (onaylı, tahmini maliyet gösterilir).
- Tekrar deneme ödeme yapmaz: istek atılmış çalıştırma yalnız kapatılır.
- Doğrulama: 9 yeni birim testi (toplam 144), tsc/eslint/build temiz. Sahte yanıtla iki haftalık + bir fırsat çalıştırması: yeni/kayıp süzgeci, uyarı aç/kapat, fırsat kuralı, maliyet kaydı doğru; QA kayıtları (2 QA rakip dahil) kimlikle silindi, kalan 0.
- **Doğrulanmadı:** gerçek DataForSEO çağrısı; `order_by: lost_date,desc` ve `first_seen,desc` sıralamalarının kabul edildiği (belgede örnek yok). Reddedilirse ilgili adım "kısmen" olur, diğerleri sürer. Tarayıcıda ekran denemesi yapılmadı.

### Adım 3 — Bing + CSV içe aktarma + kelime fırsatları (≈ 4 iş günü)

**3.1 Bing Webmaster API** (Ayarlar › Bağlantılar › Bing)
- API anahtarı şifreli saklanır (Faz 1'deki Secret yapısı). Yalnız JSON uç noktası kullanılır; SOAP/POX 31 Ağustos 2026'da kapandı [4][5].
- Günlük çekim: sorgu istatistikleri, sayfa istatistikleri, sıralama ve trafik özeti, bağlantı sayıları, tarama sorunları.
- Ekranlar: Search Console ekranlarının Bing karşılığı (ayrı sekme). Bing bağlı değilse "bağlı değil" yazar, rakam üretilmez.

**3.2 CSV içe aktarma**
- **Bing AI Performance:** Copilot ve Bing AI yanıtlarında Bifire'ın kaynak gösterildiği sorgular ve sayfalar. Resmî API yok, yalnız dışa aktarma var [6][7]. Sütun yapısı sizin ilk dışa aktarımınızla doğrulanacak.
- **Google Search Console AI:** Ayrı bir AI dışa aktarımı olduğu doğrulanamadı. Siz bir dosya gösterirseniz eklenir; yoksa kapsam dışı.
- Kurallar: dosya başına özet ("eklendi / zaten vardı / hatalı satır"), aynı satır ikinci kez eklenmez (K5), veri "örneklem" notuyla gösterilir.

**3.3 Kelime fırsatları (Labs)**
- Rakiplerin ilk 20'de olduğu, Bifire'ın ilk 100'de olmadığı kelimeler; arama hacmi ve zorlukla.
- Aylık çalışır. Listeden tek tıkla kelime listesine veya içerik planına eklenir.

**Uygulama durumu (6 Aralık 2026):**
- Veri modeli: `bing_query_stats`, `bing_page_stats`, `bing_traffic_days`, `bing_crawl_issues`, `ai_citation_imports`, `ai_citation_rows`, `labs_runs`, `keyword_opportunities`; `KeywordSource` listesine `LABS` eklendi (migration `20261206190000_bing_imports_labs`, yalnız ekleme, panel veritabanına uygulandı).
- **Bing:** Ayarlar › Entegrasyonlar'da anahtar girilip "Bağlantıyı test et" denince `GetUserSites` ile Bifire'ın Bing'de doğrulanmış adresi bulunur ve ilk çekim sıraya alınır. Günlük çekim (`bing.sync`, 07:45, ücretsiz): `GetRankAndTrafficStats`, `GetQueryStats`, `GetPageStats`, `GetCrawlIssues`, `GetLinkCounts` (ilk 3 sayfa). Bing'in döndürdüğü günler silinip yeniden yazılır (çift yok); tarama sorunları son listenin kopyasıdır. Anahtar adreste taşındığı için hiçbir hata/log adresi içermez.
- Ekran: Anahtar Kelimeler › Bing (28 gün tıklama/gösterim/CTR ve önceki 28 güne göre değişim, 13 haftalık tablo, sorgular, sayfalar, Bing tarama sorunları, gelen bağlantılar). Bağlı değilse yalnız "Bing bağlı değil" yazar.
- **Bing AI Performance CSV:** AI Görünürlüğü › Bing AI raporu. Sütun adları belgelenmediği için esnek eşleme (Date/Citations, Grounding query, Page… Türkçe başlıklar dahil); bulunamazsa sütun adı elle yazılır, hata mesajı dosyadaki sütunları listeler. Görünüm dosyadan anlaşılır: günlük grafik, sorgu listesi, sayfa listesi. Sorgu/sayfa listeleri dönem toplamı olduğundan dönem girilmesi zorunlu. Tekil anahtar: günlük → tarih; liste → dönem + sorgu/sayfa. Özet: yeni / güncellendi / tekrar / geçersiz. Yükleme silinebilir. Dosya sınırı 950 KB (sunucu eylemi sınırı). GSC AI dışa aktarımı eklenmedi (dosya görülmedi).
- **Kelime fırsatları:** Rakipler › Kelime fırsatları. Aylık (`labs.opportunities`, ayın 4'ü 03:00, ücretli): Bifire'ın ilk 100'deki 1000 kelimesi + takip edilen rakiplerin (en fazla 5) ilk 20'deki 500 kelimesi (hacme göre), `dataforseo_labs/google/ranked_keywords/live`. Fiyat 0,012 USD/istek + 0,00012 USD/satır → 5 rakiple en fazla ≈ 0,49 USD/ay. Fırsat: Bifire listesinde olmayan, rakip marka adı geçmeyen kelime; önce daha çok rakibin sıralandığı, sonra hacmi yüksek olan (ilk 300). Hacim ve zorluk süzgeci; "Takibe al" (kaynak LABS, aktif kelime sınırı kontrol edilir) ve "Takvime ekle" (yeni takvim numarası) — ikisi de tekrar tıklamada çift kayıt açmaz.
- Doğrulama: 13 yeni birim testi (toplam 157), tsc/eslint/build temiz. Sahte yanıtla geçici "qa-step3" projesinde: iki Bing senkronu (gün yeniden yazımı, düşen tarama sorunu silinmesi, aynı sayfa birleşmesi, hatalı anahtarda ERROR kaydı), CSV (aynı dosya 0 yeni/2 tekrar, değişen gün güncellendi, sorgu listesi, silme), Labs (3 istek, 0,0372 USD kaydı, sıralama, tekrar ödeme yok, takibe al/takvime ekle). Geçici proje silindi, kalan 0. Zamanlayıcılar eklendi (toplam 18).
- **Doğrulanmadı:** gerçek Bing ve Labs çağrıları; Bing sorgu/sayfa istatistiklerinin kaç günlük geçmiş döndürdüğü (belgede yok); Bing AI Performance dışa aktarımının gerçek sütun adları (ilk dosyanızla kontrol edilecek); Labs'ın Türkiye/Türkçe verisinin Bifire için ne kadar dolu olduğu. Tarayıcıda ekran denemesi yapılmadı.

### Adım 4 — Genel analiz raporu + rapor bölümleri (≈ 4 iş günü)

**4.1 Genel analiz** (Raporlar › Genel analiz)
- "Genel analiz üret" → **tahmini maliyet ekranı**: kalem kalem (taze backlink, kelime fırsatları, AI testi) ve toplam; mevcut bakiye.
- Onay → arka plan işi. Sonuç dondurulmuş JSON olarak saklanır, panelde görünür, PDF iner. İsteğe bağlı e-posta.
- İçerik: teknik sağlık ve içerik envanteri, sıralama dağılımı ve kelime boşlukları, backlink ve AI görünürlüğü rakiplerle karşılaştırmalı, güçlü/zayıf yönler, öncelikli eylem listesi.
- Gerçek maliyet raporun üstünde tahminle yan yana yazılır (K6).

**4.2 Haftalık ve aylık rapor bölümleri**
- Haftalık rapor v3: yeni/kaybedilen backlink, AI testlerinde önemli değişim.
- Aylık rapor v2: backlink trendi (3 ay), AI görünürlük payı (model bazında), rakip karşılaştırması.
- Eski sürüm raporlar eski düzende açılmaya devam eder (Faz 2'deki gibi).

**Uygulama durumu (6 Aralık 2026):**
- Veri modeli: `ReportKind` listesine `GENERAL`; yeni `general_analyses` tablosu (durum, kalemler, tahmini/gerçek USD, açılan çalıştırma kimlikleri, e-posta isteği, rapor bağlantısı). Migration `20261206210000_general_analysis` (yalnız ekleme) panel veritabanına uygulandı.
- **Tahmin ekranı:** Raporlar › Genel analiz. Üç ücretli kalem (haftalık backlink çekimi, Labs kelime fırsatları, AI testi) tahmini USD ve son ölçüm tarihiyle listelenir. Tazelik kuralı: backlink ve AI son 7 günde, Labs son 30 günde ölçüldüyse işaretsiz gelir (mevcut veri kullanılır, ücret yok). İşaret değiştikçe toplam güncellenir; bakiye yanında. DataForSEO bağlı değilse, rakip ya da soru yoksa veya AI aylık tavanı yetmiyorsa kalem seçilemez. Hiç kalem seçmeden ücretsiz üretilebilir.
- **Onay:** seçili çalıştırmalar hemen açılır (ağ çağrısı yok) — bakiye eşiği, tek çalıştırma üst sınırı, AI aylık tavanı ve "süren çalıştırma" kontrolleri o anda görünür. Bir kalem reddedilirse önce açılanlar ücretsiz kapatılır. AI testi genel analizde tüm aktif soruları sorar ("Şimdi çalıştır"daki 40 çağrı sınırı uygulanmaz; tahmin onaylandığı için). Aynı anda tek genel analiz.
- **Arka plan işi** `report.general` (ücret onayda kontrol edildiği için iş ücretsiz kuyruktan geçer): backlink ve Labs çalıştırmalarını yürütür, AI testini zaman bütçesiyle sorar; bitmediyse kendini yeniden kuyruğa bırakır. 6 saati aşarsa eldeki yanıtlarla rapor kurulur. Rapor bir kez kurulur (tekrar deneme hiçbir şey yapmaz); son deneme de başarısızsa analiz "Başarısız" olur ve hata listede görünür.
- **Rapor (dondurulmuş, `kind: "general"`):** maliyet (kalem kalem tahmini/gerçek; "yeniden ölçüldü / mevcut veri / veri yok") en üstte; güçlü ve zayıf yönler; öncelikli eylem listesi (en fazla 6: haftalık rapor kurallarından 3 + kelime boşluğu, bağlantı fırsatı, AI görünürlüğü); teknik sağlık ve içerik envanteri (sayfa türleri, açık sorunlar, dizin oranı, mobil hız, Bing tarama sorunları); arama performansı (GSC ve Bing son 28 gün, önceki 28 güne göre); sıralama dağılımı (1–3/4–10/11–20/21–50/51–100/100+), rakip ve grup tablosu; kelime boşlukları (Labs ilk 15); backlink profili rakiplerle ve bağlantı fırsatları; AI görünürlüğü model bazında, anılma payı ve Bing AI alıntıları. Yorumlar sabit kurallardır; verisi olmayan konu yazılmaz.
- Panelde açılır (arşivde "Genel analiz" etiketi), PDF iner (`bifire-seo-genel-analiz-<gün>.pdf`), eylemlerden görev açılabilir; e-posta seçildiyse isteyen kişiye PDF ekli gider.
- **Haftalık rapor v3:** "Backlink kazanımı ve kaybı" (son çekim, önceki çekime göre referans alan adı farkı, son 7 günün yeni/kaybedilen alan adları) ve "Yapay zekâ yanıtlarında görünürlük" (model başına anılma, önceki testle fark, anılması kazanılan/kaybedilen sorular). Hafta içinde ölçüm yoksa not yazılır. **Aylık rapor v2:** "Backlink eğilimi (3 ay)" (haftalık seriden aya toplam + rakip tablosu) ve "Yapay zekâ görünürlüğü" (ayın son testi, model payı, rakiplerle anılma). İki raporda da "Sonraki fazlarda eklenecek" listesi boşaldı; eski raporlar kendi listeleri ve eski düzenleriyle açılır.
- Doğrulama: 12 yeni birim testi (toplam 169), tsc/eslint temiz, build temiz (bu makinede boş bellek az olduğu için 2 işçiyle; 15 işçide bellek yetmedi). Sahte yanıtla geçici "qa-step4" projesinde 26 kontrol: tahmin, kimliksiz durum, bakiye retti, AI tavanı, tam akış (AI bitmeden bekleme + yeniden kuyruk), tekrar denemede çift rapor yok, gerçek maliyet = api_usage toplamı, panel görünümü, üç PDF (genel, haftalık v3, aylık v2). Geçici proje silindi, kalan 0.
- **Doğrulanmadı:** gerçek DataForSEO çağrılarıyla genel analiz; e-posta gönderimi (SMTP yok); tarayıcıda ekran denemesi.

## 4. Veri modeli eklemeleri

| Model | İçerik |
|---|---|
| `AiPrompt` | metin, grup, niyet, aktif, kaynak (önerilen / kullanıcı) |
| `AiRun` | çalıştırma: tarih, tetik (zamanlı / elle), durum, toplam maliyet |
| `AiAnswer` | prompt, model, tam metin, kaynaklar (JSON), fan-out sorguları, token, maliyet, ham yanıt |
| `AiMention` | yanıt × alan adı: anıldı, kaynak gösterildi, sıra, sayfa |
| `BacklinkSnapshot` | alan adı × tarih: toplamlar, rank, spam skoru |
| `ReferringDomain` | alan adı × kaynak: ilk/son görülme, rank, dofollow, kayıp tarihi |
| `BingQueryDay`, `BingPageDay` | Bing günlük istatistikleri |
| `AiCitationImport`, `AiCitationRow` | CSV dosyası (özet) ve satırları (tekrar anahtarıyla) |
| `KeywordOpportunity` | kelime, hacim, zorluk, rakip sıraları, ölçüm tarihi |
| `ReportKind.GENERAL` | genel analiz raporu; tahmin ve gerçek maliyet alanlarıyla |

Migration'lar `migrate diff` ile üretilir, `migrate deploy` ile uygulanır. Gölge veritabanı kullanılmaz.

## 5. Kararlar

**Verilen kararlar (6 Aralık 2026):**
- Modeller: dört model (ChatGPT, Claude, Gemini, Perplexity).
- Prompt sayısı: 30.
- Backlink: haftalık, Bifire + aktif rakiplerin ilk 5'i.
- Aylık AI tavanı: 15 USD (ayarlardan değişir).
- İlk adım: AI görünürlüğü.

**Varsayılan alınanlar (aksini söylemezseniz):**
- Kuyruk: canlı (Perplexity yalnız canlıda var).
- Genel analiz: panel + PDF; e-posta isteğe bağlı düğme.

**İlk soru listesi (yanıtlandı):**

1. **Modeller:** dört model birden (öneri) mi, yoksa başlangıçta ChatGPT + Perplexity mi?
2. **Prompt sayısı:** 30 (öneri), 20 veya 50?
3. **Kuyruk:** canlı (öneri; Perplexity yalnız canlıda var, sonuç aynı gün gelir) mi, standart mı (biraz daha ucuz, 72 saate kadar)?
4. **Backlink sıklığı:** haftalık (öneri, ≈ 1,9 USD/ay) mı, aylık mı (≈ 0,45 USD/ay)? Kaç rakip (öneri: aktif rakiplerin ilk 5'i)?
5. **Aylık AI tavanı:** 15 USD (öneri) uygun mu?
6. **Genel analiz:** e-posta da gönderilsin mi, yoksa yalnız panel + PDF mi?
7. **Adım sırası:** AI görünürlüğü önce (öneri) mi, backlink önce mi?

## 6. Sizden gerekenler

- DataForSEO hesabı ve bakiye (Faz 2'den beri bekliyor). Hesap yoksa kod yazılır, testler sahte yanıtla yapılır; gerçek ölçüm hesap gelince başlar.
- **Bing Webmaster API anahtarı** (Bing Webmaster › Ayarlar › API Access). Site Bing'de doğrulanmış olmalı.
- **Bing AI Performance dışa aktarım dosyası** (bir örnek yeterli; sütun yapısını doğrulamak için).
- **Prompt setinin onayı** (Adım 1'de öneri listesi size sunulur).

## 7. Kapsam dışı

- Yanıtların yapay zekâ ile yorumlanması veya özetlenmesi (analiz kural tabanlı; maliyet ve tutarlılık için).
- Google AI Overviews / AI Mode ölçümü (SERP ölçümünde ayrı bir kalem; gerekirse Faz 4).
- LLM Mentions toplu veri seti (görev başı 0,1 USD; ihtiyaç doğarsa açılır).
- Backlink toksisite analizi ve disavow dosyası üretimi.
- Bing için OAuth (API anahtarı yeterli).

## 8. Riskler

| Risk | Etki | Önlem |
|---|---|---|
| LLM ücreti tahminden yüksek çıkar | Bakiye hızlı biter | İlk çalıştırma 5 promptla; ölçülen ücretle tablo güncellenir; aylık tavan |
| AI yanıtları haftadan haftaya değişken | Yanlış "kayıp" alarmı | Uyarı için 2 ardışık hafta veya 2 model şartı |
| Marka adı farklı yazılır (Bifire, Bi Fire, bifiresomine) | Anılma kaçırılır | Ayarlarda marka varyantları listesi; K2 ile elle doğrulama |
| Bing AI Performance önizlemede; sütunlar değişebilir | İçe aktarma kırılır | Başlık eşleme esnek, tanınmayan dosya reddedilir ve nedeni yazılır |
| Backlink verisi DataForSEO tarayıcısına bağlı | Diğer araçlarla farklı sayılar | Kaynak her ekranda yazılır; karşılaştırma yalnız aynı kaynakla |

## 9. Kaynaklar

1. DataForSEO — LLM Responses fiyatları: https://dataforseo.com/pricing/ai-optimization/llm-responses · Belge: https://docs.dataforseo.com/v3/ai_optimization/chat_gpt/llm_responses/live/
2. DataForSEO — AI Optimization fiyatları: https://dataforseo.com/pricing/ai-optimization
3. DataForSEO — Backlinks API: https://dataforseo.com/apis/backlinks-api
4. Microsoft — Bing Webmaster API protokolleri: https://learn.microsoft.com/en-us/bingwebmaster/api-protocols · Erişim: https://learn.microsoft.com/en-us/bingwebmaster/getting-access
5. Search Engine Roundtable — SOAP/POX API'lerinin kapanması: https://www.seroundtable.com/bing-webmaster-tools-soap-pox-apis-retire-41805.html
6. Bing AI Performance raporu rehberi: https://viewership.ai/guides/bing-webmaster-tools-ai-performance-report
7. AI kaynak gösterim verisi dışa aktarımı: https://www.nickblazer.com/blog/ai-citation-data-exports-bing-webmaster-tools/
