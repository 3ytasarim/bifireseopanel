# BIFIRE SEO–GEO CONTROL Professional — Teknik Değerlendirme

**Tarih:** 4 Aralık 2026
**İncelenen:** `BIFIRE_SEO_GEO_CONTROL_Professional_Detayli_Demo.html` (Prototip V2) + Tasarımcı İnceleme Notları (27.11.2026)
**Kapsam:** Teknik uygulanabilirlik, mimari, entegrasyonlar, geliştirilmesi gereken noktalar

---

## 0. Kısa sonuç

- **Proje uygulanabilir.** Demodaki ilkeler doğru: veri kaynağını ve ölçüm tarihini her rakamın yanında göstermek, gerçek veriyi sağlayıcı tahmininden ve yapay zekâ örnekleminden ayırmak, haftalık ve aylık raporlama, API anahtarlarını sunucuda tutmak, "tamamlandı" ile "doğrulandı" durumlarını ayrı tutmak. Bu ilkeler korunmalı.
- **Menü yapısı sağlayıcıya göre kurulmuş, kullanıcının yaptığı işe göre değil.** 23 menü öğesinin çoğu bir DataForSEO API ailesine karşılık geliyor. Kullanıcı "Backlinks API"yi değil, "sayfam neden düştü?" sorusunun cevabını arar. Menü 9 ana başlığa indirilmeli (bkz. §3).
- **En önemli eksik URL envanteri.** Mesajınızda öncelik verdiğiniz "planlanan / canlıda uygulanan" ayrımı, 131 + 132–167 rehber takvimi ve URL detay ekranı demoda yalnızca ilke olarak geçiyor, bunlar için ekran yok. Sistemin merkezine bu konmalı (bkz. §4).
- **Mimari kararı (4 Aralık 2026): Sıfırdan, ayrı bir ürün.** RankScope (bkz. §2) ile kod paylaşılmayacak. Kendi kod tabanı, kendi veritabanı ve kendi sürüm döngüsü olacak. RankScope'ta canlı API'lerle denenmiş çözümler (token şifreleme, GSC OAuth akışı, DataForSEO hata kodlarının işlenmesi, bütçe koruması) yalnızca **tasarım referansı** olarak kullanılacak. Çok markalı yapı (Bifire, Biwool, Ares İzolasyon) ilk günden veri modelinde yer alacak.

---

## 1. Demoda doğru olanlar (korunacak)

| Konu | Değerlendirme |
|---|---|
| Üç veri katmanı (birinci taraf / sağlayıcı ölçümü / örneklem) | Çok doğru. Veritabanında her ölçüm satırına `kaynak`, `veri_türü`, `ölçüm_zamanı` alanı eklenecek. |
| GSC ortalama konumu ≠ SERP sırası | Doğru. İki metrik ayrı tablolarda tutulup ayrı adlarla gösterilecek. |
| AI yanıtları "görünürlük oranı" diye sunulmayacak | Doğru. Ekranda "N soruluk test setinde" ifadesiyle gösterilecek. |
| Günlük dalgalanma ana rapora girmeyecek | Doğru. Ancak **kritik uyarılar için günlük hafif kontrol yapılması şart** (bkz. §5). |
| Planlanan / uygulanan / doğrulanan ayrımı | Doğru ve en değerli ilke. Durum makinesi olarak kurulacak. |
| Merchant ve App Data varsayılan kapalı | Doğru. İlk sürümün kapsamına alınmamalı. |
| Renk dili (kırık beyaz / antrasit / bronz) | Bifire kimliğiyle uyumlu, korunacak. |

---

## 2. Mevcut altyapı: RankScope ile örtüşme

RankScope (ayrı repo) bizim geliştirdiğimiz Next.js 16 + PostgreSQL tabanlı SEO + GEO platformu. Veritabanında hazır olan tablolar:

