# BIFIRE SEO–GEO CONTROL — Proje Planı

**Sürüm:** 1.0 · **Tarih:** 5 Aralık 2026 · **Durum:** Onay bekliyor
**Bağlı belge:** `docs/TEKNIK_DEGERLENDIRME.md` (demo incelemesi ve mimari gerekçeler)

---

## 1. Amaç

www.bifiresomine.com sitesinin organik performansını, teknik SEO durumunu, rakiplerin karşısındaki konumunu ve yapay zekâ asistanlarındaki görünürlüğünü tek panelden izlemek. Bifire yöneticisine her hafta ve her ay **otomatik rapor** göndermek. Kritik bir teknik sorun çıktığında haftayı beklemeden uyarmak.

Sistem siteye, CRM'e veya işletme profillerine **yazmaz**. Yalnızca okur, ölçer ve raporlar.

## 2. Kararlar (kullanıcı cevapları, 4–5 Aralık 2026)

| # | Konu | Karar | Sisteme etkisi |
|---|---|---|---|
| 1 | Mimari | Sıfırdan, ayrı ürün. RankScope ile kod paylaşımı yok. | Kendi repo, kendi veritabanı |
| 2 | Kullanıcılar | 1–2 kişi. Asıl beklenen, Bifire yöneticisine giden otomatik rapor. | İki rol yeterli: **Yönetici** (tam yetki) ve **Rapor alıcısı** (yalnız e-posta; isterse salt okur giriş). Rol tablosu genişletilebilir kalır. |
| 3 | Ölçüm konumu | Genel | Organik sıralama **Türkiye geneli, Türkçe**, mobil + masaüstü. Konum ve cihaz panelden değiştirilebilir. Harita (Maps) aramaları bir merkez noktası ister; varsayılan **İstanbul**, panelden değiştirilir. |
| 4 | Kelimeler ve rakipler | Panelden biz yazalım, sonuçlar ona göre üretilsin. | Kelime ve rakip listeleri tamamen panelden yönetilir (tekli ekleme, toplu yapıştırma, grup, hedef URL, aktif/pasif). Yeni kelime eklenince ilk ölçüm sıradaki çalıştırmada yapılır; "şimdi ölç" düğmesi de vardır. |
| 5 | Bütçe | Aylık tavan yok. 50 USD yüklenir, bitene kadar kullanılır, gerekirse tekrar yüklenir. | **Bakiye modeli** (§7): DataForSEO bakiyesi panelde canlı izlenir, gerçek harcamaya göre "kalan tahmini süre" hesaplanır, bakiye düşünce uyarı gider. |
| 6 | Erişimler | GSC ve GA4 erişimi var, Bing Webmaster doğrulandı. İşletme profili açılacak. | GSC, GA4 ve Bing ilk fazlardan itibaren bağlanır. İşletme profili ve yorumlar modülü profil açılınca etkinleştirilir. |
| 7 | AI soru seti | Ben önereceğim, kullanıcı da panelden yazabilecek. | Hazır öneri seti (20–30 soru) + panelden ekleme, düzenleme ve pasife alma. Her sorunun "kaynağı" (öneri / kullanıcı) görünür. |
| 8 | Site sayısı | Tek site: bifiresomine.com. Hem sitemiz hem rakipler ölçülecek. Raporlar bölümünde genel analiz raporu da olacak. | Arayüz tek proje çalışır (proje seçici yok). Veri modeli yine de `Project` kökünü taşır; ileride başka bir site eklemek migration gerektirmez. |
| 9 | Veritabanı | Gerektiğinde kullanıcı URL verecek. | Faz 1a başında PostgreSQL bağlantı adresi istenecek. **Veritabanı kendimiz oluşturulmayacak.** |

## 3. Kapsam

