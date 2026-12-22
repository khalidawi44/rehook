"""Coupe chaque phrase de voix juste après son dernier mot.

La voix de synthèse (Chatterbox) ajoute parfois, après le dernier mot, une seconde de bruit
parasite (souffle, gémissement). Ce script repère la fin de la parole avec faster-whisper
et coupe 0,15 s après, avec un fondu.
Usage : python3 voix_nette.py phrase1.wav phrase2.wav ...   (fichiers remplacés sur place)
"""
import subprocess, sys, wave
import numpy as np
from faster_whisper import WhisperModel

m = WhisperModel("medium", device="cpu", compute_type="int8")
for f in sys.argv[1:]:
    t = f + ".16.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f, "-ar", "16000", "-ac", "1", t], check=True)
    w = wave.open(t); a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    seg, _ = m.transcribe(a, language="fr", word_timestamps=True)
    mots = [x for s in seg for x in s.words]
    if not mots:
        print(f, "aucun mot entendu, fichier laissé tel quel"); continue
    fin = mots[-1].end
    # whisper rattache parfois le bruit au dernier mot : on coupe au premier vrai silence (0,15 s) après le début du dernier mot
    deb, pas = mots[-1].start, 400  # fenêtres de 25 ms
    rms = [float(np.sqrt((a[i:i + pas] ** 2).mean())) for i in range(0, len(a) - pas, pas)]
    i0, run = int(deb * 16000) // pas, 0
    for i in range(i0, len(rms)):
        run = run + 1 if rms[i] < 0.01 else 0
        if run >= 6:
            fin = min(fin, (i - 5) * pas / 16000); break
    reste = a[int(fin * 16000):]
    bruit = float(np.sqrt((reste ** 2).mean())) if len(reste) else 0.0
    out = f + ".net.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f, "-t", f"{fin + 0.15:.3f}",
                    "-af", f"afade=t=out:st={fin + 0.03:.3f}:d=0.12,apad=pad_dur=0.25", out], check=True)
    subprocess.run(["mv", out, f], check=True); subprocess.run(["rm", "-f", t])
    print(f, f"coupé à {fin + 0.15:.2f} s", f"(bruit après le dernier mot : {bruit:.3f})" if bruit > 0.02 else "")
