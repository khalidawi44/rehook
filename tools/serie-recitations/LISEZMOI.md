# Série de récitations façon reel

Modèle : la vidéo @chahr_2 (54,4 M de vues, Al-'Ankabût 29:56-58) : ambiance sombre et calme,
plans lents de 11 s enchaînés en fondu, voix dès la première seconde, texte discret.
Règles Miftâh gardées : verset entier jamais coupé, mot récité surligné, traduction Hamidullah,
aucun être vivant, miftahcoran.fr discret en bas puis en fin de vidéo.

- `passages.json` : les 30 passages (sourate, versets, titre, question de description, récitateur).
- Audio : EveryAyah, verset par verset ; suivi mot à mot : quran-align (CC BY 4.0), déjà dans l'appli Miftâh.
- Plans : tous les fichiers vidéo des dossiers `--clips`. Chaque vidéo pioche d'autres plans que la précédente.

```
python3 serie.py --clips F:/REHOOK-sources/Miftah/Autres/ambiance --out sortie [--only 1,2]
```
Il faut le dépôt miftah (variable MIFTAH_DIR), ffmpeg et Playwright (Chromium).
