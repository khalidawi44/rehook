# Mémoire du projet Rehook

Fichier de référence, à lire au début de chaque session et à compléter à chaque décision. Il remplace la mémoire de conversation, qui s'efface. Dépôt public : jamais de clé, de mot de passe ni de donnée privée ici.

Dernière mise à jour : 17 novembre 2026.

## 1. Qui, quoi

- Porteur : Fabrice (compte GitHub `khalidawi44`). Il écrit en français, veut des réponses courtes, des chemins de fichiers complets, et aucune invention (tout fait doit être vérifié).
- Produit : **Rehook**, outil qui repère les vidéos courtes qui explosent, aide à les refaire (recréation et montage) et à les publier. Objectif déclaré : « un vrai produit rentable », en dépôt public.
- E-mail du projet : **rehook.ai@gmail.com** (à utiliser pour créer les comptes des réseaux et les services).
- Dépôt : https://github.com/khalidawi44/rehook, branche `main`.
- Installation sur le PC de Fabrice (Windows) : **`E:\REHOOK`**. Lancement : raccourci « Rehook » du Bureau ou `E:\REHOOK\Rehook.cmd`. Diagnostic : `E:\REHOOK\Rehook-Diagnostic.cmd`. Journaux : `E:\REHOOK\data\lanceur.log`, `E:\REHOOK\data\rehook.err.log`, `E:\REHOOK\data\rehook.crash.log`. Clés : `E:\REHOOK\.env`.

## 2. Histoire courte

