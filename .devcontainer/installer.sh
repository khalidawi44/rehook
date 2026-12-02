#!/usr/bin/env bash
# Préparation d'un Codespace : dépendances, navigateur de la découverte, interface compilée.
set -e
npm install --no-audit --no-fund
npx playwright install --with-deps chromium || echo "Navigateur de découverte non installé : la découverte TikTok attendra."
npm run build
[ -f .env ] || cp .env.example .env
echo "Rehook est prêt."