### Kapsamda
- Site envanteri ve içerik takvimi (131 rehber + 132–167 plan, kategori, ürün, model, hizmet bölgesi sayfaları)
- Search Console, GA4, PageSpeed/CrUX, Bing Webmaster
- Kendi tarayıcımızla teknik SEO taraması ve günlük kritik kontroller
- Anahtar kelime sıralaması (DataForSEO SERP: organik + harita)
- Rakip analizi (sıralama karşılaştırması, kelime kesişimi, backlink karşılaştırması)
- Backlink profili (yeni / kaybedilen / referans alan adları)
- AI görünürlüğü (DataForSEO LLM Responses: ChatGPT, Gemini, Claude, Perplexity; Bing AI Performance CSV; GSC AI CSV)
- Görev takibi: bulgu → görev → yeniden ölçümle doğrulama
- Raporlar: haftalık, aylık, **genel analiz raporu**, kritik uyarılar (PDF + e-posta)
- Bakiye ve maliyet izleme

### Sonraki aşama (mimaride yeri var, ilk sürümde kapalı)
- İşletme profili + yorumlar (profil açılınca)
- CRM dönüşüm özeti (kişisel veri içermeyen toplam sayılar)
- LLM Mentions (Türkçe kapsamı pilotla doğrulanınca)
- Marka anılmaları (Content Analysis)

### Kapsam dışı
Merchant, App Data, Domain Technologies, siteye/CRM'e yazma, işletme sahiplenme işlemleri.

## 4. Menü (bilgi mimarisi)

| Menü | Alt ekranlar |
|---|---|
| **Genel Bakış** | 4 KPI · bu hafta ne değişti · açık kritik uyarılar · öncelikli 3 iş · bakiye durumu |
| **Raporlar** | Haftalık · Aylık · **Genel Analiz** (istendiğinde üretilir) · Uyarı geçmişi · Arşiv (PDF/CSV) · Alıcılar ve gönderim takvimi |
| **Sayfalar** | URL envanteri (filtre: tür / durum / rehber no) · İçerik takvimi · **URL detay** |
| **Anahtar Kelimeler** | Kelime listesi (panelden yönetim) · Sıralama matrisi · GSC sorguları · **Kelime detay** |
| **Teknik SEO & Görevler** | Tarama bulguları · Core Web Vitals · Görevler (Açık → Uygulandı → Doğrulandı) |
| **Rakipler & Bağlantılar** | Rakip listesi (panelden yönetim) · Sıralama karşılaştırması · Kelime fırsatları · Backlink profili · Backlink karşılaştırması |
| **AI Görünürlüğü** | Soru seti (öneri + kullanıcı) · Model bazlı sonuçlar · Kaynak gösterilen URL'ler · Rakip anılmaları · Bing / GSC AI içe aktarımları |
| **Yerel & İtibar** | Harita sıralaması · İşletme profili ve yorumlar (sonraki aşama; şimdilik "bağlanmadı" durumu) |
| **Ayarlar** | Entegrasyonlar (bağlantı durumu, son çalışma, hata) · Zamanlayıcılar · Bakiye ve maliyet · Kullanıcılar · Ölçüm varsayılanları (konum / cihaz / dil) |

Her rakam kartında **veri kaynağı + ölçüm tarihi + veri türü** (birinci taraf / sağlayıcı ölçümü / örneklem) rozeti bulunur. "Veri yok", "bağlanmadı", "hata" ve "0" farklı görünür.

## 5. Raporlar

| Rapor | Ne zaman | İçerik | Alıcı |
|---|---|---|---|
| **Haftalık** | Her pazartesi 08:00 (önceki tamamlanmış hafta) | GSC tıklama/gösterim değişimi, önemli sıralama hareketleri (eşik üstü), yeni/kaybedilen backlink, yeni teknik sorunlar ve kapanan görevler, AI testlerinde önemli değişim, bakiye durumu, önerilen 3 iş | E-posta (PDF ekli) + panel arşivi |
| **Aylık** | Her ayın 1'i | Organik görünürlüğün aylık ve 3 aylık eğilimi, sayfa türü katkısı (kategori / ürün / rehber / bölge), içerik takviminin gerçekleşme oranı, rakip karşılaştırması, backlink ve GEO eğilimi, GA4 dönüşümleri, gelecek ayın öncelikleri | E-posta + arşiv |
| **Genel Analiz** | Panelden istenince | Sitenin kapsamlı durum fotoğrafı + seçilen rakiplerle karşılaştırma: teknik sağlık, içerik envanteri, sıralama dağılımı, kelime boşlukları, backlink profili, AI görünürlüğü, güçlü/zayıf yönler ve öncelikli eylem listesi. Üretmeden önce **tahmini maliyet** gösterilir ve onay istenir. | Panel + isteğe bağlı e-posta |
| **Kritik uyarı** | Anında (günlük kontrolde tespit edilince) | Ana sayfa / kategori 5xx-4xx, beklenmeyen noindex, robots.txt engeli, sitemap erişilemiyor, canonical değişimi, SSL bitişine 14 gün kala, bakiye düşük | E-posta |

Her rapor oluşturulduğu anda **dondurulur**: verileri anlık görüntü olarak saklanır, kaynak veri sonradan değişse de geçmiş rapor değişmez.

## 6. Veri akışı ve zamanlama (Europe/Istanbul)