| Demo ihtiyacı | RankScope'ta hazır olan |
|---|---|
| Çok marka / çok proje | `tenants`, `projects`, `clients`, `client_access` |
| Kullanıcı, rol, oturum, log | `users`, `memberships`, `sessions`, `login_attempts`, `audit_log` |
| Search Console | Google OAuth, `gsc_daily_metrics`, `gsc_query_pages`, `gsc_snapshots` |
| GSC yapay zekâ raporu | `gsc_ai_imports` / `gsc_ai_rows`. API'si olmadığı için CSV içe aktarımı kullanılıyor. |
| PageSpeed / CWV | `pagespeed_runs` |
| GEO / AI görünürlüğü | `geo_prompts`, `geo_prompt_runs`, `geo_competitors`, `geo_site_checks` (OpenAI, Perplexity, DataForSEO AIO / AI Mode motorları) |
| API maliyeti / bütçe koruması | `api_usage`. Ücretli otomasyon yalnızca bütçe tanımlıysa çalışıyor. |
| Anahtar kelime verisi | `keyword_metrics` |
| Teknik denetim / tarayıcı | Kendi crawler'ı ve `audit_reports` |
| Rakipler | `competitor_audits` |
| Görevler | `action_items` |
| Zamanlayıcı / uyarı | `monitor_schedules`, `monitor_jobs`, `monitor_alerts` |
| Haftalık / aylık PDF rapor | `reports`, `analysis_snapshots`, PDF üretimi (pdf-lib) |

**RankScope'ta olmayanlar (Bifire için yazılacaklar):** URL envanteri ve içerik takvimi, iç bağlantı haritası, SERP sıralama takibi (DataForSEO Organic + Maps), backlink modülü, Business Data / yorumlar, GA4 dönüşüm zinciri, CRM özet bağlantısı, Bing Webmaster bağlantısı.

**RankScope'un canlıya çıkmadan önce kapatılması gereken açıkları** (`docs/PRODUCTION_READINESS.md`): deploy/HTTPS, proxy IP güveni, ilk yönetici hesabı, CI/Sentry, GSC'nin gerçek mülkle doğrulanması, yedekleme takvimi.

**Değerlendirilen seçenekler:**
- A — RankScope çekirdeği üzerine kurulum.
- **B — Sıfırdan ayrı ürün → SEÇİLDİ (4 Aralık 2026).**

**B'nin sonuçları:** Yukarıdaki tablodaki altyapı (hesap/rol, oturum, log, şifreleme, zamanlayıcı, bütçe, PDF) Faz 0–1'de yeniden yazılacak. Bu yüzden ilk gerçek veri ekranı, A seçeneğine göre yaklaşık bir sprint daha geç gelecek. Buna karşılık ürün Bifire'ın ihtiyaçlarına göre tasarlanır, bağımsız yayınlanır ve RankScope'taki değişikliklerden etkilenmez.

**Önerilen teknoloji** (Bifire sitesi ve CRM ile aynı aile, bakımı kolay):

| Katman | Seçim |
|---|---|
| Uygulama | Next.js 16 (App Router) + React 19 + TypeScript strict + Tailwind v4 |
| Veritabanı | PostgreSQL (Neon, ayrı proje) + Prisma 7 (`prisma-client-js`), sürümlü migration + geri alma betikleri |
| Arka plan işleri | Ayrı worker süreci + PostgreSQL tabanlı iş kuyruğu (tekrar deneme, kilit, bütçe kontrolü) |
| Doğrulama | Zod (her API ucu ve her dış servis yanıtı) |
| Grafik / PDF | Sunucu tarafı grafik + PDF üretimi (Türkçe karakterli gömülü font) |
| Barındırma | `seo.bifiresomine.com`, mevcut sunucuda pm2 (web + worker), HTTPS, `noindex` |
| Veri modeli kökü | `Organization → Project (marka: Bifire / Biwool / Ares) → tüm ölçümler` |

---

## 3. Menü ve bilgi mimarisi önerisi

Demodaki menü: 6 grup, 23 öğe, çoğunluğu API adlarına göre. Önerilen menü 9 ana başlıktan oluşuyor. Veri kaynağı menüde değil, her kartın altında rozet olarak gösterilir (demo bunu zaten yapıyor).

