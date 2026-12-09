# Faz 4 — İşletme profili, CRM özeti, LLM Mentions pilotu, son QA · Uygulama Planı

> Sürüm 1.6 · 6 Aralık 2026 · Durum: **Adım 0–3 bitti (Adım 3 pilotu DataForSEO hesabı açılınca); Adım 4: QA, erişilebilirlik ve güvenlik bitti, yedek geri yükleme denemesi ayrı Neon dalını bekliyor**
> Üst belge: `docs/PROJECT_PLAN.md` §11 (Faz 4 — Genişleme). Faz 1–3 kodu tamamlandı; tarayıcı denemesi ve gerçek DataForSEO/Bing çağrıları bekliyor.

Kural değişmez: panel siteye, CRM'e ve işletme profiline **yazmaz**. Yalnız okur, ölçer, raporlar.

## 1. Hedef

| # | Paket | Kabul ölçütü |
|---|---|---|
| 0 | AI soru setini OpenAI ile üretme | OpenAI anahtarı panelden girilir; "AI ile soru öner" Bifire'ın kategori, kelime, rakip ve şehir bilgisinden aday sorular üretir; adaylar onaylanınca soru setine girer |
| 1 | İşletme profili + yorumlar (önce rakipler; Bifire profili açılınca o da) | Rakiplerin puanı, yorum sayısı ve eğilimi panelde; Bifire profili eklenince aynı ekranda karşılaştırma ve yeni 1–2 yıldızlı yorum uyarısı; haftalık/aylık rapora bölüm |
| 2 | CRM özet bağlantısı | Sayfa / sayfa türü / kaynak bazında talep sayısı panelde ve aylık raporda; panele hiçbir kişisel veri ve ticari tutar gelmiyor |
| 3 | LLM Mentions pilotu | Türkiye/Türkçe kapsamı ölçülmüş, maliyetiyle birlikte "devam / bırak" kararı yazılı |
| 4 | Son QA + yedekleme | Erişilebilirlik, mobil, güvenlik kontrol listesi tamam; Faz 1–3 ekranları tarayıcıda denenmiş; yedekten geri yükleme denemesi başarılı ve belgelenmiş |

## 2. Ön bilgiler (araştırma, 6 Aralık 2026)

- **Google Business Profile API** ücretsiz ama erişim Google Cloud projesi başına **elle onaylanır** (başvuru formu, inceleme 14 güne kadar; onaysız projede kota 0). Yorum ucu eski v4 API'de; bazı geliştiriciler temel onayın yorum ucunu açmadığını bildiriyor (resmî teyit yok). Hizmet hesabı kullanılamaz, profil yöneticisinin OAuth onayı gerekir. Yalnız kendi profilimizi okur; rakip profili yoktur. Artısı: profil performans metrikleri (arama/harita gösterimi, arama tıklaması, yol tarifi, web sitesi tıklaması) yalnız buradan gelir.
- **DataForSEO Business Data** onay istemez, mevcut DataForSEO hesabıyla hemen çalışır, **rakip profillerini de** okur. Fiyat: profil bilgisi standart kuyrukta ≈ 0,0015 USD/profil; yorumlar ≈ 0,00075 USD / 10 yorum. Performans metrikleri yoktur.
- **LLM Mentions** (DataForSEO): 0,1 USD/istek + 0,001 USD/satır. Belgeye göre ChatGPT verisi yalnız ABD/İngilizce; Google AI Overview tüm listelenen konumlarda. Yani Türkiye için pilot fiilen **AI Overview'da anılma** ölçer. Desteklenen konum/dil listesi ücretsiz uçtan doğrulanacak.
- **CRM:** site formları CRM'e `sourcePath` (formun gönderildiği sayfa) ile gidiyor ve CRM bunu talep kaydında saklıyor. Bu yüzden "hangi sayfa talep getirdi" sorusu kişisel veri taşımadan cevaplanabilir. `utm` alanı CRM'de var ama doldurulmuyor.

## 3. İş paketleri (her adım sonunda gösterim + onay)

