# Règles du projet Rehook

**À chaque début de session : lire `docs/MEMOIRE.md`** (décisions, faits vérifiés, chemins, à faire). **À chaque décision de Fabrice ou fait nouveau vérifié : le noter dans `docs/MEMOIRE.md`, commité et poussé dans le même geste.** C'est la mémoire du projet, celle de la conversation s'efface.

Rehook est un outil personnel de veille TikTok, de recréation (Remotion) et de montage, orienté depuis le 17/11/2026 sur le lancement de GTA 6 (chaînes « Leonida Daily »). Projet indépendant : aucun lien avec les dépôts associatifs ou politiques du même compte GitHub.

## Vérifier avant de livrer (règle absolue)
- Ne jamais inventer un pseudo, un chiffre, une date, une règle de plateforme : vérifier sur la page publique (TikTok : `fetchTikTokProfile`), sinon le dire.
- Pas de leaks ni de contenu pré-sortie non officiel de GTA 6 dans les visuels, scripts ou posts générés.
- Les textes affichés se lisent comme écrits par un humain : jamais de tiret long « — » ni moyen « – » (virgule, deux-points ou tiret simple), pas de formules creuses, aucune mention d'une IA. Contrôle : `grep -rn "[—–]" src` sur les chaînes ajoutées.

## Labo des voix (Fabrice, 18/12/2026)
- Onglet « 🗣️ Voix » : Fabrice importe des voix (tonalités) et s'en sert pour faire dire des commentaires sur les vidéos. Toute voix importée doit rester utilisable dans le studio Miftâh (labo:<id>) et chaque création va dans data/public/miftah-voix.

