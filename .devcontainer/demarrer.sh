#!/usr/bin/env bash
# Démarre Rehook à chaque ouverture du Codespace (arrière-plan, journal dans data/rehook.log).
mkdir -p data
if curl -sf http://localhost:3001/api/stats >/dev/null 2>&1; then
  echo "Rehook tourne déjà."
  exit 0
fi
[ -f dist/index.html ] || npm run build
nohup npm start > data/rehook.log 2> data/rehook.err.log &
for i in $(seq 1 60); do
  sleep 1
  if curl -sf http://localhost:3001/api/stats >/dev/null 2>&1; then
    echo "Rehook est lancé sur le port 3001 : onglet « Ports », clique sur l'adresse de la ligne Rehook."
    exit 0
  fi
done
echo "Rehook n'a pas démarré : regarde data/rehook.err.log"