### Adım 0 — AI soru setini OpenAI ile üretme (≈ 1 iş günü, 6 Aralık 2026 isteği)
- Ayarlar › Entegrasyonlar'a **OpenAI** kartı: API anahtarı şifreli saklanır (diğer sırlar gibi), "Bağlantıyı test et" ücretsiz model listesiyle doğrular. Model adı ayarlardan değiştirilebilir.
- AI Görünürlüğü › Sorular'a **"AI ile soru öner"**: girdi olarak Bifire'ın sayfa türleri ve kategori adları, takip edilen kelimeler (ilk 50), rakip adları, şehir/bölge ve soru niyetleri (marka, kategori, bilgi, yerel) verilir. Model, gerçek bir kullanıcının ChatGPT/Gemini'ye yazacağı biçimde Türkçe aday sorular döndürür (yapılandırılmış JSON, niyet etiketiyle).
- Adaylar **otomatik eklenmez**: liste halinde gösterilir, mevcut sorularla tekrar eden (normalize edilmiş) olanlar işaretlenir, seçilenler "AI önerisi" kaynağıyla soru setine girer. Aktif soru üst sınırı (60) ve aylık AI test maliyeti tahmini korunur.
- Her üretimin token kullanımı ve tahmini maliyeti kaydedilir; tek seferde en fazla 40 aday; dakikalık oran sınırı. Anahtar yoksa düğme yerine "OpenAI bağlı değil" yazar; mevcut sabit öneri seti yedek olarak kalır.

**Durum (6 Aralık 2026): bitti.**
- Kod: `src/lib/providers/openai.ts` (Chat Completions + strict json_schema, temperature yok, test = `/v1/models`), `src/lib/ai/generate.ts` (istem, şema, ayıklama, maliyet), `src/lib/services/prompt-generation.ts` (bağlam, üretim, doğrulama, bekleyen adaylar), Sorular sayfasında "AI ile soru öner" kartı, Entegrasyonlar'da OpenAI kartı (kurulum adımları, kaydedince doğrulama, model + 1M token fiyatı ayarı; varsayılan gpt-5-mini, 0,25 / 2 USD).
- Kurallar: marka geçen soru BRAND seçili değilse atılır (kendiliğinden anılma ölçümü bozulmasın), listede olan adaylar "Listede var" işaretli gelir, eklenen adaylar `AI önerisi` kaynağıyla girer, 60 aktif soru sınırı korunur. Başarısız çağrılar da token/maliyetle kaydedilir (`api_usage` sağlayıcı OPENAI).
- Migration `20261207100000_openai_prompt_drafts` (yalnız ekleme) uygulandı. Testler 180 (11 yeni), sahte OpenAI sunucusuyla atılabilir projede 16/16; tarayıcı kontrolü Adım 4'e kaldı (önizleme sunucusu sınırı doluydu).