## Code
- Branche de travail : `main` (le lanceur Windows `launch.ps1` et la mise à jour depuis l'outil suivent la branche courante du clone).
- Avant chaque push : `npx tsc --noEmit -p .` et `npm run build` passent ; les exports ffmpeg nouveaux sont testés sur une vraie vidéo (`data/renders`).
- Clés et jetons uniquement dans `.env` (ignoré par git), jamais dans le code ni dans la conversation.
- Chemins pour l'utilisateur : toujours complets (ex. `E:\REHOOK\data\lanceur.log`).

## Données
- Vidéos d'origine rangées par chaîne puis par genre (Fabrice, 18/12 et 20/12/2026) : `REHOOK-sources\<Chaîne>\<Genre>\<titre> [n°].mp4`. Chaînes : GTA 6, Galerie des conneries, Alliance Group, Miftah (un dossier par chaîne, créé tout seul). Genres : Nasheeds, Documentaires, Voix masculines, Voix féminines, Autres. Jamais de dossier par vidéo, par plateforme ou par compte. Une vidéo réimportée depuis une autre chaîne passe dans cette chaîne et son fichier suit. Le dossier fait foi : une vidéo glissée à la main dans le dossier d'une autre chaîne passe dans cette chaîne au démarrage. Rien de personnel ou familial dans Miftah.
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
- Mot arabe cité dans la narration (ex. « aoutâd ») : dit par le narrateur lui-même, avec l'accent français, écrit en lettres latines sans [[ ]] : jamais de changement de voix au milieu d'une phrase (Fabrice, 18/12/2026, remplace la règle du récitateur du 17/12).
- Fond sonore : des anachides islamiques sans instrument (voix qui fredonnent), jamais de chant tibétain ou diphonique. Bruitages qui vont avec l'image (vent sur les montagnes, glace qui craque, explosion d'étoile) : champ `sfx` de la scène, fichiers CC0 dans `data/public/miftah-sfx`. Plus de « boum » sourd au début ni à la fin (Fabrice, 18/12/2026).
- Fin dite par le narrateur : « Vous voulez apprendre l'arabe et notre religion ? Retrouvez-nous sur miftahcoran.fr, lien dans la bio. C'est gratuit, et ça le restera. Tout ce que nous voulons, ce sont vos douas. » C'est la fin de TOUTES les vidéos Miftâh (code : voix-site). « douas » se prononce « dou-a » : la voix lisait « doigts », `speak()` fait dire « doux » puis « a » (Fabrice, 18/12/2026).
- Documentaire (Fabrice, 18/12/2026, remplace « format court par défaut » et le fond fredonné) : vidéo plus longue qui explique bien la science (verset d'ouverture avec accroche, 6 à 8 phrases de faits calées chacune sur la bonne image, second verset, question, fin obligatoire). Voix du Labo telle quelle, à vitesse normale, avec l'échantillon d'origine (Fabrice préfère la première version), mais nette : souffle retiré (afftdn + porte de bruit). AUCUN bruit derrière la voix française (ni voix fredonnées, ni vent) : une musique de documentaire (piano, cordes) libre de droits, plus basse que la voix (fichiers `musique-*` de miftah-fonds, auteur cité si CC BY). Jamais la musique d'un documentaire existant.
- Texte arabe des versets (Fabrice, 19/12/2026) : JAMAIS coupé. Le verset s'affiche toujours en entier (sur plusieurs lignes s'il le faut, taille réduite si besoin) ; le mot récité peut être surligné au fil de la lecture, comme dans l'appli. La traduction française (Hamidullah) est en dessous, en entier aussi.
- Vidéos de récitation façon reel (Fabrice, 19/12/2026) : effets forts (écran qui tremble, éclairs, flash) sur les passages terribles, mais toujours avec des images spectaculaires qui montrent la chose (un vrai volcan en éruption, pas un volcan qui fume). Clips libres déjà téléchargés dans F:\REHOOK-sources\Miftah\Autres : explosion du Kanlaon (CC0), fissures du Kīlauea (USGS, domaine public), feux de forêt NASA (domaine public).
- Question de fin (Fabrice, 19/12/2026) : pertinente, qui fait vraiment réfléchir ou partager une expérience ; jamais une question à la réponse évidente (« d'après toi, qui a posé cette barrière ? » est refusée).
- Traduction du Coran : Muhammad Hamidullah (QuranEnc, french_hameedullah), la traduction de référence chez les musulmans francophones, choisie par Fabrice le 19/12/2026 pour l'appli, le site et les vidéos (remplace Rachid Maach).
- Heures dites par la voix (Fabrice, 21/12/2026) : la voix ne fait pas la liaison (« vingt et une | heures »). Dans le texte envoyé à la voix, écrire l'heure collée pour forcer la liaison (ex. « vingt et u-neures cinquante »), l'écrire normalement à l'écran (21 h 50), et vérifier à l'écoute.
- Récitations (Fabrice, 21/12/2026) : priorité à Saoud Al-Juma, le récitateur tendance du moment, ou à des récitateurs très émotionnels. Jamais toujours les mêmes plans : chaque vidéo a ses images, en accord avec ce qui est récité. Paradis = nature verdoyante, ruisseaux, cascades ; Enfer, châtiment = feu, flammes, lave, volcans en éruption, chaos, avec effets forts (écran qui tremble, flash, éclairs) ; création, signes = planètes, paysages extraordinaires aux couleurs inhabituelles, levers et couchers de soleil ; douceur, rappel, invocation = ambiance cocon (thé d'abord, Médine, rideau, Coran, bougie). Avant de livrer : planche verset par verset (verset + image) vérifiée.
- Abonnement (Fabrice, 23/12/2026) : uniquement quand la vidéo fait partie d'une série, la voix ajoute à la fin « La suite demain : abonnez-vous pour ne pas la rater. » (et l'épisode suivant est bien publié le lendemain). Jamais sur une vidéo seule.
- Hashtags (Fabrice, 21/12/2026) : 5 au maximum sous chaque vidéo Miftâh, jamais plus. Par défaut : #coran #quran #islam #recitation #miftah.
- Livraison (Fabrice, 20/12/2026, à chaque fois) : la vidéo, l'image de présentation et le texte à mettre en dessous, ensemble ; le texte du dessous est TOUJOURS écrit dans la réponse elle-même, prêt à copier, pas seulement en fichier joint (redit le 22/12/2026) ; pour une série, au fur et à mesure. Plans d'ambiance libres : F:\REHOOK-rendus\Miftah\banque-plans.
- Couverture à chaque vidéo (Fabrice, 18/12/2026) : livrer TOUJOURS, avec la vidéo, une image de couverture 1080 × 1920 (série, épisode, titre, sous-titre) que Fabrice insère à la publication. En format court la vidéo commence sur le verset : la couverture est fabriquée à part (`-couverture.png`).
- Format court par défaut (Fabrice, 18/12/2026) : verset dès la 1re seconde avec une accroche écrite, 3 phrases de faits, un second verset, la question, la fin obligatoire ; environ 45 à 50 s. Fond émotionnel : voix qui fredonnent, plutôt aiguës, voix de femmes acceptées (ex. fond-choeur-fredonne-cc0.mp3) ; jamais un fond étouffé au passe-bas.
- Piocher partout (Fabrice, 19/12/2026) : pour chaque plan, chercher dans TOUTES les vidéos disponibles, pas seulement la NASA : les paysages 4K déjà coupés (`paysage-*` de miftah-clips sur le PC, plus de 40), la banque de Rehook (vidéos relevées, imports), les dossiers du PC (E:\pro\10_Miftah\vidéo, F:\REHOOK-sources), la NASA et toute vidéo libre. Toujours sans être vivant (ni humain ni animal) à l'écran.
- Voix sans bruit parasite (Fabrice, 22/12/2026) : la voix de synthèse ajoute parfois, après le dernier mot, un bruit très gênant (un « cri ») entre la voix et la récitation. Chaque phrase passe par `tools/serie-recitations/voix_nette.py` (coupée 0,15 s après le dernier mot entendu) avant le montage, et on vérifie l'énergie du son à chaque raccord voix / récitation.
- Voix du Labo : ton naturel, pas joyeux (expression 0,35) ; « miftahcoran.fr » dit en entier, « point èf èr » rapide (le « fr » sautait, 19/12/2026).
- Images nettes (Fabrice, 17/12/2026) : paysages coupés depuis la 4K et recadrés en 1080 × 1920 ; une vidéo en basse définition (ISS 1024 × 768) est montrée entière sur fond flou, jamais recadrée et agrandie.
- Arabe au même timbre que la voix française : phrases clonées (Chatterbox, `tools/voix-arabe.py`) rangées dans `data/public/miftah-voix-ar/<sha1>.wav` ; raccord français/arabe serré (silences coupés, 0,06 s).
- Clips préparés ou importés : `data/public/miftah-clips` (+ `.json` avec la source). Time-lapses ISS de NASA JSC Crew Earth Observations (eol.jsc.nasa.gov, domaine public) : couper les cartons de titre et le logo NASA de fin.

## Avatars parlants (Fabrice, 19/12/2026)
- Onglet « 🧑 Avatars » : un visage filmé dit une voix, seule la bouche est refaite. Le résultat va dans les Enregistrements de la chaîne.
- Jamais de visage sans le nom de la personne et sa déclaration d'accord (refus côté serveur, à ne pas retirer). Pas de personnalité publique, pas de personne qui n'a pas donné son accord.
- Une photo peut être animée (« Donner vie à la photo » : tête, clignements, vent sur une zone peinte, bisou, cœur, neige, musique). Pas de chant, et jamais l'air ni la musique d'un film ou d'une chanson protégée : musique libre ou composée, ou fichier que Fabrice possède et ajoute lui-même.
- Le modèle (Wav2Lip) est réservé à un usage personnel et non commercial : le dire, ne pas le mettre dans le dépôt (il est téléchargé à l'installation).
