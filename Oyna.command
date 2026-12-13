#!/bin/zsh
# Dragon Realms'i başlatır: çift tıkla → yerel sunucu açılır → tarayıcıda oyun açılır.
cd "$(dirname "$0")"
PORT=8080
URL="http://127.0.0.1:$PORT"
# nvm ile kurulu Node'u da bul
[ -s "$HOME/.nvm/nvm.sh" ] && source "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
if command -v node >/dev/null 2>&1; then
  node tools/serve.mjs $PORT &
else
  echo "Node bulunamadı, Python sunucusu kullanılıyor."
  python3 -m http.server $PORT --bind 127.0.0.1 &
fi
SERVER=$!
sleep 1
open "$URL"
echo ""
echo "🐉 Dragon Realms açık: $URL"
echo "Oyunu kapatınca bu pencerede Ctrl+C'ye bas (ya da pencereyi kapat)."
trap "kill $SERVER 2>/dev/null" EXIT
wait $SERVER
