#!/usr/bin/env python3
"""Vidéo d'explication Miftâh (Fabrice, 21/12/2026) : verset d'ouverture récité (mot à mot), phrases dites par la voix
du Labo, chacune sur son image et sous-titrée, second verset récité, puis fin (question, hadith, miftahcoran.fr, voix de fin).

Réglage JSON :
{"nom": "...", "titre": "...", "q": "...", "rec": "Yasser Al-Dossari",
 "versets": [{"audio": "a.wav", "sourate": 3, "passes": [[190, [0.0, 1.5, ...]]], "clip": "x.mp4", "ss": 0, "accroche": "..."}, ...],
 "phrases": [{"audio": "s1.wav", "texte": "...", "source": "...", "clip": "y.mp4", "ss": 0}, ...],
 "ordre": ["v0", "p0", "p1", ..., "v1"], "fin_clip": "z.mp4", "musique": "m.mp3"}
"""
import asyncio, json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import serie as S

FPS, XF, GAP = S.FPS, 0.4, 0.35


def dur(f):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], capture_output=True, text=True).stdout)


def plan(c, ss, d, out, clair=False):
    """Un plan de d secondes, sombre et lent ; vidéo couchée en basse définition montrée entière sur fond flou."""
    wh = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", c],
                        capture_output=True, text=True).stdout.strip().split("\n")[0].split(",")
    cd = dur(c) - ss
    slow = max(1.0, min(2.2, (d + 0.3) / max(cd - 0.2, 0.5)))
    grade = "eq=brightness=0.06:contrast=1.15:saturation=1.0" if clair else "eq=brightness=-0.14:contrast=1.04:saturation=0.8,vignette=PI/3.6"
    if int(wh[0]) > int(wh[1]):
        vf = (f"setpts={slow:.3f}*(PTS-STARTPTS),fps={FPS},split[a][b];[a]scale=-2:1920,crop=1080:1920,boxblur=30:2,eq=brightness=-0.25:saturation=0.6[bg];"
              f"[b]scale=1080:-2[fg];[bg][fg]overlay=0:(H-h)/2,{grade},format=yuv420p")
    else:
        vf = (f"setpts={slow:.3f}*(PTS-STARTPTS),fps={FPS},scale=w='ceil(1080*(1+0.05*t/{d})/2)*2':h=-2:eval=frame,"
              f"crop=1080:1920:(iw-1080)/2:(ih-1920)/2,{grade},format=yuv420p")
    S.sh(["ffmpeg", "-v", "error", "-y", "-ss", f"{ss:.2f}", "-stream_loop", "-1", "-i", c, "-t", f"{d + XF:.3f}", "-filter_complex", vf,
          "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-r", str(FPS), out])


CAP = """<html><head><style>{css}
.cap{{position:absolute;left:80px;right:80px;top:1080px;text-align:center;font:700 60px/1.3 Atk;color:#fff;
text-shadow:0 3px 14px #000,0 0 30px rgba(0,0,0,.9)}}
.src{{margin-top:26px;font:400 32px Atk;color:#f1d58a;letter-spacing:1px;text-shadow:0 2px 10px #000}}
.sh{{position:absolute;left:-200px;right:-200px;top:900px;height:800px;background:radial-gradient(ellipse at center,rgba(0,0,0,.55),rgba(0,0,0,0) 70%)}}
</style></head><body><div class="sh"></div><div class="cap">{t}{s}</div>
<div class="bot">MIFTAHCORAN.FR</div></body></html>"""


async def legendes(c, work, mif):
    from playwright.async_api import async_playwright
    css = S.fonts_css(mif) + S.CSS
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        pg = await b.new_page(viewport={"width": 1080, "height": 1920})
        for i, ph in enumerate(c["phrases"]):
            s = f'<div class="src">{ph["source"]}</div>' if ph.get("source") else ""
            await pg.set_content(CAP.format(css=css, t=ph["texte"], s=s))
            await pg.evaluate("document.fonts.ready")
            await pg.screenshot(path=f"{work}/cap{i}.png", omit_background=True)
        await b.close()


def main(cfg, outdir):
    c = json.load(open(cfg))
    mif = os.environ.get("MIFTAH_DIR", "/home/claude/miftah")
    logo = os.environ.get("MIFTAH_LOGO", "/tmp/logo.png")
    work = f"/tmp/doc-work/{c['nom']}"
    subprocess.run(["rm", "-rf", work]); os.makedirs(work)
    dst = f"{outdir}/{c['nom']}"; os.makedirs(dst, exist_ok=True)
    fv = c.get("fin_voix") or os.path.join(S.HERE, "fin-voix.wav")
    if c.get("suite_voix"):  # série : « La suite demain : abonnez-vous pour ne pas la rater » après la voix de fin
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", fv, "-i", c["suite_voix"], "-filter_complex",
                        "[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=pad_dur=0.35[a];[1:a]aresample=44100,aformat=channel_layouts=stereo[b];[a][b]concat=n=2:v=0:a=1[o]",
                        "-map", "[o]", f"{work}/fin-suite.wav"], check=True)
        fv = f"{work}/fin-suite.wav"
    tail = S.FIN_GAP + dur(fv) + 0.6
    # 1. pages des versets (mot à mot) avec serie.pages, une fois par verset
    vpng = []
    for k, v in enumerate(c["versets"]):
        A = json.load(open(f"{mif}/s/{v['sourate']:03d}.json"))
        vs = sorted({x for x, _ in v["passes"]})
        p = {"seg": [[v["sourate"], vs[0], vs[-1]]], "titre": c["titre"], "q": c["q"], "rec": v.get("rec", c["rec"]), "mot": True, "accroche": v.get("accroche", "")}
        ev = [(t, v["sourate"], x, [w["a"] for w in A["ay"][x - 1]], j) for x, ts in v["passes"] for j, t in enumerate(ts)]
        wv = f"{work}/v{k}"; os.makedirs(wv)
        segs = asyncio.run(S.pages(p, ev, dur(v["audio"]), wv, mif, logo))
        vpng.append([(sg["png"], sg["b"] - sg["a"]) for sg in segs])
        endpng = f"{wv}/tx/end.png"
    asyncio.run(legendes(c, work, mif))
    # 2. frise : (audio, durée, png(s), clip, ss)
    items = []
    for o in c["ordre"]:
        if o[0] == "v":
            v = c["versets"][int(o[1:])]
            items.append(dict(audio=v["audio"], d=dur(v["audio"]) + 0.5, pngs=vpng[int(o[1:])], clip=v["clip"], ss=v.get("ss", 0), music=False, clair=v.get("clair", False)))
        else:
            ph = c["phrases"][int(o[1:])]
            d = dur(ph["audio"]) + GAP
            items.append(dict(audio=ph["audio"], d=d, pngs=[(f"{work}/cap{int(o[1:])}.png", d)], clip=ph["clip"], ss=ph.get("ss", 0), music=True, clair=ph.get("clair", False)))
    items.append(dict(audio=None, d=tail, pngs=[(endpng, tail)], clip=c["fin_clip"], ss=c.get("fin_ss", 0), music=False))
    total = sum(it["d"] for it in items)
    # 3. fond : un plan par élément, fondus enchaînés
    files = []
    for k, it in enumerate(items):
        f = f"{work}/p{k}.mp4"; plan(it["clip"], it["ss"], it["d"], f, it.get("clair", False)); files.append(f)
    inp, fc, last, t = [], [], "0:v", items[0]["d"]
    for f in files:
        inp += ["-i", f]
    for k in range(1, len(files)):
        fc.append(f"[{last}][{k}:v]xfade=transition=fade:duration={XF}:offset={t:.3f}[x{k}]"); last = f"x{k}"; t += items[k]["d"]
    fc.append(f"[{last}]trim=0:{total:.3f},setpts=PTS-STARTPTS[v]")
    S.sh(["ffmpeg", "-v", "error", "-y", *inp, "-filter_complex", ";".join(fc), "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-r", str(FPS), f"{work}/fond.mp4"])
    # 4. textes
    L = ["ffconcat version 1.0"]
    for it in items:
        tot = 0
        for k, (png, d) in enumerate(it["pngs"]):
            d = d if k < len(it["pngs"]) - 1 else it["d"] - tot
            L += [f"file {png}", f"duration {d:.3f}"]; tot += d
    L += [f"file {endpng}"]
    open(f"{work}/tx.ffconcat", "w").write("\n".join(L) + "\n")
    # 5. son : voix et versets bout à bout, musique de documentaire sous les phrases seulement, voix de fin
    parts, t, mus = [], 0.0, []
    for it in items:
        if it["audio"]:
            parts.append((it["audio"], t))
            if it["music"]:
                mus.append((t, t + it["d"]))
        t += it["d"]
    parts.append((fv, total - tail + S.FIN_GAP))
    ins, fl, labs = [], [], []
    for k, (a, st) in enumerate(parts):
        ins += ["-i", a]
        fl.append(f"[{k}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={int(st * 1000)}:all=1[a{k}]"); labs.append(f"[a{k}]")
    n = len(parts)
    if c.get("musique") and mus:
        m0, m1 = mus[0][0], mus[-1][1]
        ins += ["-stream_loop", "-1", "-i", c["musique"]]
        fl.append(f"[{n}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:{m1 - m0 + 1.5:.3f},volume=0.16,"
                  f"afade=t=in:d=1.2,afade=t=out:st={m1 - m0 - 0.3:.3f}:d=1.6,adelay={int(m0 * 1000)}:all=1[mu]"); labs.append("[mu]"); n += 1
    fl.append(f"{''.join(labs)}amix=inputs={n}:normalize=0:dropout_transition=0,apad=whole_dur={total:.3f}[o]")
    S.sh(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(fl), "-map", "[o]", "-t", f"{total:.3f}", f"{work}/son.wav"])
    name = c["nom"]
    S.sh(["ffmpeg", "-v", "error", "-y", "-i", f"{work}/fond.mp4", "-f", "concat", "-safe", "0", "-i", f"{work}/tx.ffconcat", "-i", f"{work}/son.wav",
          "-filter_complex", f"[1:v]fps={FPS},format=rgba[t];[0:v][t]overlay=0:0:eof_action=pass,format=yuv420p[v]",
          "-map", "[v]", "-map", "2:a", "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-r", str(FPS),
          "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", f"{dst}/{name}.mp4"])
    print(name, f"ok {total:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