| Sıklık | İş | Kaynak | Maliyet |
|---|---|---|---|
| Günlük 06:00 | Site envanteri senkronu | Bifire site dışa aktarım ucu | Ücretsiz |
| Günlük 06:15 | Kritik kontroller (önemli URL'ler, robots, sitemap, SSL) | Kendi tarayıcımız | Ücretsiz |
| Günlük 07:00 | GSC Search Analytics (sayfa + sorgu), GA4 organik | Google API | Ücretsiz |
| Haftalık Paz 02:00 | Tam site taraması + iç bağlantı haritası | Kendi tarayıcımız | Ücretsiz |
| Haftalık (gün içine yayılmış) | URL Inspection (günde ≤ 2.000 kota içinde dönüşümlü) | GSC | Ücretsiz |
| Haftalık Paz 03:00 | SERP sıralaması (kelimeler × cihaz) + rakip pozisyonları | DataForSEO SERP | Ücretli |
| Haftalık Paz 04:00 | AI soru seti | DataForSEO LLM Responses | Ücretli |
| Haftalık Paz 05:00 | PageSpeed (ana ticari URL'ler) | PSI API | Ücretsiz |
| Haftalık | Backlink özeti + yeni/kaybedilen | DataForSEO Backlinks | Ücretli |
| Aylık | Rakip kelime kesişimi, arama hacimleri | DataForSEO Labs / Keywords Data | Ücretli |
| Aylık / elle | Bing Webmaster verisi, Bing AI Performance ve GSC AI CSV içe aktarımı | Bing API + CSV | Ücretsiz |

Her işte: kilit (aynı iş iki kez çalışmaz), 3 kez tekrar deneme, hata kaydı, Ayarlar ekranında son çalışma durumu, "şimdi çalıştır" düğmesi (ücretli işlerde maliyet tahmini + onay).

## 7. Bakiye ve maliyet modeli

- DataForSEO bakiyesi, sağlayıcının hesap bilgisi ucundan günlük okunur ve panelde gösterilir.
- Her ücretli çağrının gerçek maliyeti (yanıttaki `cost` alanı) `api_usage` tablosuna yazılır.
- **Kalan tahmini süre** = mevcut bakiye ÷ son 30 günün ortalama günlük harcaması.
- Uyarılar: bakiye **10 USD altına** düşünce e-posta; **2 USD altına** düşünce ücretli zamanlanmış işler otomatik duraklar (ücretsiz işler devam eder), yükleme yapılınca kendiliğinden devam eder. Eşikler panelden değiştirilebilir.
- Elle tetiklenen ücretli işlemler (genel analiz, "şimdi ölç") önce tahmini maliyeti gösterir.
- Aylık tavan yoktur (karar #5); yalnızca tek bir işin beklenmedik büyümesine karşı **iş başına üst sınır** vardır (örneğin tek çalıştırmada en fazla 3 USD).

## 8. Site bağlantısı

- Bifire sitesine **salt okunur, HMAC imzalı** bir dışa aktarım ucu eklenecek (CRM'in siteden talep çektiği desenle aynı). Uç şunları döner: URL, sayfa türü, rehber no, başlık, yayın durumu, yayın / güncelleme tarihi, canonical, noindex, kategori.
- Bu değişiklik **Bifire site reposunda** yapılır ve canlıya alınması kullanıcı onayıyla, kullanıcının deploy'uyla olur.
- İç bağlantılar sitede sayfa oluşturulurken eklendiği için veritabanında yoktur. Bu yüzden bağlantı haritası **canlı sayfaları tarayarak** çıkarılır. Planlanan bir bağlantı, ancak taramada canlı sayfada görüldüğünde "uygulandı" sayılır.
- Durum zinciri: **Planlandı → Yazıldı → Yayında → İndekslendi → Trafik alıyor**. "Yayında" durumu site ucundan, "İndekslendi" URL Inspection'dan, "Trafik alıyor" GSC'den gelir. Elle işaretlenmez.

## 9. Teknoloji

| Katman | Seçim |
|---|---|
| Uygulama | Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind v4 |
| Veritabanı | PostgreSQL (kullanıcının vereceği adres) · Prisma 7 (`prisma-client-js`) · sürümlü migration + geri alma betikleri |
| Arka plan | Ayrı worker süreci · PostgreSQL tabanlı iş kuyruğu |
| Doğrulama | Zod: her form, her API ucu, her dış servis yanıtı |
| Kimlik | E-posta + parola + 2FA (TOTP) · giriş denemesi sınırı · oturum iptali · audit log |
| Gizli bilgiler | API anahtarları ve OAuth belirteçleri AES-256-GCM ile şifreli, anahtar ortam değişkeninde |
| PDF / e-posta | Sunucu tarafı PDF (Türkçe font gömülü) · SMTP (Bifire'ın mevcut e-posta hesabı) |
| Barındırma | `seo.bifiresomine.com` · pm2 (web + worker) · HTTPS · `noindex` · güvenlik başlıkları |
| Kalite | ESLint + tsc + birim testleri + dış servisler için sahte sunucuyla entegrasyon testleri |

## 10. Veri modeli (özet)

```
Project ─┬─ Page ── PageSnapshot (durum, index, canonical, noindex — günlük)
         │     └─ InternalLink (from → to, anchor, ilk/son görülme)
         ├─ ContentPlanItem (no, başlık, hedef kelime, hedef URL, plan tarihi, durum) ── PlannedLink
         ├─ Keyword (terim, grup, hedef sayfa, aktif) ── SerpResult (tarih, konum, cihaz, sıra, URL, rakip sıraları)
         ├─ Competitor (alan adı, ad, aktif) ── CompetitorSnapshot
         ├─ GscPageDaily · GscQueryPageWeekly · Ga4LandingDaily · PsiRun
         ├─ CrawlRun ── CrawlIssue (tür, önem, ilk görülme, çözülme, doğrulanma)
         ├─ Task (kaynak bulgu, sayfa, durum: Açık / Uygulandı / Doğrulandı, doğrulama kuralı)
         ├─ AiPrompt (metin, kaynak: öneri/kullanıcı, aktif) ── AiRun (model, tarih, marka anıldı mı, kaynak URL'ler, rakip anılmaları, maliyet)
         ├─ BacklinkSnapshot · BacklinkChange
         ├─ ImportBatch (Bing AI / GSC AI CSV)
         ├─ Report (tür, dönem, anlık görüntü JSON, PDF yolu, gönderim) · Alert
         └─ Integration (tür, durum, son senkron, hata) · Secret (şifreli)
User · Session · AuditLog · Job · JobRun · ApiUsage · BalanceSnapshot · Setting
```

## 11. Fazlar ve kabul ölçütleri

Her faz yaklaşık 2 haftalık bir sprint. **Her faza geçmeden önce onay alınır.**

| Faz | İçerik | Kabul ölçütü |
|---|---|---|
| **1a — Temel altyapı** | Repo, Prisma + ilk migration (DB adresi istenir), giriş + 2FA + roller, audit log, şifreli gizli bilgi deposu, iş kuyruğu + worker, bakiye/maliyet kaydı, Bifire tasarım sistemi + 9 menülü kabuk, Ayarlar > Entegrasyonlar iskeleti | Giriş yapılabilen, tüm menüleri "bağlanmadı" durumuyla gösteren panel; tsc/lint/test temiz |
| **1b — Site ve Google** | Site dışa aktarım ucu (Bifire reposunda), URL envanteri + içerik takvimi içe aktarımı, tarayıcı + iç bağlantı haritası, GSC + GA4 + PSI, günlük kritik kontroller + e-posta, **haftalık rapor v1**, canlıya kurulum | Sayfalar ekranında gerçek ~570 URL; GSC'deki tıklama sayısı panelle aynı tarih aralığında birebir; test uyarısı e-postayla ulaşıyor; ilk haftalık rapor yöneticiye gidiyor |
| **2 — Kelimeler, rakipler, görevler** | Kelime ve rakip yönetimi, DataForSEO SERP (organik + harita), kelime/URL detay sayfaları, görev döngüsü (yeniden taramayla doğrulama), **aylık rapor** | Panelden eklenen kelime bir sonraki çalıştırmada ölçülüyor; 5 kelimenin sırası elle yapılan aramayla tutarlı; maliyet kaydı DataForSEO panosuyla eşleşiyor |
| **3 — AI görünürlüğü ve bağlantılar** | Soru seti (öneri + kullanıcı), LLM Responses (4 model), Bing Webmaster + CSV içe aktarımlar, backlink modülü + rakip karşılaştırması, **genel analiz raporu** | Her AI sonucunda tam yanıt metni, model, tarih, maliyet saklanıyor; genel analiz raporu maliyet onayıyla üretilip PDF olarak iniyor |
| **4 — Genişleme** | İşletme profili + yorumlar (profil açıldıysa), CRM özet bağlantısı, LLM Mentions pilotu, son QA (erişilebilirlik, mobil, güvenlik), yedekleme doğrulaması | Yedekten geri yükleme denemesi başarılı; QA kontrol listesi tamam |

## 12. Riskler

| Risk | Önlem |
|---|---|
| Bing AI Performance ve GSC AI raporlarının API'si yok | CSV içe aktarım; sütun yapısı gerçek bir dışa aktarımla doğrulanacak |
| LLM Mentions Türkçe verisi zayıf olabilir | Ana gösterge LLM Responses + kendi soru setimiz; Mentions yalnızca pilot |
| AI yanıtları her çalıştırmada değişir | Sonuçlar "N soruluk test setinde" diye sunulur; eğilim en az 4 haftalık veriyle yorumlanır |
| DataForSEO fiyat/koşul değişikliği | Her çağrının gerçek maliyeti kaydedilir; bakiye uyarıları ve iş başı üst sınır |
| Site dışa aktarım ucu canlıya alınmazsa envanter eksik kalır | Geçici çözüm: sitemap.xml'den envanter (tür ve rehber no olmadan) |
| Consent Mode nedeniyle GA4 eksik sayım | Raporda açıkça belirtilir; GSC ana trafik kaynağı olarak kalır |

## 13. Kullanıcıdan gerekenler (sırası geldiğinde)

- **Faz 1a başında:** PostgreSQL bağlantı adresi.
- **Faz 1b:** GSC ve GA4 için OAuth yetkilendirmesi (giriş kullanıcı tarafından yapılır), SMTP bilgisi (CRM'dekiyle aynı hesap kullanılabilir), rapor alıcısının e-posta adresi, sunucuya kurulum ve site deploy'u.
- **Faz 2:** DataForSEO hesabı + 50 USD yükleme; ilk kelime ve rakip listesi (panelden girilecek).
- **Faz 3:** Bing Webmaster API anahtarı; AI soru setinin onayı.
- **Faz 4:** İşletme profili açıldıysa erişim.