- 5 au 9 novembre 2026 : l'outil naît sous le nom « Niche » dans le dépôt `khalidawi44/lfi-nantes-clos-toreau` (dossier `niche/`, PR #205). Veille TikTok, recréation Remotion, montage façon CapCut, enregistreur d'écran, publication par Postiz, PWA mobile, lanceur Windows.
- 17 novembre 2026 : nouveau cap **GTA 6** (sortie le 19 novembre 2026, PS5 et Xbox Series, pas de version PC annoncée). Décision de sortir l'outil du dépôt LFI : dépôt dédié et public, nom **Rehook**, dossier `niche/` retiré du dépôt LFI, PR #205 fermée.
- 17 novembre 2026 : déplacement du dossier du Bureau vers `E:\REHOOK` (manque de place sur `C:`, et le Bureau synchronisé posait des erreurs d'installation).

## 3. Décisions prises

- **Nom du produit : Rehook** (Fabrice a choisi « rehook », pas « rehooked »). Plus aucune mention de « Niche ».
- **Plusieurs chaînes** dans l'outil (espaces de travail) : chacune a ses comptes suivis, hashtags, recherches et vidéos. Chaînes actuelles : « GTA 6 » et « Galerie des conneries » (compte personnel @galeriedesconneries et anciennes vidéos d'humour).
- **Chaînes étanches** (décision du 17/11/2026) : la chaîne « GTA 6 » repart vierge, elle ne contient que ce que ses comptes suivis relèvent. Tout l'ancien contenu (humour, glamour, fil varié) et le compte @galeriedesconneries vivent dans la chaîne « Galerie des conneries », avec les hashtags humour et glamour. Les compteurs, le fil et les listes sont propres à la chaîne active.
- **Compte TikTok créé par Fabrice le 17/11/2026 : `@rehook.ai`** (https://www.tiktok.com/@rehook.ai, vérifié sur la page publique le 17/11/2026, 0 abonné). Il porte le nom du produit, pas « Leonida Daily » : à confirmer avec Fabrice si ce compte publie le contenu GTA 6 ou sert de vitrine au produit.
- **Marque des chaînes GTA 6 : Leonida Daily**, pseudo visé `leonidadaily` partout, signature « GTA 6 en français, tous les jours ». Pas de « GTA » ni « Rockstar » dans le nom d'une chaîne.
- **Identité Rehook** : hameçon incliné avec œillet, accent corail `#FF4D4D`, fond `#0B0B10`, surfaces `#15151C`, police Anton pour le nom et les chiffres, Inter pour le reste. Fichiers dans `branding/rehooked/` (SVG et PNG). Fabrice a jugé la première icône « pas folle » ; la variante retenue est A2 (hameçon incliné), alternative D2 (« play accroché »).
- **Lives** : Fabrice a un téléphone, un PC et un compte Twitch. Trois montages décrits dans `docs/gta6-lancement.md` (console seule, PC avec boîtier d'acquisition et OBS, téléphone seul).
- **Modèle économique proposé** (pas encore validé par Fabrice) : gratuit limité, Créateur 19 €/mois, Pro 49 €/mois, Agence 149 €/mois, packs de niche à 9 €. Détail dans `docs/produit.md`.

## 4. Faits vérifiés (avec date)

- GTA 6 : sortie le 19/11/2026, préchargement depuis le 10/11, bonus de précommande avant le 20/11, État de Leonida, personnages Jason et Lucia, heure de déblocage non annoncée (boutique Rockstar, vérifié le 17/11/2026).
- Politique vidéo de Rockstar : usage non commercial toléré, pas de cinématiques isolées, pas de spoilers volontaires, jamais de leaks. À relire sur la page d'aide Rockstar avant de monétiser (page en erreur le 17/11, résumé d'après la presse).
- Comptes TikTok vérifiés le 17/11/2026 pour le pack GTA 6 : `rockstargames` (3,5 M), `rockstarintel` (20,5 k), `ign` (5,3 M), `jvcom` (362,9 k), `playstation` (6,5 M), `xbox` (9,8 M).
- Pseudos libres sur TikTok le 17/11/2026 : `leonidadaily`, `ruesdeleonida`, `sunsetleonida`, `leonida.story`, `vibeleonida`, `leonidagang`, `bienvenueleonida`, `rehooked`. Pris : `leonidafr`, `gta6fr`, `gta6actu`, `radioleonida`, `leonidatv`, `rehook` non vérifié.
- Domaines le 17/11/2026 : `rehook.com`, `rehook.app`, `rehook.io` pris ; `rehook.fr` libre ; `rehookapp.com`, `rehookapp.app`, `getrehook.app`, `getrehook.io` libres. `rehooked.app`, `.io`, `.fr` libres.
- Marques déposées (INPI, EUIPO) : **non vérifié**, à faire avant de vendre.

## 5. Limites connues de l'outil

- TikTok renvoie les pages hashtag et recherche vers son accueil sans compte connecté : la découverte fiable passe par les comptes suivis, la page Explorer (onglet Fil) et l'import d'URL.
- Le clic automatique sur les catégories de la page Explorer n'a jamais pu être testé hors du PC de Fabrice.
- La recréation et les idées de vidéos exigent `ANTHROPIC_API_KEY` dans `E:\REHOOK\.env`.
- Postiz (publication en un clic) : compte pas encore créé par Fabrice. Clé Pixabay : à vérifier.
- Le lanceur Windows ne peut pas être exécuté dans l'environnement de développement : toute modification de `launch.ps1` se teste chez Fabrice avec `E:\REHOOK\Rehook-Diagnostic.cmd`.
- Ne jamais lancer deux lanceurs en même temps (installation corrompue).

- Problème signalé le 17/11/2026 au soir : la chaîne GTA 6 ne trouve aucune vidéo, y compris sur les comptes suivis (@rockstargames à 0). Un secours a été ajouté (lecture des liens de la grille du profil puis de chaque page vidéo). Cause exacte non établie : il faut les lignes « navigateur : » de `E:\REHOOK\data\rehook.log`.
- Montage : Fabrice juge CapCut et l'éditeur TikTok meilleurs que le montage de Rehook et veut « exactement le même », sinon il utilise CapCut. Position donnée : Rehook ne rattrapera pas CapCut en montage ; **voie validée par Fabrice le 17/11/2026** : Rehook pour trouver, préparer et publier, CapCut pour monter. Boutons « Télécharger pour CapCut » (fiche vidéo, carte, fil, idées) et dépôt « Publier un montage CapCut » dans l'onglet Planning.

- 18/11/2026 : la chaîne GTA 6 ne contenait que des vidéos du fil varié (sans rapport). Le fil varié est coupé pour cette chaîne et ces vidéos sont retirées. Les comptes suivis ne ramènent toujours rien chez Fabrice : cause non établie, impossible à reproduire dans l'environnement de développement (les tests contre TikTok y sont bloqués). Pistes : journal `E:\REHOOK\data\rehook.log`, ou le fournisseur de données Apify (`NICHE_DISCOVERY=apify` et jeton dans `.env`), déjà géré par le code.
- 18/11/2026 : Fabrice veut garder le montage de Rehook pour finir une vidéo (logos, sous-titres, textes) : dans Planning, un fichier importé peut s'ouvrir dans le montage ou être publié tel quel.

- 22/11/2026 : Fabrice confirme que le compte TikTok GTA 6 sera centré sur les **lives**. Bio TikTok proposée (80 caractères max) : « 🔴 Lives GTA 6 tous les soirs à 21 h. Leonida en français. Chaîne de fan. » (heure à ajuster par Fabrice). GTA 6 est sorti le 19/11 : ne plus écrire « sortie le 19 novembre » au futur.

- 22/11/2026 : Fabrice précise que ses **lives se font sur Discord**, pas sur Twitch. Photo de profil TikTok posée. Le lien de la bio TikTok doit pointer vers le serveur Discord (invitation permanente). Serveur Discord de Fabrice : https://discord.gg/4ZQquVXnY (donné le 22/11/2026, validité et expiration non vérifiées).

- 02/12/2026 : Fabrice veut travailler depuis son iPhone. Mise en page téléphone refaite : en-tête compact, barre de navigation en bas (Fil, Viral, Suivis, Montage, Plus), menu « Plus » pour le reste, filtres sur une ligne, cartes sur deux colonnes, fil plein écran. Vérifié sur un écran d'iPhone 13 simulé avec des vidéos de démonstration. Accès : même Wi-Fi que le PC (QR code dans Réglages) ; hors de chez lui il faut la version hébergée (`deploy/`), jamais testée en vrai.

- 02/12/2026 : Fabrice veut que Rehook « vive dans GitHub » pour s'en servir depuis le téléphone sans PC. Réponse : GitHub Codespaces (dossier `.devcontainer/`, lien https://codespaces.new/khalidawi44/rehook). Script de démarrage testé en local ; **le Codespace lui-même n'a jamais été lancé**, à valider par Fabrice. GitHub Pages ne convient pas : Rehook a besoin d'un serveur.

- 02/12/2026 : le Codespace de Fabrice démarre (port 3001 ouvert) mais la page reste vide sur l'iPhone. Corrections poussées sans pouvoir les tester en vrai : attributs `crossorigin` retirés du HTML, pas de service worker sur les adresses `github.dev`, message d'erreur affiché à l'écran après 9 secondes. Fabrice ne peut pas taper dans le terminal depuis le téléphone : toute consigne doit se faire au doigt. Rendre le port public automatiquement a été écarté (cela contourne la protection GitHub).

- 02/12/2026 : **Rehook fonctionne sur l'iPhone de Fabrice via GitHub Codespaces**, après qu'il a tapé la commande de démarrage dans le terminal du Codespace. Reste à confirmer s'il a fallu passer le port en public, et si le démarrage automatique marche sans intervention.

- 02/12/2026 : sur le vrai iPhone (appli ajoutée à l'écran d'accueil), l'en-tête passait sous l'encoche et les boutons du haut étaient inaccessibles ; le bas du fil passait sous la barre de navigation. Corrigé avec les marges de sécurité de l'iPhone. Bouton « Chercher une mise à jour » ajouté au menu Plus ; dans un Codespace, Rehook redémarre seul après une mise à jour. Non testé sur un vrai iPhone.

- 02/12/2026, confirmé par Fabrice : sur iPhone, Rehook dans Codespaces ne s'affiche qu'avec le **port 3001 en visibilité « Public »** (réglage fait à la main, appui long sur la ligne du port), et il a dû taper `bash .devcontainer/demarrer.sh` dans le terminal. À vérifier : pourquoi le démarrage automatique n'a pas suffi. Port public = lien ouvert à qui le connaît : mot de passe `NICHE_PASSWORD` à poser dans les secrets Codespaces.

- 02/12/2026 : sur une installation neuve (Codespace), la chaîne GTA 6 recevait le pack Humour. Cause : `NICHE_PACK=humour-fr` dans `.env.example` et un court moment sans pack au premier démarrage. Corrigé (`.env.example` sur `gta6`, pack fixé dès le début) et réparation automatique des installations touchées, testée sur une base volontairement polluée.

- 03/12/2026 : page blanche chez Fabrice après la mise à jour dans le Codespace. Cause la plus probable : le serveur n'était plus lancé (le démarrage automatique ne tenait pas, il fallait taper la commande). Démarrage rendu plus solide : serveur détaché (`setsid`), relancé à chaque ouverture du Codespace (`postAttachCommand`) et à l'ouverture du dossier (`.vscode/tasks.json`). Demande un nouveau Codespace. Non vérifié en vrai.

- 03/12/2026 : **Rehook fonctionne dans le Codespace sans terminal** (confirmé par Fabrice, après recréation du Codespace et port passé en Public).
- 03/12/2026 : **YouTube ajouté** (`src/server/providers/youtube.ts`). Source : flux officiel de chaque chaîne suivie (RSS, sans clé, sans navigateur), 15 dernières vidéos avec vues. Chaînes vérifiées le 03/12/2026 et mises dans le pack GTA 6 : Rockstar Games (UC6VcWc1rAoWdBCM0JxrRQ3A), GTA Series Videos (UCuWcjpKbIDAbZfHoru1toFg), IGN, PlayStation, Xbox, jeuxvideo.com. Filtre par sujet (`topic` de la chaîne) : une chaîne YouTube généraliste ne donne que ses vidéos GTA. Testé en vrai ici : 36 vidéos GTA relevées. Suivre une chaîne : coller son lien YouTube dans l'onglet Comptes. Limites : pas de téléchargement ni de montage pour une vidéo YouTube (lecture intégrée et recréation seulement), pas de veille minute par minute (les vues se mettent à jour à chaque découverte).
- TikTok : la découverte ne ramène toujours rien chez Fabrice, cause non établie. Instagram, Snapchat, X : pas de flux public, non faisable sans compte connecté ou service payant.

- 03/12/2026 : capture de Fabrice, l'en-tête est bien dégagé sous l'heure sur l'iPhone. Le bouton de mise à jour manquait dans le menu Plus du Codespace (les mises à jour y étaient désactivées par `NICHE_BEHIND_PROXY=1`). Corrigé, et le Codespace se met maintenant à jour tout seul à chaque démarrage (arrêter puis rouvrir suffit).

- 03/12/2026 : **Fabrice ne veut plus supprimer ni recréer de Codespace.** Mise à jour d'un Codespace existant sans terminal : bouton de synchronisation ↻ à côté de « main » en bas de l'éditeur, puis arrêter et rouvrir le Codespace (le script de démarrage reconstruit l'interface quand le code a changé). La clé Anthropic de son PC (`E:\REHOOK\.env`) n'existe pas dans le Codespace : à ajouter comme secret Codespaces `ANTHROPIC_API_KEY`. Fabrice ne l'a jamais donnée dans la conversation et ne doit pas le faire.

- 03/12/2026 : **mise à jour automatique demandée par Fabrice**, « comme pour tous mes repos ». Rehook vérifie le dépôt toutes les 5 minutes et installe seul toute nouvelle version (sauf pendant un rendu, un export ou un relevé), puis redémarre ; la page ouverte affiche le suivi et se recharge. Vaut pour le PC et le Codespace. Coupure possible avec `NICHE_AUTO_UPDATE=0`. Limite : je n'ai aucun accès à ses Codespaces (l'API GitHub de cette session est limitée aux dépôts), donc un Codespace créé avant cette version doit recevoir une dernière synchronisation à la main. Clés et secrets : toujours posés par Fabrice lui-même.

- 03/12/2026 : cause trouvée du bouton de mise à jour absent partout (PC et Codespace) depuis le déménagement dans le dépôt `rehook` : le code cherchait le dépôt git dans le dossier parent, reste de l'époque où l'outil était un sous-dossier. Corrigé. Mise à jour automatique testée de bout en bout sur une copie locale avec une fausse nouvelle version : détection, installation, redémarrage en moins d'une minute.
- 05/12/2026 : Fabrice veut que Rehook s'ouvre comme son appli sur l'islam (« J'appuie sur ouvrir, ça tourne »), sans Codespace qui s'endort. Décision : **version en ligne sur GitHub Pages**, adresse prévue `https://khalidawi44.github.io/rehook/`. Le flux `.github/workflows/pages.yml` relève les vidéos (YouTube du pack GTA 6, aucune clé) et publie toutes les 30 minutes et à chaque push ; `scripts/export-static.mts` lance le vrai serveur puis enregistre l'API en fichiers (`dist/static-api`) ; `src/web/staticApi.ts` les lit côté navigateur. Limites assumées : lecture seule (veille, fil, suivis, alertes ; favoris et « déjà vu » gardés sur l'appareil), pas de TikTok, pas de montage, recréation, import ni publication : ça reste sur le PC (`E:\REHOOK`). Testé le 05/12 en local : 35 vidéos GTA, affichage iPhone correct. À faire une fois par Fabrice (impossible depuis la session) : dépôt GitHub, Settings, Pages, Source « GitHub Actions ».
- 05/12/2026 : Fabrice a activé Pages (Source « GitHub Actions »). Version en ligne vérifiée en direct : `https://khalidawi44.github.io/rehook/` répond, 35 vidéos. À confirmer par Fabrice sur iPhone : le lecteur YouTube intégré affiche « Video unavailable » depuis l'environnement de test (cause non établie, peut venir du test).
- 05/12/2026 : icône d'écran d'accueil iPhone réparée (manifeste en chemins relatifs, renommé `public/rehook.webmanifest`), confirmé par Fabrice (« Ok, ça marche »). Demande suivante : plusieurs chaînes dans la version en ligne (Islam, GTA 6, d'autres) et les outils pour garder et retravailler les vidéos. Fait : la version en ligne publie une chaîne par ligne de `online/chaines.json` (nom + pack), le menu des chaînes permet de passer de l'une à l'autre (choix gardé sur l'appareil). Une chaîne en ligne n'a des vidéos que si son pack contient des chaînes YouTube vérifiées. En attente de Fabrice : les chaînes YouTube à suivre pour la chaîne Islam (ne rien inventer), et sa décision sur l'hébergement de l'outil complet (montage impossible sur GitHub Pages, il faut un serveur qui tourne).
- 05/12/2026 : Fabrice refuse le serveur loué. Son besoin sur iPhone : coller un lien, importer la vidéo et la télécharger sur l'iPhone, vierge, pour la monter dans CapCut. Impossible sur la page GitHub (aucune machine derrière pour aller chercher la vidéo). Ça existe dans l'outil complet : « Importer une URL » affiche maintenant un bouton « Télécharger » par vidéo importée. Accès depuis l'iPhone : PC allumé à la maison (QR code dans Réglages) ou Codespace. En attente : son choix entre les deux.
- 05/12/2026 : précision de Fabrice : c'est bien dans la version en ligne (iPhone) qu'il veut coller un lien TikTok, récupérer la vidéo sans les ajouts de TikTok sur son téléphone, et créer des chaînes. Fait, GitHub sert de moteur : la page lance le flux `pages.yml` avec le lien (`scripts/import-video.mts`), la vidéo est publiée sous un nom au hasard (`t/<jeton>.mp4`) jusqu'à la publication suivante (30 min au plus), la page affiche le bouton Télécharger. Création de chaîne ou ajout de chaînes YouTube : la page modifie `online/chaines.json` dans le dépôt. Les deux demandent une clé GitHub (jeton à droits fins, dépôt rehook seul, Actions et Contents en écriture) que Fabrice colle dans la page ; elle reste dans le téléphone, jamais dans la conversation ni le dépôt. Testé en vrai le 05/12 : import d'une vidéo officielle @rockstargames depuis GitHub, 23 Mo publiés en 70 secondes. Une publication a raté une fois sans raison côté GitHub (second essai ajouté). Pas encore testé : le parcours avec la clé sur l'iPhone de Fabrice, et la création de chaîne depuis la page.
- 08/12/2026 : Fabrice : les enregistrements d'écran sont trop longs à sauvegarder en MP4 et disparaissent ; il veut qu'ils soient enregistrés dès qu'il appuie sur Stop et jamais perdus. Cause : la vidéo restait dans la mémoire de la page jusqu'au bouton « Garder dans Rehook », puis tout était réencodé. Fait : l'Enregistreur envoie un morceau toutes les 2 secondes dans `data/public/captures/<id>.webm` pendant la capture ; à Stop l'enregistrement est dans la liste tout de suite et le MP4 se prépare en arrière-plan (capture en H.264 quand le navigateur le permet, donc simple recopie ; sinon réencodage rapide) ; au démarrage, Rehook reprend ce qu'une coupure a laissé (page fermée, mise à jour, panne) ; pas de mise à jour automatique pendant une conversion. Testé côté serveur avec de vraies vidéos (20 s en 1080x1920 : MP4 en 3 s ; serveur tué en plein enregistrement : vidéo retrouvée au redémarrage). Pas testé : la capture réelle dans Chrome sur le PC de Fabrice.
- 08/12/2026 : capture de Fabrice, la sauvegarde automatique des enregistrements marche chez lui (capture de 70 min présente dans le Montage). Demande : dans le Montage, le cadre doit prendre tout seul la forme de la vidéo (son écran horizontal était rogné dans un cadre vertical). Fait : format automatique, le cadre et l'export suivent la première vidéo du montage (verticale 1080x1920, carrée 1080x1080, horizontale 1920x1080) tant qu'aucune taille n'est choisie à la main ; bouton « Auto (forme de la vidéo) » dans Export ; aperçu horizontal en pleine largeur au-dessus des outils ; la première vidéo ajoutée s'affiche tout de suite dans l'aperçu. Testé dans un navigateur avec une vidéo 1920x1080.
- 08/12/2026 : deux demandes de Fabrice. (1) Dans le Montage, on ne voit plus l'écran quand on descend dans les réglages : sur écran large, l'aperçu reste collé en haut et la lecture avec la timeline restent collées en bas, les outils défilent entre les deux (l'en-tête du site ne reste plus collé sur écran large pour laisser la place). Aperçu horizontal ramené à 36 % de la hauteur, bouton Agrandir conservé. (2) « Je veux faire les mises à jour sans avoir à fermer la fenêtre et le programme » : quand une mise à jour ne touche que l'interface (`src/web`, `public`, documents), Rehook la construit sans redémarrer le programme, même pendant un relevé, et la page se recharge seule (le montage en cours revient par sa sauvegarde automatique ; pas de rechargement pendant un enregistrement d'écran). Si le programme lui-même change, il redémarre tout seul comme avant, dans le même onglet, et jamais pendant un enregistrement. Testé sur une copie : les deux chemins passent. Cette mise à jour-ci touche le programme : elle redémarre une dernière fois à l'ancienne.
- 08/12/2026 : Fabrice : les vidéos saccadent (dans VLC), il veut ensuite les monter dans CapCut ; il n'a pas précisé lesquelles. Cause trouvée pour les enregistrements d'écran : le rythme des images venait d'une minuterie de la page, que Chrome ralentit à une par seconde dès que l'onglet Rehook passe en arrière-plan (ce qui arrive toujours quand on filme une autre fenêtre). Corrigé : le rythme vient d'un fil à part (Web Worker). Non testé en conditions réelles (pas de capture d'écran possible dans l'environnement de test) : à confirmer par Fabrice. Les anciens enregistrements gardent leurs saccades. Si la saccade concerne les vidéos TikTok téléchargées, c'est une autre piste, à regarder avec un exemple.

## 6. À faire

Côté Fabrice :
0. **Rappel demandé pour le 18/11/2026** : créer le compte TikTok `leonidadaily` (décision : deux comptes, `@rehook.ai` pour le produit, `leonidadaily` pour GTA 6).
1. Créer les comptes Leonida Daily avec rehook.ai@gmail.com : TikTok, YouTube (demander la vérification tout de suite, le direct s'active 24 h après), Instagram, X, Snapchat, Facebook, Threads, régler Twitch. Dire où `leonidadaily` est pris.
2. Publier le visuel d'annonce (`branding/leonida-daily/`, à régénérer en « J-1 » ou « Jour J » selon le jour).
3. Réserver un domaine (voir partie 4) et vérifier les marques.
4. Supprimer `E:\GitHub\lfi-nantes-clos-toreau\niche` et la branche `rehook` du dépôt LFI.
5. Créer le compte Postiz et y connecter les chaînes.

Côté code :
0. **Priorité du 18/11/2026 (demande de Fabrice)** : régler la découverte des vidéos GTA 6, les comptes suivis ne ramènent rien. Commencer par les lignes « navigateur : » de `E:\REHOOK\data\rehook.log`. Fabrice ne veut pas d'Apify pour l'instant. Autre piste qu'il évoque : des comptes déjà configurés (à lui faire préciser).
1. Vérifier chez Fabrice que la chaîne GTA 6 ne montre plus d'humour après la mise à jour 3faa6a7.
2. Page d'accueil publique du produit (promesse, captures, liste d'attente).
3. Version hébergée multi-utilisateurs, paiement, paliers (feuille de route dans `docs/produit.md`).
4. Licence du dépôt public à trancher (AGPL-3.0 ou Business Source License), fichier `LICENSE` à poser.

## 7. Documents du dépôt

- `docs/produit.md` : nom, promesse, cibles, prix, design, feuille de route.
- `docs/gta6-lancement.md` : faits GTA 6, règles Rockstar, création des chaînes, bios, calendrier, lives.
- `branding/rehooked/` : identité du produit. `branding/leonida-daily/` : identité des chaînes GTA 6.
- `CLAUDE.md` : règles de travail du projet.
