#!/usr/bin/env bash
# Démarre Rehook à chaque ouverture du Codespace (arrière-plan, journal dans data/rehook.log).
# Le serveur tourne dans une boucle : après une mise à jour depuis l'outil (code de sortie 75), il redémarre tout seul.
mkdir -p data
if curl -sf http://localhost:3001/api/stats >/dev/null 2>&1; then
  echo "Rehook tourne déjà."
  exit 0
fi
# Mise à jour à chaque démarrage : arrêter puis rouvrir le Codespace suffit pour avoir la dernière version.
git pull --ff-only -q origin main 2>/dev/null || echo "Récupération de la dernière version impossible pour l'instant, on garde l'actuelle."
# L'interface est reconstruite dès qu'elle ne correspond plus au code présent (marqueur dans dist),
# que le code ait été récupéré ici ou par le bouton de synchronisation de l'éditeur.
version=$(git rev-parse HEAD 2>/dev/null)
construit=$(cat dist/.rehook-build 2>/dev/null)
if [ -n "$version" ] && [ "$version" != "$construit" ]; then
  echo "Nouvelle version : installation et construction (deux à trois minutes)."
  npm install --no-audit --no-fund
  npm run build && echo "$version" > dist/.rehook-build
fi
[ -d node_modules ] || npm install --no-audit --no-fund
[ -f dist/index.html ] || npm run build
# setsid détache vraiment le serveur : sans lui, Codespaces le tue quand la commande de démarrage se termine.
setsid nohup bash -c 'while true; do npm start >> data/rehook.log 2>> data/rehook.err.log; code=$?; [ "$code" = "75" ] || break; done' > /dev/null 2>&1 < /dev/null &
disown 2>/dev/null || true
for i in $(seq 1 90); do
  sleep 1
  if curl -sf http://localhost:3001/api/stats >/dev/null 2>&1; then
    echo "Rehook est lancé sur le port 3001 : onglet Ports, puis le globe de la ligne 3001."
    exit 0
  fi
done
echo "Rehook n'a pas démarré : regarde data/rehook.err.log"
