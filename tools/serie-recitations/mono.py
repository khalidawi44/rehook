#!/usr/bin/env python3
"""Une vidéo à partir d'une récitation qui marche déjà sur TikTok (son repris, Fabrice 20/12/2026).

Même montage que la série (plans d'ambiance dans l'ordre de la référence, verset entier, mot surligné,
traduction Hamidullah, fin dite par le narrateur avec question + hadith + miftahcoran.fr).

Fichier de réglage JSON :
{"nom": "01-al-fatiha", "titre": "...", "q": "question", "rec": "Mishary Rashid Al-Afasy",
 "audio": "son.wav", "fin_recitation": 38.9,
 "passes": [[2, [0.14, 1.18, 2.1, 2.64]], [3, [6.02, 7.0]], ...], "sourate": 1,
 "source": "TikTok @compte, 5,1 M de vues"}
"""
import asyncio, json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import serie as S


def main(cfg_path, clips_dir, out_dir, idx=0):
    c = json.load(open(cfg_path))
    mif, logo = os.environ.get("MIFTAH_DIR", "/home/claude/miftah"), os.environ.get("MIFTAH_LOGO", "/tmp/logo.png")
    s = c["sourate"]
    A = json.load(open(f"{mif}/s/{s:03d}.json"))
    vs = sorted({v for v, _ in c["passes"]})
    p = {"seg": [[s, vs[0], vs[-1]]], "titre": c["titre"], "q": c["q"], "rec": c["rec"], "mot": c.get("mot", False), "accroche": c.get("accroche", ""), "plans": c.get("plans")}
    ev = []
    for v, ts in c["passes"]:
        ws = [w["a"] for w in A["ay"][v - 1]]
        for k, t in enumerate(ts):
            ev.append((t, s, v, ws, k))
    fin = c["fin_recitation"]
    work = f"/tmp/mono-work/{c['nom']}"
    subprocess.run(["rm", "-rf", work]); os.makedirs(work)
    dst = f"{out_dir}/{c['nom']}"; os.makedirs(dst, exist_ok=True)
    fv = os.path.join(S.HERE, "fin-voix.wav")
    S.TAIL = S.FIN_GAP + S.duree(fv) + 0.6
    voix = f"{work}/voix-fin.wav"
    S.sh(["ffmpeg", "-v", "error", "-y", "-i", c["audio"], "-i", fv, "-filter_complex",
          f"[0:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:{fin:.3f},afade=t=out:st={fin - 0.5:.3f}:d=0.5,apad=pad_dur={S.FIN_GAP}[r];"
          f"[1:a]aresample=44100,aformat=channel_layouts=stereo[f];[r][f]concat=n=2:v=0:a=1[o]", "-map", "[o]", voix])
    total = fin + S.TAIL
    asyncio.run(S.pages(p, ev, fin, work, mif, logo))
    clips = sorted(os.path.join(clips_dir, f) for f in os.listdir(clips_dir) if f.endswith(".mp4"))
    fondv, plans = S.fond(p, idx, clips, total, work)
    name = c["nom"]
    S.sh(["ffmpeg", "-v", "error", "-y", "-i", fondv, "-f", "concat", "-safe", "0", "-i", f"{work}/tx.ffconcat", "-i", voix,
          "-filter_complex", f"[1:v]fps={S.FPS},format=rgba[t];[0:v][t]overlay=0:0:eof_action=pass,format=yuv420p[v];[2:a]apad=whole_dur={total:.3f}[a]",
          "-map", "[v]", "-map", "[a]", "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-r", str(S.FPS),
          "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", f"{dst}/{name}.mp4"])
    first = [w["a"] for w in A["ay"][vs[0] - 1]][:5]
    asyncio.run(S.couverture(p, fondv, f"{dst}/{name}-couverture.png", mif, logo, first))
    S.description(p, mif, f"{dst}/description.txt", plans)
    src = open(f"{dst}/sources.txt").read().splitlines()
    src[0] = f"Récitation : {c['rec']}, son repris de TikTok ({c.get('source', '')}). Droits de l'enregistrement : non confirmés."
    open(f"{dst}/sources.txt", "w").write("\n".join(src) + "\n")
    print(name, f"ok {total:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 0)