### Ek — DataForSEO'yu müşterinin kendisinin bağlaması (6 Aralık 2026 isteği, bitti)
- DataForSEO kartında adım adım kurulum (hesap aç → bakiye yükle → API Access'ten login + API parolası → Kaydet) ve bağlantılar.
- Kaydet'e basınca bağlantı **hemen doğrulanır** (ayrı test tıklaması gerekmez), bakiye okunur, durum Çalışıyor olur. Sonuç mesajı kaç ücretli işin devreye girdiğini ya da bakiye eşiğin altındaysa beklemede olduğunu söyler.
- Kartta "Bu bağlantıyla çalışan işler" listesi: sıralama, AI testi, backlink, bağlantı fırsatları, kelime fırsatları, arama hacmi, bakiye kontrolü; her birinin takvimi ve sonraki çalışma zamanı. Zamanlanmış işler zaten anahtar yokken atlanıyordu; anahtar doğrulanınca kendi takvimlerinde kendiliğinden çalışır. İlk ölçüm beklenmeden Zamanlayıcılar › Şimdi çalıştır ile başlatılabilir.
- Deneme: sahte DataForSEO sunucusuyla atılabilir projede 6/6 (anahtarsız, yanlış anahtar, doğru anahtar, düşük bakiye).

### Adım 1 — İşletme profili ve yorumlar (≈ 3 iş günü)
- **Kaynak (karar):** DataForSEO Business Data. Bifire profili henüz açık değil: şimdilik yalnız rakip profilleri izlenir; Bifire profili açılınca Ayarlar'dan eklenir ve aynı akışa girer (yorum listesi ve uyarı Bifire içindir, o zamana kadar boş durum gösterilir). GBP API daha sonra ayrı küçük iş olarak değerlendirilir.
- Profil eşleme: Ayarlar'da Bifire ve her rakip için profil adı/adresi ya da Google `cid`/`place_id` girilir; ilk çekimde bulunan profil gösterilip onaylatılır (yanlış işletmeyi izlememek için).
- Haftalık iş `gbp.weekly` (ücretli, pazar 06:00): Bifire + en fazla 5 rakip profil bilgisi (puan, yorum sayısı, kategori, çalışma saatleri, fotoğraf sayısı, doğrulanmış mı). Yorumlar: Bifire için yalnız son çekimden beri yeni olanlar (en yeni sıralı, ilk çekimde son 200); rakipler için yalnız puan/sayı.
- Ekran: **Yerel › İşletme profili** — Bifire kartı, rakip tablosu (puan, yorum, son 30 günde yeni yorum), puan eğilimi, yorum listesi (yıldız süzgeci, "yanıtlanmamış" işareti, yanıt panelde yazılmaz — Google'da yazılır, bağlantı verilir).
- Uyarı: yeni 1–2 yıldızlı yorum → kritik değil, "yüksek" uyarı + e-posta. Haftalık rapor v4: yeni yorumlar ve puan değişimi. Aylık rapor v3: puan eğilimi + rakip karşılaştırması. Genel analize "Yerel görünürlük" bölümü.
- Tahmini maliyet: 6 profil × 4 hafta × 0,0015 + yorumlar ≈ **0,05–0,10 USD/ay**.

**Durum (6 Aralık 2026): bitti.** Uygulamada plandan farklar:
- Profil eşleme Ayarlar yerine **Yerel › İşletme profili ve yorumlar** sekmesinde (profil, sonucun gösterildiği yerde eklenir ve onaylanır). Girdi: Haritalar bağlantısı (uzun ya da "Paylaş" kısa bağlantısı `maps.app.goo.gl` — yalnız bu alan adı açılır), `cid:…`, `place_id:…` ya da ad + şehir. Bulunan işletme "Onay bekliyor" kartında gösterilir; onaylanmadan haftalık çekime girmez.
- Profil bilgisi **canlı uçla** alınır (`my_business_info/live`, profil başı 0,0054 USD; standart kuyruk 0,0015 ama ayrı toplama adımı gerektirir). Yorumlar standart kuyrukta (`reviews/task_post` → 5 dk sonra `gbp.collect`), en yeniden eskiye; ilk çekim 200, sonra haftada 30 yorum. Tahmini maliyet 6 profil + Bifire yorumları ≈ **0,15 USD/ay** (planda 0,05–0,10 yazıyordu).
- Uyarı: yanıtsız, son 30 günde yayımlanmış 1–2 yıldızlı yorum → "Yüksek" uyarı + e-posta (eski yorumlar ilk çekimde uyarı açmaz). Sahibi yanıtlayınca uyarı kapanır. Yorum yazarının adı saklanmaz, yalnız baş harfleri.
- Raporlar: haftalık v4 ve aylık v3'e "İşletme profili ve yorumlar" bölümü; genel analiz v2'ye "Yerel görünürlük" bölümü + güçlü/zayıf yön kuralları (rakip ortalamasına göre puan ±0,2; yanıtsız düşük puanlı yorum).
- Kod: `src/lib/gbp/core.ts`, `src/lib/providers/dataforseo-business.ts`, `src/lib/services/gbp.ts`, `src/lib/services/gbp-view.ts`, `src/lib/reports/faz4-sections.ts`, `src/app/(app)/yerel/{tabs,forms,actions}.tsx`, `yerel/isletme-profili/page.tsx`. Zamanlayıcı `gbp-weekly` pazar 06:00 (seed çalıştırıldı). Migration `20261207120000_gbp_profiles` (yalnız ekleme) uygulandı.
- Doğrulama: 194 test (14 yeni), sahte DataForSEO sunucusuyla atılabilir projede 22/22 (e-posta kapalı), lint + build temiz. Tarayıcı kontrolü Adım 4'te; gerçek veri DataForSEO hesabı açılınca.

### Adım 2 — CRM özet bağlantısı (≈ 3 iş günü, CRM reposunda da değişiklik)
- **CRM tarafı (Bifire-CRM reposu):** salt okunur, HMAC imzalı `GET /api/v1/seo/summary?from=&to=` (site dışa aktarım ucuyla aynı desen, `SEO_SUMMARY_ENABLED` bayrağıyla kapalı gelir). Yalnız toplam döner: gün × kaynak (form/Instagram/WhatsApp/telefon…) × form türü × `sourcePath` için **talep sayısı**. Teklif, satış aşaması ve tutar dönmez (karar: bu panel SEO/GEO içindir). Ad, telefon, e-posta, mesaj **asla** dönmez.
- **Panel tarafı:** günlük iş `crm.summary` (ücretsiz, 08:00) son 35 günü çekip gün bazında yeniden yazar. Ekranlar: Sayfalar detayında "Bu sayfadan gelen talep", sayfa listesinde "Talep (28 g)" sütunu, Genel Bakış'ta "Siteden gelen talep" KPI'ı. Aylık rapor: sayfa türüne göre talep ve dönüşüm; genel analiz: "Talep getiren sayfalar".
- Gerçek veri için CRM'in canlıda yeni sürümle kurulması gerekir (kurulum sizde).

**Durum (6 Aralık 2026): bitti — kod + iki taraflı deneme; CRM'de commit/deploy yok.**
- CRM: `src/app/api/v1/seo/summary/route.ts` (GET; kapalıyken 404, sır yoksa 503; imza `X-Bifire-*`, imzalanan metin `GET <yol+sorgu>`; nonce tekrarı `webhook_nonces` tablosunda `seo:` önekiyle; hatalı istek IP başına 10 dakikada 30 ile sınırlı; aralık en fazla 400 gün). Saf modül `src/lib/integrations/seo-summary.ts` (İstanbul günü, yol sadeleştirme, toplama). Sayılan talepler: RECEIVED + CONVERTED (mükerrer ve elenen hariç). `src/proxy.ts`'te uç oturumsuz listeye eklendi; `.env.example`'a `SEO_SUMMARY_ENABLED=false` + `SEO_SUMMARY_SECRET`. 6 yeni test (CRM toplam 85). Sorgu CRM veritabanında salt okunur oturumla denendi (yalnız sayı yazdırıldı). **CRM'de yeni migration yok.**
- Panel: `IntegrationKind.CRM` + `crm_days` tablosu (migration `20261207140000_crm_days`, yalnız ekleme, uygulandı). "Bifire CRM" kartı: adres + paylaşılan sır (kaydedince doğrulanır), "Yeni sır üret", "Talepleri şimdi çek". İş `crm.summary` her gün **07:50** (pazartesi 08:00 haftalık rapordan önce bitsin diye 08:00 yerine), ücretsiz; son 35 günü siler ve yeniden yazar (CRM'de sonradan mükerrer işaretlenenler düzelir). CRM'e ulaşılamazsa eski veri korunur, kartta ve Genel Bakış'ta hata görünür.
- Ekranlar: Genel Bakış "Siteden gelen talep · son 28 gün" kartı (siteden / tüm kanallar, önceki 28 güne göre, kanal dağılımı); Sayfalar listesinde "Talep (28 g)"; sayfa detayında "Bu sayfadan gelen talep" (28 gün, form türü, 12 haftalık grafik, 100 organik tıklama başına talep). Kurulum adımlarına "Bifire CRM talep özeti" eklendi.
- Raporlar: aylık v4 "Talepler (CRM)" (siteden / tüm kanallar, sayfa türüne göre talep, organik tıklama ve 100 tıklama başına talep — yaklaşık, talep tüm kanallardan gelir); genel analiz v3 "Talep getiren sayfalar" (son 30 gün, ilk 15 sayfa) + güçlü/zayıf yön kuralı. Oran için GA4 yerine Search Console kullanıldı (GA4 çerez onayı yüzünden eksik sayar).
- Kod: `src/lib/crm/core.ts`, `src/lib/providers/crm.ts`, `src/lib/services/crm.ts`, `src/lib/services/crm-view.ts`, `src/lib/reports/crm-sections.ts`.
- Doğrulama: panel 203 test (9 yeni); iki taraflı deneme — panelin gerçek işi, CRM'in kendi imza doğrulama ve toplama koduyla çalışan sahte CRM'e karşı, atılabilir projede 23/23 (yanlış sır, kapalı uç, pencere dışı gün, çift sayım, yol sadeleştirme, ekran ve rapor verisi); temizlik 0 satır. Lint + build temiz. Tarayıcı kontrolü Adım 4'te.
- **Canlıya alma (sizde):** CRM'in bu sürümünü kurun → panelde "Yeni sır üret" → CRM `.env`: `SEO_SUMMARY_ENABLED=true`, `SEO_SUMMARY_SECRET=<sır>` → `pm2 restart --update-env` → panelde CRM adresini kaydedin.

### Adım 3 — LLM Mentions pilotu (≈ 1 iş günü)
- Ücretsiz uçtan Türkiye/Türkçe desteği kontrol edilir. Destek varsa tek seferlik pilot: 10 hedef kelime + marka adı ile `llm_mentions/search/live` (≈ 1–2 USD, tahmin ekranında onayla).
- Çıktı: AI Görünürlüğü › "AI Overview anılmaları (pilot)" ekranı + `docs/LLM_MENTIONS_PILOT.md` (kaç sonuç, Bifire/rakip anılma, maliyet, öneri). Sürekli iş **açılmaz**; devam kararı sizde.

**Durum (6 Aralık 2026): araç bitti — kod + sahte sunucuyla deneme; gerçek pilot DataForSEO hesabı açılınca.**
- Belge doğrulaması: `search/live` "legacy" → `search_mentions/live` kullanıldı; kapsam ucu `locations_and_languages` ücretsiz; fiyat 0,1 USD/görev + 0,001 USD/satır, taahhüt yok.
- Akış: AI Görünürlüğü › **AI Overview (pilot)** sekmesi. "Kapsamı kontrol et (ücretsiz)"; pilot formu (en fazla 10 kelime + marka + alan adı, satır sınırı 20, canlı tahmin, onay kutusu zorunlu, en fazla 1,44 USD). Başlamadan önce kapsam yeniden kontrol edilir; Türkiye/Türkçe google yoksa ücretli istek atılmaz. Bakiye eşiği + tek çalıştırma üst sınırı + aynı anda tek pilot. İş `mentions.pilot` (ücretli, zamanlanmış değil); sorgu gönderilmeden `postedAt` yazılır, yarıda kalan sorgu ikinci kez ödenmez; kimlik/bakiye hatasında kalanlar denenmez.
- Veri: migration `20261207160000_llm_mentions_pilot` (yalnız 3 yeni tablo, uygulandı). Anılma analizi haftalık AI testindeki kural tabanlı eşleştirme.
- Kod: `src/lib/providers/dataforseo-mentions.ts`, `src/lib/services/mentions-pilot.ts`, `src/app/(app)/ai-gorunurlugu/ai-overview/{page,pilot-form}.tsx`, eylemler `ai-gorunurlugu/actions.ts`.
- Doğrulama: 210 test (7 yeni); sahte DataForSEO sunucusuyla atılabilir projede 18/18 (bakiye yok, kapsam yok → yalnız ücretsiz çağrı, tekrar kelime, süren pilot, gerçek cost toplamı, anılma/kaynak analizi, sonuçsuz kelime, hata kodu, yarıda kalan sorgu); temizlik 0 satır, geçici bakiye satırı kimlikle silindi. Lint + build temiz. Tarayıcı kontrolü Adım 4'te.
- `docs/LLM_MENTIONS_PILOT.md`: yöntem, maliyet, karar ölçütü; sonuç bölümü ilk çalıştırmadan sonra doldurulacak.

### Adım 4 — Son QA, güvenlik ve yedekleme (≈ 3 iş günü)
- **Tarayıcı QA:** Faz 1–4 tüm ekranlar (bekleyen Faz 2 Adım 2–3 ve Faz 3 dahil) geçici QA kullanıcısıyla; 375 px ve 1440 px, açık/koyu tema; sonra QA verisi ve `scripts/_qa_ui.ts` silinir.
- **Erişilebilirlik:** axe taraması, klavyeyle gezinme ve odak görünürlüğü, form etiketleri ve hata mesajları, kontrast 4,5:1, %200 yakınlaştırma.
- **Güvenlik:** `npm audit`, güvenlik başlıkları ve CSP, rol testleri (salt okur kullanıcı hiçbir eylemi çalıştıramaz), oran sınırları, sır taraması (repo ve loglar), HMAC uçlarında süre/tekrar koruması. Çıktı `docs/SECURITY_AUDIT.md`.
- **Yedekleme:** `pg_dump` ile tam yedek → ayrı, geçici bir veritabanına geri yükleme → tablo bazında satır sayısı ve örnek kayıt karşılaştırması → geçici veritabanı silinir. Neon'un zaman noktasına dönüş (PITR) süresi belgelenir. Çıktı `docs/BACKUP.md` (sunucuda günlük `pg_dump` + saklama süresi önerisiyle).

**Durum (6 Aralık 2026): QA, erişilebilirlik ve güvenlik bitti; geri yükleme denemesi bekliyor.**
- Tarayıcı QA üretim derlemesinde (`next build` + `next start`): 39 ekran × 1440/375 px × açık/koyu = 156 kombinasyon. Hepsinde HTTP 200, konsol hatası yok, yatay taşma yok.
- Erişilebilirlik: axe (WCAG 2.1 A/AA) 156 kombinasyonda 0 ihlal; klavyeyle her ekranda ilk Tab "İçeriğe geç", tüm odaklar görünür, adsız denetim yok; 320 px'te (%400 yakınlaştırma eşdeğeri) taşma yok.
- QA'da bulunup düzeltilenler:
  - Sunucu sayfaları giriş alanı sınıfını istemci modülünden alıyordu; 8 ekranda arama/filtre alanları stilsizdi. Sınıf `src/components/ui/input-class.ts`'e taşındı.
  - Anahtar Kelimeler'deki CSV bağlantısı Next tarafından önceden yüklenmeye çalışılıp askıda kalıyordu; düz bağlantı yapıldı.
  - Tablolar dar ekranda sayfayı 34 px taşırıyordu ve klavyeyle kaydırılamıyordu; düzeltildi.
  - Kontrast: açık temada vurgu düğmesi (3,8:1 → 6,2:1) ve giriş ekranı üst yazısı (3,8:1 → 7,3:1).
  - Bağlantılarda geçersiz `aria-pressed` → `aria-current`; metin içi bağlantı altı çizili.
- Güvenlik: `docs/SECURITY_AUDIT.md`. Salt okur kullanıcıyla 76 yönetici eyleminin 76'sı doğrudan çağrıda reddedildi. Açık yüksek/orta bulgu yok.
- QA verisi ve `scripts/_qa_ui.ts` silindi.
- Yedek: tam `pg_dump` alındı (1,5 MB, 69 tablo, 13 sn). Geri yükleme ve karşılaştırma betiği hazır; ayrı Neon dalının adresi `.env.restore` dosyasına girilince çalışacak. `docs/BACKUP.md` (PITR, günlük `pg_dump` 14 gün + 8 hafta, geri yükleme prosedürü) ve `deploy/pg-backup.sh` yazıldı; yalnız §5.2 deneme sonucu eksik.

## 4. Veri modeli eklemeleri (yalnız ekleme)
- `gbp_profiles` (proje, rakip kimliği ya da Bifire, cid/place_id, ad, adres, onaylandı mı), `gbp_snapshots` (profil, tarih, puan, yorum sayısı, kategori, foto sayısı, ham JSON), `gbp_reviews` (profil, Google yorum kimliği tekil, yıldız, metin, tarih, yanıt var mı, yazar baş harfleri).
- `crm_daily` (gün, kaynak, form türü, sayfa yolu, talep sayısı; gün+kaynak+tür+yol tekil).
- Adım 0: `AiPromptSource` listesine `AI_SUGGESTED`; `ai_prompt_drafts` (üretim kimliği, metin, niyet, tekrar mı, kabul edildi mi) ve üretim kaydı (model, token, tahmini USD). Entegrasyon türüne `OPENAI`.
- `llm_mention_runs` / `llm_mention_rows` (pilot).

## 5. Kararlar (6 Aralık 2026)
1. **İşletme profili:** Bifire profili henüz açık değil → DataForSEO ile rakip profilleri; Bifire açılınca eklenir.
2. **CRM özeti:** yalnız talep sayıları (sayfa / kaynak / form türü). Teklif, satış aşaması ve tutar yok — panel SEO/GEO içindir.
3. **Yedek geri yükleme:** ayrı bir Neon dalı; adresi Adım 4'te sizden istenecek (panel veritabanına dokunulmaz).
4. **Sıra:** 0 (OpenAI ile soru üretimi, sonradan eklendi) → 1 → 2 → 3 → 4.

## 6. Sizden gerekenler
- Adım 0: OpenAI API anahtarı (Ayarlar › Entegrasyonlar › OpenAI; panelden girilir, sohbete yazılmaz).
- İzlenecek rakip profilleri (Maps linki; yoksa rakip adı ve alan adından aranıp onayınıza sunulur). Bifire profili açılınca linki.
- Adım 4: geri yükleme denemesi için ayrı Neon dalının bağlantı adresi.
- CRM: yeni sürümün canlıya kurulumu ve iki tarafa aynı imza anahtarının yazılması.
- DataForSEO hesabı ve bakiye (Faz 2'den beri bekliyor). Kurulum artık kartta adım adım; kaydedince kendiliğinden devreye girer.

## 7. Kapsam dışı
Yorumlara panelden yanıt yazma, profil düzenleme, CRM'e yazma, kişi bazında CRM verisi, sürekli LLM Mentions takibi (pilot sonucu ayrı karar).

## 8. Riskler
| Risk | Önlem |
|---|---|
| Yanlış işletme profili izlenir | İlk çekimde bulunan profil gösterilip onaylanır |
| DataForSEO yorum verisi gecikmeli/eksik olabilir | Kaynak ve çekim tarihi her ekranda; GBP API onayı gelirse Bifire yorumları oradan |
| CRM canlıda eski sürüm | Uç bayrakla kapalı gelir; panel "CRM bağlı değil" der, uydurma rakam üretmez |
| LLM Mentions Türkiye kapsamı zayıf | Pilot tek seferlik ve tavanlı; sürekli iş açılmaz |

## 9. Kaynaklar
- Google, Business Profile API önkoşulları: https://developers.google.com/my-business/content/prereqs
- Google, Business Profile API SSS: https://developers.google.com/my-business/content/faq
- DataForSEO, Google My Business API: https://dataforseo.com/apis/business-data-api/google-my-business
- DataForSEO, Google Reviews API fiyatı: https://dataforseo.com/pricing/business-data/google-reviews-api
- DataForSEO, LLM Mentions genel bakış: https://docs.dataforseo.com/v3/ai_optimization/llm_mentions/overview/
- DataForSEO, LLM Mentions fiyatı: https://dataforseo.com/pricing/ai-optimization/llm-mentions
