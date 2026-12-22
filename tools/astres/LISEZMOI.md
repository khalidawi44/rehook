# Astres : scènes d'espace dessinées par le programme (pas d'IA, aucun être vivant)

Compiler : `gcc -O3 -march=native -ffast-math -o astres astres.c -lm`
Rendre : `./astres <scène> <images> <secondes> | ffmpeg -f rawvideo -pix_fmt rgb24 -s 1080x1920 -r 30 -i - -c:v libx264 -crf 18 -pix_fmt yuv420p sortie.mp4`

Scènes (sujet dans le bas de l'image, le texte du verset reste lisible au milieu) :
1. système solaire, la caméra s'approche du soleil
2. la lune, de pleine à fin croissant (phases)
3. planète bleue aux veines de lumière, côté nuit et côté jour
4. vue large, les planètes tournent sur leurs orbites
5. le soleil et la lune, vue rasante

Utilisées dans mono.py avec `plans` (`clair: true`). Vidéo 08 : Yâ-Sîn 36:38-40.
