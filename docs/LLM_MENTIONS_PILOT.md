# LLM Mentions pilotu (Faz 4 Adım 3)

> 6 Aralık 2026 · Durum: **araç hazır, pilot henüz çalıştırılmadı** (DataForSEO hesabı açılmadı). Sonuç bölümü ilk çalıştırmadan sonra doldurulacak.

## Ne ölçülüyor

DataForSEO LLM Mentions, yapay zekâ yanıtlarından oluşan hazır bir veritabanıdır; soruyu biz sormayız, sağlayıcının topladığı yanıtlarda arama yaparız. Bu, AI Görünürlüğü ekranındaki haftalık testten (LLM Responses: kendi 30 sorumuzu 4 modele canlı sorma) farklıdır.

- **Kapsam:** Belgeye göre ChatGPT verisi yalnız ABD/İngilizce. Türkiye/Türkçe için anlamlı olan tek platform **Google AI Overview**.
- **Kapsam kontrolü:** `GET /v3/ai_optimization/llm_mentions/locations_and_languages` — **ücretsiz**. Ekrandaki "Kapsamı kontrol et" düğmesi ve pilot başlamadan önce otomatik olarak çağrılır. Türkiye (2792) + Türkçe (tr) için `google` platformu yoksa **hiç ücretli istek atılmaz**.
- **Arama:** `POST /v3/ai_optimization/llm_mentions/search_mentions/live` (eski `search/live` ucu "legacy" olduğu için kullanılmadı).

## Pilotun sorguları

| Tür | Hedef | Ne döner |
|---|---|---|
| Soruda kelime | Seçilen en fazla 10 kelime (varsayılan: hacmi en yüksek takip edilen 10 kelime) | Sorusunda bu kelime geçen AI Overview yanıtları; her yanıtta Bifire ve takip edilen rakiplerin anılıp anılmadığı ve kaynak gösterilip gösterilmediği |
| Yanıtta marka | Marka adı (AI Ayarları'ndaki ilk yazım) | Yanıtında "Bifire" geçen tüm sorular |
| Kaynakta alan adı | bifiresomine.com (alt alan adları dahil) | Kaynaklarında Bifire sitesi gösterilen yanıtlar |

Sorgu başına en fazla 20 satır, AI arama hacmine göre azalan. Anılma analizi haftalık AI testindekiyle aynı kural tabanlı eşleştirmedir (yapay zekâ kullanılmaz).

## Maliyet

0,1 USD / sorgu + 0,001 USD / satır (DataForSEO fiyat sayfası, Aralık 2026; abonelik ya da taahhüt yok).
En fazla 12 sorgu × (0,1 + 20 × 0,001) = **en fazla 1,44 USD**. Gerçek ücret dönen satır sayısına göredir. Tahmin ekranda gösterilir; onay kutusu işaretlenmeden pilot başlamaz. Bakiye eşiği ve tek çalıştırma üst sınırı (Ayarlar › Bakiye) burada da geçerlidir.

## Güvenceler

- Zamanlanmış iş **yok**; her çalıştırma yöneticinin onayıyla başlar.
- Aynı anda tek pilot. Her sorgu gönderilmeden hemen önce işaretlenir; iş yarıda kesilip yeniden denenirse aynı sorgu ikinci kez ödenmez.
- Kimlik ya da bakiye hatasında kalan sorgular denenmez.

## Nasıl çalıştırılır

1. DataForSEO bağlı ve bakiyesi okunmuş olmalı (Ayarlar › Entegrasyonlar).
2. AI Görünürlüğü › **AI Overview (pilot)** › "Kapsamı kontrol et (ücretsiz)".
3. Destek varsa kelimeleri seçin, tahmini onaylayıp "Pilotu çalıştır". Sonuç bir iki dakikada aynı sayfada görünür.

## Sonuç (ilk çalıştırmadan sonra doldurulacak)

- Kapsam kontrolü: Türkiye/Türkçe Google AI Overview yanıt sayısı = …
- Kelime sorgularında gelen yanıt: … / en fazla 200; Bifire anılan: …; Bifire kaynak: …
- Yanıtında marka geçen soru: …; kaynakta bifiresomine.com: …
- Öne çıkan rakipler: …
- Gerçek maliyet: … USD

## Karar ölçütü (öneri)

- **Devam:** kelime sorgularının en az yarısında yanıt geliyor ve Bifire ya da rakipler anılıyorsa → aylık tek çalıştırma (≈ 1,5 USD/ay) aylık rapora eklenebilir.
- **Bırak:** yanıtların çoğu boşsa Türkçe kapsam zayıftır; ana GEO göstergesi haftalık LLM Responses testi ve Bing AI raporu olarak kalır.