| # | Menü | İçerik | Demodaki karşılığı |
|---|---|---|---|
| 1 | **Genel Bakış** | 4 KPI + "Bu hafta ne değişti" (en fazla 5 madde) + açık kritik uyarılar + öncelikli 3 iş | Genel Bakış |
| 2 | **Raporlar** | Haftalık, Aylık, Uyarı geçmişi, PDF/CSV arşivi | Haftalık Rapor, Aylık Değerlendirme |
| 3 | **Sayfalar (URL'ler)** | URL envanteri, içerik takvimi, URL detay sayfası | *yok, eklenecek* |
| 4 | **Anahtar Kelimeler** | Sıralama matrisi, GSC sorguları, hacim/trend, kelime detay sayfası | Google SERP, Keywords & Trends, Labs'ın bir kısmı |
| 5 | **Teknik SEO & Görevler** | Tarama bulguları → görev → yeniden tarama ile doğrulama; CWV | On-Page, PageSpeed, SEO Görevleri |
| 6 | **Yerel & İtibar** | Maps sıralaması (ilçe noktaları), işletme profilleri, yorumlar | Haritalar, Business Data |
| 7 | **AI Görünürlüğü (GEO)** | Soru seti, model bazlı anılma / kaynak gösterimi, Bing AI Performance, GSC AI içe aktarma | AI Visibility, Bing & AI Performance |
| 8 | **Rakipler & Bağlantılar** | Rakip kelime kesişimi, backlink profili, yeni/kaybedilen bağlantılar, marka anılmaları | Labs, Backlinks, Marka Anılmaları, Domain Technologies |
| 9 | **Ayarlar** | Entegrasyonlar (API Control Center), zamanlayıcılar, bütçe, kullanıcılar ve roller, proje (marka) seçimi | API Control Center, Entegrasyon Kataloğu |

**Proje seçici:** Üst barda "Bifire / Biwool / Ares İzolasyon" seçimi. Bütün ekranlar seçili projeye göre filtrelenir.
**GA4 / CRM:** Ayrı menüye gerek yok. Dönüşüm verisi Genel Bakış'ta, URL detayında ve aylık raporda gösterilir.
**Kapsam dışı (ilk sürüm):** Merchant, App Data, Domain Technologies. Mimaride adaptör olarak yer alabilirler ama menüde görünmezler.

---

## 4. URL envanteri ve "planlanan / canlı" ayrımı

### 4.1 Veri kaynağı
- **Bifire sitesinden salt okunur, imzalı bir dışa aktarım ucu** açılır. Bifire CRM'in siteden talep çekmek için kullandığı HMAC imzalı `GET` deseni burada da uygulanabilir. Uç şu bilgileri verir: tüm yayındaki URL'ler, sayfa türü (rehber / kategori / ürün / model / hizmet bölgesi / hizmet), rehber numarası (`guideNo`), yayın durumu, yayın tarihi, son güncelleme, canonical, noindex bilgisi.
- **İç bağlantılar:** Sitede iç bağlantılar veritabanına yazılmıyor, sayfa oluşturulurken bağlantı motoruyla ekleniyor. Bu yüzden bağlantı haritası **canlı sayfaların taranmasıyla** çıkarılmalı. Böylece "planlandı" ile "canlıda gerçekten var" ayrımı da kendiliğinden ölçülmüş olur.
- **132–167 yayın takvimi:** Sistemde "İçerik Takvimi" tablosu tutulur (Excel/CSV içe aktarım). Planlanan başlık, hedef kelime, hedef URL, planlanan tarih ve planlanan iç bağlantılar bu tabloda yer alır.

### 4.2 Durum makinesi (her URL / içerik için)

```
Planlandı → Yazıldı (taslak) → Yayında (site ucu doğruladı)
        → İndekslendi (GSC URL Inspection) → Trafik alıyor (GSC tıklama > 0)
```

"Yayında" ve "İndekslendi" durumları elle işaretlenmez. Yalnızca ilgili kaynak doğruladığında değişir. Planlanan bir iç bağlantı, ancak tarama onu canlı sayfada bulduğunda "uygulandı" sayılır.

### 4.3 URL detay sayfası (tek ekran)
- Kimlik: tür, rehber no, kategori, yayın tarihi, durum zinciri
- Google: tıklama / gösterim / CTR / ortalama konum (GSC), getirdiği sorgular, indeks durumu
- Sıralama: bu URL'ye atanmış hedef kelimeler ve SERP sırası
- Teknik: son tarama bulguları, CWV (lab ve saha verisi ayrı)
- Bağlantılar: gelen ve giden iç bağlantılar, planlanıp henüz uygulanmamış bağlantılar, backlink'ler
- GEO: bu URL'nin AI yanıtlarında kaynak gösterildiği testler
- Dönüşüm: GA4 olayları (WhatsApp, telefon, form)
- Görevler: bu URL'ye bağlı açık ve doğrulanmış görevler

Anahtar kelime detay sayfası da aynı mantıkla kurulur: hedef URL, SERP geçmişi, GSC verisi, rakipler, hacim/trend.

---

## 5. Raporlama ve otomasyon

- **Haftalık rapor = dondurulmuş anlık görüntü.** Rapor oluşturulduğu anda verileri `analysis_snapshots` tablosuna yazılır. Kaynak veriler sonradan değişse bile (GSC verisi geriye dönük güncellenir) geçmiş rapor değişmez.
- **Önerilen takvim (Europe/Istanbul):**

| Sıklık | İş |
|---|---|
| Günlük (ucuz, kendi tarayıcımız) | Kritik kontroller: 5xx/4xx (önemli URL'ler), noindex / robots / canonical değişimi, sitemap erişimi, SSL bitiş tarihi. Sorun varsa anında e-posta uyarısı. |
| Günlük | GSC Search Analytics verisini çekip saklama. GSC 16 aydan eski veriyi silmiyor ama geriye dönük doldurma sınırlı olduğu için ilk günden biriktirmek gerekiyor. |
| Haftalık (Pazartesi) | SERP + Maps sıralaması, backlink yenileri/kayıpları, AI soru seti, PSI |
| Haftalık (dönüşümlü) | URL Inspection (kota mülk başına günde 2.000; ~570 URL haftaya yayılırsa rahat sığar), tam site taraması |
| Haftalık (Cuma) | Haftalık rapor oluşturma + e-posta |
| Aylık | Labs / rakip kelime kesişimi, Keywords Data hacimleri, içerik analizi, aylık stratejik rapor PDF |

- Her iş için tekrar deneme, hata kaydı, **sağlayıcı bazlı aylık bütçe tavanı** ve manuel "şimdi çalıştır" düğmesi (bekleme süreli) olacak. RankScope'ta bunların hepsi var.
- **Bildirim:** CRM'de çalışan SMTP altyapısı kullanılabilir.

---

## 6. Entegrasyonların uygulanabilirliği

| Kaynak | Durum | Dikkat edilecekler |
|---|---|---|
| **Google Search Console** | Hazır (RankScope) | Veri 2–3 gün gecikmeli gelir. URL Inspection kotası mülk başına günde 2.000. Generative AI raporunun API'si yok, CSV içe aktarılacak. |
| **GA4 Data API** | Yazılacak, standart | Olayların (`whatsapp_click`, `phone_click`, `form_submit`) GTM'de gerçekten tanımlı olduğu doğrulanmalı. Sitede Consent Mode v2 açık; çerezi reddeden ziyaretçiler eksik görünür, bu raporda belirtilmeli. |
| **PageSpeed / CrUX** | Hazır | Düşük trafikli URL'lerde saha (CrUX) verisi oluşmaz. Ekranda "veri yok" olarak gösterilmeli, sıfır olarak değil. |
| **Bing Webmaster** | Yazılacak | Klasik Webmaster API'si var. **AI Performance** raporu Şubat 2026'dan beri genel önizlemede. API'den erişilebildiğine dair doğrulanmış bir kaynak bulamadım, bu yüzden **CSV içe aktarım** planlanmalı. |
| **DataForSEO SERP (Organic + Maps)** | Yazılacak | Haftalık 100 kelime × birkaç konum düşük maliyetli. İlçe bazlı Maps ölçümü koordinatla yapılmalı. |
| **DataForSEO On-Page** | İsteğe bağlı | RankScope'un kendi tarayıcısı var. On-Page API ancak Lighthouse veya mikroveri derinliği gerekirse eklenir. |
| **DataForSEO Backlinks** | Yazılacak | Eskiden aylık 100 USD taahhüt vardı. DataForSEO'nun güncel duyurusuna göre kaldırıldı, fakat bazı yardım sayfaları hâlâ eskisini gösteriyor. **Hesap açılırken teyit edilmeli.** |
| **DataForSEO AI Optimization** | Kısmen hazır | LLM Responses (ChatGPT/Gemini/Claude/Perplexity) yöntemi net ve ölçülebilir. **LLM Mentions** veritabanının Türkçe / Türkiye kapsamı **mutlaka denenmeli**; zayıfsa ana gösterge LLM Responses + kendi soru setimiz olur. Fiyat istek başına ~0,1 USD + satır başı ücret. |
| **Labs / Keywords Data** | Yazılacak | Google Ads hacmi Türkiye için mevcut. Labs ve Content Analysis'in Türkçe veri derinliği pilotla ölçülmeli. |
| **Business Data / Reviews** | Yazılacak | Google profili yorumları alınabilir. **İşletme sahiplenme ve doğrulama API ile yapılamaz.** Google Business Profile API resmî başvuru ve doğrulanmış işletme gerektirir. |
| **Bifire CRM** | Yazılacak, desen hazır | Yalnızca **toplu, kişisel veri içermeyen** özet ucu (kaynak bazlı talep / teklif / showroom / fırsat sayıları). KVKK açısından bu sınır kesin tutulmalı. |
| Merchant / App Data | Kapsam dışı | Bifire'ın teklif ve showroom odaklı satış modeline ilk aşamada katkısı yok. |

**Maliyet:** DataForSEO kullandıkça öde modeliyle çalışıyor (en az 50 USD yükleme). Bifire ölçeğinde aylık maliyetin düşük onlu USD seviyesinde kalması beklenir. Kesin rakam bir pilot aydan sonra `api_usage` kayıtlarından çıkarılmalı. Sağlayıcı başına bütçe tavanı zorunlu.

> Tüm uç noktalar, izinler ve fiyatlar uygulamaya geçmeden önce güncel dokümantasyondan tek tek doğrulanacak (notlarınızdaki ilkeyle aynı).

---

## 7. Yetki, güvenlik, altyapı

- **Roller:** Yönetici · SEO uzmanı · İçerik editörü (görev ve takvim) · Salt okur (yönetim / rapor). Yetkiler proje (marka) bazında verilir.
- **Kimlik:** Parola + 2FA, oturum iptali, giriş denemesi sınırı, tüm değişiklikler `audit_log`'a yazılır.
- **Gizli bilgiler:** API anahtarları ve OAuth belirteçleri veritabanında şifreli tutulur (RankScope'ta `TOKEN_ENCRYPTION_KEY` ile). Tarayıcıya hiçbir zaman gönderilmez.
- **Yazma yetkisi yok:** Sistem siteye, CRM'e ve işletme profillerine **yalnızca okuma** yapar. Notlarınızdaki kapsam kararıyla uyumlu.
- **Barındırma:** `seo.bifiresomine.com` (ayrı alt alan adı, `noindex`, HTTPS, güvenlik başlıkları). Mevcut sunucuda pm2 ile web + worker çalışır.
- **Veritabanı:** Ayrı PostgreSQL (Neon). Zamana göre geri dönüş (PITR) + günlük `pg_dump` dışa yedek. Migration'lar sürümlü ve geri alma betikli olur.
- **İzleme:** Hata takibi (Sentry), çalışmayan zamanlayıcı işi için uyarı.

---

## 8. Arayüz notları

- **Kontrast:** Yardımcı metin rengi `#757974` açık zeminde ~4,5:1, yani sınırda. 10–11 px yazılarda bu oran yetersiz kalıyor. Küçük metin en az 12 px olmalı, renk bir ton koyulaştırılmalı.
- **İkonlar:** Unicode semboller (◫ ⌕ ✦) her cihazda aynı görünmüyor. Tutarlı bir ikon seti kullanılmalı.
- **Mobil:** Tablolar 620 px minimum genişlikle yatay kaydırma yapıyor. Telefonda kart görünümüne geçilmeli.
- **Durum gösterimleri:** "Veri yok", "bağlantı yok", "hata" ve "0" ayrı görsellerle gösterilmeli (demo bunu metinde söylüyor, arayüze de taşınmalı). Yükleme anları için iskelet ekranlar olmalı.
- **Koyu tema:** Yönetim paneli için isteğe bağlı, ama tasarım token'ları baştan buna uygun kurulmalı.
- **Logo:** Notlarda belirtildiği gibi onaylı logo dosyası gerekiyor.

---

## 9. Önerilen uygulama sırası (2 haftalık sprintler)

| Faz | İçerik | Çıktı |
|---|---|---|
| **0 — Hazırlık** | Kapsam onayı (`PROJECT_PLAN.md`), hesaplar (DataForSEO, GSC/GA4 erişimi, Bing), hedef kelime / konum / rakip listesi, veri modeli taslağı | Onaylı kapsam belgesi + ER diyagramı |
| **1a — Temel altyapı** | Repo + CI, Organization/Project/kullanıcı/rol, oturum + 2FA + giriş sınırı, audit log, şifreli gizli bilgi deposu, iş kuyruğu + worker, API kullanım/bütçe kaydı, Bifire tasarım sistemi + uygulama kabuğu (9 menü) | Giriş yapılabilen, boş ama çalışan panel |
| **1b — İlk veri** | Site dışa aktarım ucu + URL envanteri, GSC + GA4 + PSI bağlantıları, günlük kritik uyarılar | Sayfalar ekranı + ilk haftalık rapor (gerçek veriyle) |
| **2 — Sıralama ve görevler** | SERP + Maps takibi, kelime/URL detay sayfaları, görev → yeniden tarama → doğrulama, içerik takvimi (132–167) | Haftalık rapor v2, aylık PDF |
| **3 — GEO ve bağlantılar** | AI soru seti (LLM Responses), LLM Mentions pilotu, Bing AI CSV, backlink modülü, rakipler | GEO ekranı, rakip/backlink ekranları |
| **4 — İş sonuçları ve genişleme** | CRM özet bağlantısı, yorumlar / Business Data, marka anılmaları, Biwool ve Ares İzolasyon projelerinin eklenmesi | Aylık raporda dönüşüm zinciri, çok markalı kullanım |

Her fazın kabul testi: gerçek hesapla veri çekimi, rakamların kaynağıyla elle karşılaştırılması (örneğin GSC arayüzü ile sistem aynı tarih aralığında aynı tıklamayı göstermeli), maliyet kaydının doğruluğu.

---

## 10. Netleştirilmesi gerekenler

> **5 Aralık 2026:** Tüm sorular cevaplandı. Kararlar ve güncel kapsam için `docs/PROJECT_PLAN.md` §2'ye bakın. Bu bölüm tarihsel kayıt olarak duruyor.

1. ~~**Mimari:** RankScope çekirdeği üzerine mi, ayrı ürün mü?~~ → **Ayrı ürün** (4 Aralık 2026).
2. **Kullanıcılar:** Kaç kişi kullanacak, hangi roller gerekli? Raporu dışarıdan (ajans, yönetim) alacak biri var mı?
3. **Hedef liste:** Takip edilecek ilk 100 kelime, ölçüm konumları (İstanbul geneli + hangi ilçeler), mobil/masaüstü tercihi.
4. **Rakipler:** 3–5 ana rakip alan adı.
5. **Bütçe:** DataForSEO ve LLM sorguları için aylık tavan.
6. **Erişimler:** GSC ve GA4 mülklerine servis/OAuth yetkisi, Bing Webmaster doğrulaması, Google İşletme Profili'nin güncel doğrulama durumu.
7. **AI soru seti:** Haftalık test edilecek 20–30 soru (müşterinin gerçekten soracağı şekilde).

---

### Kaynaklar (dış doğrulama, 4 Aralık 2026)
- DataForSEO Backlinks / LLM Mentions fiyatlandırma: https://dataforseo.com/update/pricing-update-in-dataforseo-apis · https://dataforseo.com/help-center/backlinks-api-pricing-explained · https://dataforseo.com/help-center/llm-mentions-api-subscription-explained · https://dataforseo.com/pricing/ai-optimization/llm-mentions
- Bing Webmaster Tools AI Performance: https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview · https://blogs.bing.com/search/June-2026/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare
