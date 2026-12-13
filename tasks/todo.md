# Dragon Realms — Tarayıcı Prototipi (Three.js) Planı

Kaynak: DragonRealms_EXLORD_GAMES Unity/C# başlangıç paketi (dokunulmaz).
Hedef: Derleme gerektirmeyen, çevrimdışı çalışan, Three.js ile tarayıcıda oynanır ilk sürüm.

## Mimari
- `index.html` + ES modülleri, importmap ile `vendor/three/` (r187, yerel kopya). `python3 -m http.server` ile açılır.
- `js/config.js` Unity sabitleri · `js/data/catalog.js` 486 ejderha · `js/models/dragon.js` prosedürel ejderha üretici
- `js/world/*` biyomlar (gökyüzü, arazi, su, dekor, parçacıklar) · `js/game/*` oyuncu, avcılar, yiyecek, kaçış kapısı, yetenekler
- `js/ui/*` HUD, menü, hangar/mağaza · `js/audio.js` WebAudio ile sentezlenen sesler (dosya yok) · `js/save.js` localStorage

## Doldurulan açık noktalar (kararlar)
- Kamera: README'deki birinci şahıs varsayılan; V ile 3. şahıs takip kamerası (modeller görünsün diye).
- Can = dayanıklılık (stamina). Avcılar zıpkın atar/çarpar → "Yakalandın!" (çocuk dostu oyun sonu).
- Koşu (run) mantığı: yiyecek altını "çanta"ya girer; kaçış kapısından geçince hepsi + bonus kasaya. Yakalanırsan yarısı kalır.
- Saldırı: sol tık / F ateş topu. Q = ejderhanın katalog yeteneği (9 yeteneğin hepsi). E = kükreme (yakındaki avcıları iter).
- Alçalma Ctrl yerine **C** (Ctrl+W sekmeyi kapatır). Space yüksel, Shift hızlan. Fare: pointer lock ile yönlendirme.
- Unity hataları düzeltildi: güç ejderha `power` değerinden gelir (id'den değil); mağazada sahip olunanlar listesi var, geri dönüş serbest.
- Ekonomi: biyom çarpanı + avcı avlama ödülü + kaçış bonusu, ödüller ejderha gücüyle ölçeklenir (486'ya ulaşılabilir olsun).
- Dil: Türkçe arayüz, EXLORD GAMES açılış ekranı.

## Adımlar
- [x] 1. İskelet: index.html, importmap, renderer, bloom, döngü, Playwright ekran görüntüsü düzeneği
- [x] 2. Ejderha üretici (5 kanat × 9 boynuz × 18 renk, nadirlik efektleri) + `?gallery` sayfası, ekran görüntüsüyle iterasyon
- [x] 3. Kış Ormanı biyomu (arazi, çam ormanı, donmuş göl, kar, aurora) + uçuş kontrolcüsü + kameralar
- [x] 4. Yiyecek, kaçış kapısı, avcılar (2 sınıf, modelli), hasar, ateş topu, yetenekler, HUD
- [x] 5. Ana menü, hangar/mağaza (3D önizleme, filtre), kayıt sistemi, oyun sonu ekranları
- [x] 6. Diğer biyomlar: Volkan, Gökyüzü Adaları, Okyanus, Uzay
- [x] 7. Ses (sentez): rüzgâr, kanat, kükreme, uyarı, ödül, ateş, müzik dronu
- [x] 8. Dokunmatik kontroller (temel), ayarlar (hassasiyet, kalite, ses)
- [x] 9. Cila + tam Playwright testi (her biyom, mağaza, oyun sonu, konsol hatası yok) + README

## İnceleme (13.12.2026)

**Not:** Kullanıcı "açık noktaları kendin doldur" dediği için plan onayı beklenmeden uygulamaya geçildi.

### Yapılanlar
- 486 ejderhanın tamamı prosedürel olarak üretiliyor (kemikli gövde + 5 kanat × 9 boynuz × 18 renk, nadirlik efektleri).
- 2 avcı sınıfı (pervaneli avcı, zıpkın zeplini) modelli ve yapay zekâlı. 9 yeteneğin hepsi çalışıyor.
- 5 diyar: Kış Ormanı, Okyanus, Gökyüzü Adaları, Volkan, Uzay.
- Menü, 3D vitrin, hangar/mağaza (filtre + satın alma), ayarlar, yardım, HUD + radar, sonuç ekranları, dokunmatik kontroller.
- Sentezlenmiş sesler ve müzik, localStorage kaydı.
- Unity'deki iki hata düzeltildi: güç ejderha id'sinden alınıyordu; mağaza sadece "ileri" satın almaya izin veriyordu.

### Doğrulama (Playwright: Chromium + WebKit)
- Menü/hangar/satın alma, 5 diyar, duraklat → kontroller → devam, yakalanma, kaçış, tekrar uçuş, menüye dönüş: iki motorda da konsol hatası yok.
- Otopilot ile yeni oyuncu (#1, Kış Ormanı, sadece klavye): 1. deneme 43 sn'de yakalandı → avcı baskısı azaltıldı → kaçış 65 sn, 309 altın. Volkan #1: 52 sn'de kaçış. Uzay #150: kaçış, ama zorlayıcı.
- Fare: sağa hareket → sağa dönüş, yukarı → burun yukarı. Dokunmatik joystick emülasyonla doğrulandı.
- Retina (DPR 2) ~60 FPS.
- Bellek: 5 ardışık uçuşta sızıntı yok. Düzeltilen sızıntılar: SkinnedMesh iskelet dokusu, klonlanmış dokular, yok edilen avcı geometrileri.

### Bulunan ve düzeltilen hatalar
- Duraklat → Kontroller ekranı uçuşu kaydetmeden siliyordu → `help-back` eylemi eklendi, duraklatılmış oyun asla kapatılmıyor.
- Ateş tuşu basılıyken enerji hiç dolmuyordu → ateş, enerji gecikmesini sıfırlamıyor.
- Takip kamerasında ejderha nişangâhı kapatıyordu → kamera yükseltildi.
- Birinci şahıs kamera kafanın içindeydi → göz noktası yeniden konumlandı, kamera hafif aşağı eğik, burun görünüyor.

### Bilinen sınırlar
- Gerçek telefon/tablette denenmedi (sadece emülasyon).
- Safari, WebKit motoruyla test edildi; gerçek Safari'de fare kilidi ve ses ilk tıklamadan sonra başlar.
