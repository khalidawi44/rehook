# Règles du projet Rehook

**À chaque début de session : lire `docs/MEMOIRE.md`** (décisions, faits vérifiés, chemins, à faire). **À chaque décision de Fabrice ou fait nouveau vérifié : le noter dans `docs/MEMOIRE.md`, commité et poussé dans le même geste.** C'est la mémoire du projet, celle de la conversation s'efface.

Rehook est un outil personnel de veille TikTok, de recréation (Remotion) et de montage, orienté depuis le 17/11/2026 sur le lancement de GTA 6 (chaînes « Leonida Daily »). Projet indépendant : aucun lien avec les dépôts associatifs ou politiques du même compte GitHub.

## Vérifier avant de livrer (règle absolue)
- Ne jamais inventer un pseudo, un chiffre, une date, une règle de plateforme : vérifier sur la page publique (TikTok : `fetchTikTokProfile`), sinon le dire.
- Pas de leaks ni de contenu pré-sortie non officiel de GTA 6 dans les visuels, scripts ou posts générés.
- Les textes affichés se lisent comme écrits par un humain : jamais de tiret long « — » ni moyen « – » (virgule, deux-points ou tiret simple), pas de formules creuses, aucune mention d'une IA. Contrôle : `grep -rn "[—–]" src` sur les chaînes ajoutées.

## Code
- Branche de travail : `main` (le lanceur Windows `launch.ps1` et la mise à jour depuis l'outil suivent la branche courante du clone).
- Avant chaque push : `npx tsc --noEmit -p .` et `npm run build` passent ; les exports ffmpeg nouveaux sont testés sur une vraie vidéo (`data/renders`).
- Clés et jetons uniquement dans `.env` (ignoré par git), jamais dans le code ni dans la conversation.
- Chemins pour l'utilisateur : toujours complets (ex. `E:\REHOOK\data\lanceur.log`).

## Données
- Tout ce qui est relevé (vidéos, comptes, rendus, captures, musiques) vit dans `data/` : à sauvegarder, jamais commité.
- Les packs de démarrage (`src/server/packs/*.json`) ne contiennent que des comptes vérifiés, avec la date de vérification dans la description.

## Outils logiques d'office (demande de Fabrice, 14/12/2026)
« Sois logique, construis à chaque fois pour me faciliter. » Pour tout outil du Montage ou de l'interface, prévoir sans attendre qu'il le demande : une sélection visible de ce qui est cliqué, Suppr qui supprime seulement cet élément, le glisser pour déplacer, les bords pour étirer, Ctrl+Z pour annuler, un nom lisible sur chaque élément, et le même geste partout pour la même action.

## Studio Miftâh : obligations en dur (Fabrice, 14/12/2026)
- RÈGLE N° 1 (Fabrice, 17/12/2026) : on voit à l'écran exactement ce que dit le narrateur, au moment où il le dit (« le Nil » = le Nil reconnaissable, jamais un plan d'ambiance, sombre ou d'un autre lieu). Avant de livrer : planche phrase par phrase (phrase + image à cet instant) vérifiée ; si aucune vidéo libre ne montre la chose, changer la phrase ou la vidéo. Sinon la vidéo n'est pas publiable.
- Uniquement des vidéos dans les vidéos Miftâh, jamais d'images fixes (le serveur refuse `kind: "image"` et la recherche automatique ne prend que des vidéos). Ne jamais réintroduire de photo, même en secours.
- Jamais « mon enfant », « mon petit » ni apostrophe de ce genre dans la narration ni dans le brouillon généré.
- Voix naturelle (Rémy, sans effet) ou voix importée ; plus jamais Yves.
- L'arabe se dit en arabe (Fabrice, 14/12/2026) : ﷺ (صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ), « sourate X » et tout passage [[affiché|عربي]] sont lus par la voix arabe (MIFTAH_AR_VOICE, défaut ar-SA-HamedNeural), R roulé, puis recollés à la voix française (`speakMixed`). Noms vocalisés vérifiés dans `SURA_VOC`.
- Les vidéos suivent les mots (Fabrice, 15/12/2026) : quand la voix parle de fleurs, de rivière, de pluie, de rochers, de montagnes, on voit exactement ça. Outil : « Plans sur les mots » (`beats` d'une scène), vidéos libres NASA ou Wikimedia Commons en domaine public / CC0 seulement.
- Fond sonore sans musique, jamais le même d'un épisode à l'autre (« auto »), ou une sourate récitée très bas, ou un fond importé (`data/public/miftah-fonds`).
- Mot du verset cité dans la narration ([[awtâd|أَوْتَادًا]]) : dit par le récitateur, coupé dans sa récitation, avec sa mélodie (Fabrice, 17/12/2026).
- Images nettes (Fabrice, 17/12/2026) : paysages coupés depuis la 4K et recadrés en 1080 × 1920 ; une vidéo en basse définition (ISS 1024 × 768) est montrée entière sur fond flou, jamais recadrée et agrandie.
- Arabe au même timbre que la voix française : phrases clonées (Chatterbox, `tools/voix-arabe.py`) rangées dans `data/public/miftah-voix-ar/<sha1>.wav` ; raccord français/arabe serré (silences coupés, 0,06 s).
- Clips préparés ou importés : `data/public/miftah-clips` (+ `.json` avec la source). Time-lapses ISS de NASA JSC Crew Earth Observations (eol.jsc.nasa.gov, domaine public) : couper les cartons de titre et le logo NASA de fin.
