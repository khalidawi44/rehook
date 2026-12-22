#!/usr/bin/env python3
"""Série de récitations façon reel (Fabrice, 20/12/2026).

Modèle : la vidéo de @chahr_2 (54 M de vues) : ambiance sombre et calme, plans lents
de 10 à 13 s enchaînés en fondu, texte discret, la voix dès la première seconde.
Règles Miftâh gardées : verset entier jamais coupé, mot récité surligné, traduction
Hamidullah dessous, aucun être vivant, miftahcoran.fr à la fin.

Audio : EveryAyah (verset par verset). Suivi mot à mot : quran-align (Collin Fair, CC BY 4.0),
déjà dans l'appli Miftâh (t/<récitateur>/NNN.json). Texte et traduction : données de l'appli.

Usage : python3 serie.py --clips DOSSIER [--clips DOSSIER2] --out SORTIE [--only 1,2,3]
"""
import argparse, asyncio, base64, hashlib, json, math, os, re, subprocess, sys, unicodedata, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
NOMS = {"Alafasy_128kbps": "Mishary Rashid Al-Afasy", "Minshawy_Murattal_128kbps": "Muhammad Siddiq Al-Minshawi",
        "Minshawy_Mujawwad_192kbps": "Muhammad Siddiq Al-Minshawi", "Abdul_Basit_Mujawwad_128kbps": "Abdul Basit Abdus-Samad",
        "Abdurrahmaan_As-Sudais_192kbps": "Abdur-Rahman As-Sudais", "Saood_ash-Shuraym_128kbps": "Saoud Ash-Shuraym",
        "Abu_Bakr_Ash-Shaatree_128kbps": "Abu Bakr Ash-Shatri", "Hani_Rifai_192kbps": "Hani Ar-Rifai",
        "Mohammad_al_Tablaway_128kbps": "Muhammad At-Tablawi"}
FPS = 30
SHOT = 11.0      # durée d'un plan, comme la référence (10 à 13 s)
XF = 0.8         # fondu enchaîné
TAIL = 3.2       # écran de fin (remplacé par la durée de la voix de fin si --fin est donné)
FIN_GAP = 0.5


def sh(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(" ".join(cmd[:6]) + "\n" + r.stderr[-1500:])
    return r.stdout


def duree(f):
    return float(sh(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).strip())


def pad3(n):
    return f"{n:03d}"


def audio(p, cache, work, mif):
    """Colle les versets, rend la liste des mots (début en s, sourate, verset, indice du mot)."""
    rec = p["rec"]
    os.makedirs(cache, exist_ok=True)
    parts, ev, off = [], [], 0.0
    for s, a, b in p["seg"]:
        T = json.load(open(f"{mif}/t/{rec}/{pad3(s)}.json"))
        S = json.load(open(f"{mif}/s/{pad3(s)}.json"))
        for v in range(a, b + 1):
            mp3 = f"{cache}/{rec}-{pad3(s)}{pad3(v)}.mp3"
            if not os.path.exists(mp3):
                url = f"https://everyayah.com/data/{rec}/{pad3(s)}{pad3(v)}.mp3"
                urllib.request.urlretrieve(url, mp3 + ".part")
                os.replace(mp3 + ".part", mp3)
            wav = f"{work}/a-{pad3(s)}{pad3(v)}.wav"
            sh(["ffmpeg", "-v", "error", "-y", "-i", mp3, "-ac", "2", "-ar", "44100", wav])
            d = duree(wav)
            words = [w["a"] for w in S["ay"][v - 1]]
            t = T[v - 1] or []
            starts = [t[i] / 1000 for i in range(0, len(t), 2)]
            if len(starts) != len(words):
                # suivi incomplet : mots répartis sur la durée (signalé dans le journal)
                print(f"  suivi approximatif {s}:{v} ({len(starts)} temps pour {len(words)} mots)")
                d0 = (t[0] / 1000) if t else 0.3
                d1 = (t[-1] / 1000) if t else d - 0.3
                starts = [d0 + (d1 - d0) * k / len(words) for k in range(len(words))]
            for k, st in enumerate(starts):
                ev.append((off + st, s, v, words, k))
            parts.append(wav)
            off += d
    lst = f"{work}/a.txt"
    open(lst, "w").write("".join(f"file '{x}'\n" for x in parts))
    out = f"{work}/voix.wav"
    sh(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", out])
    # fin de la voix : dernier mot + sa durée
    s, a, b = p["seg"][-1]
    T = json.load(open(f"{mif}/t/{rec}/{pad3(s)}.json"))
    last = T[b - 1][-1] / 1000 if T[b - 1] else 0
    fin = off - duree(parts[-1]) + last + 0.5
    return out, ev, min(fin, off)


def fonts_css(mif):
    F = f"{mif}/fonts/"
    u = lambda n: "data:font/woff2;base64," + base64.b64encode(open(F + n, "rb").read()).decode()
    return f"""@font-face{{font-family:Amiri;font-weight:700;src:url({u('Amiri-700-arabic.woff2')})}}
@font-face{{font-family:Atk;font-weight:400;src:url({u('AtkinsonHyperlegible-400-latin.woff2')}),url({u('AtkinsonHyperlegible-400-latin-ext.woff2')})}}
@font-face{{font-family:Atk;font-weight:700;src:url({u('AtkinsonHyperlegible-700-latin.woff2')}),url({u('AtkinsonHyperlegible-700-latin-ext.woff2')})}}"""


CSS = """html,body{margin:0;width:1080px;height:1920px;background:transparent;overflow:hidden}
.shade{position:absolute;left:-220px;right:-220px;top:430px;height:1080px;background:radial-gradient(ellipse at center,rgba(0,0,0,.62) 0%,rgba(0,0,0,.45) 45%,rgba(0,0,0,0) 72%)}
.wrap{position:absolute;top:0;bottom:0;left:70px;right:70px;display:flex;flex-direction:column;justify-content:center;text-align:center}
.ar{direction:rtl;font:700 var(--fs)/1.55 Amiri;color:rgba(255,255,255,.96);text-shadow:0 0 26px rgba(0,0,0,.95),0 3px 10px #000}
.ar span{margin:0 9px;display:inline-block}.ar .h{opacity:.5}.ar .c{color:#f1d58a;text-shadow:0 0 26px rgba(241,200,110,.7),0 3px 10px #000}
.fr{margin-top:34px;font:400 var(--ff)/1.4 Atk;color:rgba(255,255,255,.9);text-shadow:0 2px 10px #000,0 0 18px rgba(0,0,0,.9)}
.ref{margin-top:20px;font:400 28px Atk;letter-spacing:3px;color:rgba(241,213,138,.85);text-shadow:0 2px 8px #000}
.acc{font:700 46px/1.25 Atk;color:#f1d58a;letter-spacing:1px;text-shadow:0 2px 12px #000;margin-bottom:10px}
.mot{height:250px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;margin-bottom:30px}
.mot .ma{direction:rtl;font:700 104px/1.2 Amiri;color:#f1d58a;text-shadow:0 0 30px rgba(241,200,110,.6),0 3px 10px #000}
.mot .mf{font:700 50px/1.15 Atk;color:#fff;background:rgba(0,0,0,.55);border:2px solid rgba(241,213,138,.7);border-radius:18px;padding:10px 26px;max-width:900px;text-shadow:0 2px 8px #000}
.bot{position:absolute;bottom:230px;width:100%;text-align:center;font:400 28px Atk;letter-spacing:2px;color:rgba(255,255,255,.7);text-shadow:0 2px 8px #000}
.bot b{display:block;font-weight:400;font-size:24px;letter-spacing:4px;color:rgba(241,213,138,.7);margin-top:8px}
"""
# réduit la taille jusqu'à ce que le bloc tienne entre le haut (200 px) et la signature du bas
FIT = """()=>{const w=document.querySelector('.wrap');const r=document.body.style;let fs=parseFloat(r.getPropertyValue('--fs')),ff=parseFloat(r.getPropertyValue('--ff'));
const h=()=>{let t=0;for(const c of w.children)t+=c.getBoundingClientRect().height+34;return t};
let n=0;while(h()>1240&&n<40){fs-=3;if(fs<74)ff=Math.max(28,ff-1);r.setProperty('--fs',fs+'px');r.setProperty('--ff',ff+'px');n++}return [fs,ff]}"""


def fr(tr, v):
    return re.sub(r"\s*\[\d+\]", "", tr[v - 1][0]).strip()


async def pages(p, ev, fin, work, mif, logo):
    from playwright.async_api import async_playwright
    css = fonts_css(mif) + CSS
    TR, NOM = {}, {}
    for s, a, b in p["seg"]:
        TR[s] = json.load(open(f"{mif}/tr/{pad3(s)}.json"))
        NOM[s] = json.load(open(f"{mif}/s/{pad3(s)}.json"))["n"]
    GL = {s: json.load(open(f"{mif}/s/{pad3(s)}.json"))["ay"] for s, a, b in p["seg"]} if p.get("mot") else {}
    reciter = NOMS.get(p["rec"], p["rec"])
    segs = []
    ev = sorted(ev)
    for i, (t, s, v, ws, j) in enumerate(ev):
        end = ev[i + 1][0] if i + 1 < len(ev) else fin
        segs.append(dict(a=max(0, t - 0.05), b=end, s=s, v=v, ws=ws, j=j))
    segs[0]["a"] = 0.0
    os.makedirs(f"{work}/tx", exist_ok=True)
    lg = "data:image/png;base64," + base64.b64encode(open(logo, "rb").read()).decode()
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        pg = await b.new_page(viewport={"width": 1080, "height": 1920})
        cache = {}
        for i, sg in enumerate(segs):
            sp = "".join(f'<span class="{"c" if k == sg["j"] else ("h" if k > sg["j"] else "")}">{w}</span>' for k, w in enumerate(sg["ws"]))
            L = sum(len(w) for w in sg["ws"])
            key = (sg["s"], sg["v"])
            if key not in cache:
                cache[key] = (96 if L <= 40 else 86 if L <= 70 else 78 if L <= 120 else 70, 40 if len(fr(TR[sg["s"]], sg["v"])) < 260 else 34)
            fs, ff = cache[key][:2]
            mot = ""
            acc = f'<div class="acc">{p["accroche"]}</div>' if p.get("accroche") else ""
            if GL:
                w = GL[sg["s"]][sg["v"] - 1][sg["j"]]
                g = re.sub(r"\s*·\s*", " : ", w.get("fr", "")).strip()
                mot = f'<div class="mot"><div class="ma">{w["a"]}</div><div class="mf">{g}</div></div>'
            html = f"""<html><head><style>{css}</style></head><body style="--fs:{fs}px;--ff:{ff}px"><div class="shade"></div>
<div class="wrap">{acc}{mot}<div class="ar">{sp}</div><div class="fr">{fr(TR[sg['s']], sg['v'])}</div><div class="ref">{NOM[sg['s']].upper()} {sg['s']}:{sg['v']}</div></div>
<div class="bot">Récitation : {reciter}<b>MIFTAHCORAN.FR</b></div></body></html>"""
            await pg.set_content(html)
            await pg.evaluate("document.fonts.ready")
            if len(cache[key]) == 2:  # première page du verset : on ajuste une fois, puis on garde la même taille
                cache[key] = tuple(await pg.evaluate(FIT)) + (1,)
            else:
                await pg.evaluate(f"()=>{{document.body.style.setProperty('--fs','{cache[key][0]}px');document.body.style.setProperty('--ff','{cache[key][1]}px')}}")
            sg["png"] = f"{work}/tx/{i:03d}.png"
            await pg.screenshot(path=sg["png"], omit_background=True)
        end = f"""<html><head><style>{css}
.e{{position:absolute;top:330px;left:80px;right:80px;text-align:center}}.e img{{width:300px}}
.q{{font:700 58px/1.3 Atk;color:#fff;margin:40px 0 0;text-shadow:0 3px 16px #000}}
.h{{font:400 38px/1.45 Atk;color:rgba(255,255,255,.88);margin-top:60px;text-shadow:0 2px 12px #000}}.h small{{display:block;font-size:28px;color:#e8c766;margin-top:10px}}
.s{{font:700 74px Atk;color:#fff;margin-top:70px;text-shadow:0 3px 16px #000}}.t{{font:400 40px/1.4 Atk;color:#e8c766;margin-top:16px;text-shadow:0 2px 12px #000}}
</style></head><body><div class="shade" style="top:200px;height:1500px"></div><div class="e"><img src="{lg}"><div class="q">{p['q'].replace(' ?', '&nbsp;?')}</div>
<div class="h">« Celui qui indique un bien a la même récompense que celui qui le fait. »<small>Le Prophète ﷺ, Sahîh Muslim 1893</small></div>
<div class="s">miftahcoran.fr</div><div class="t">Apprendre l'arabe et la religion<br>Gratuit, et ça le restera</div></div></body></html>"""
        await pg.set_content(end)
        await pg.evaluate("document.fonts.ready")
        await pg.wait_for_timeout(150)
        await pg.screenshot(path=f"{work}/tx/end.png", omit_background=True)
        await b.close()
    L = ["ffconcat version 1.0"]
    for sg in segs:
        L += [f"file {sg['png']}", f"duration {sg['b'] - sg['a']:.3f}"]
    L += [f"file {work}/tx/end.png", f"duration {TAIL + 1}", f"file {work}/tx/end.png"]
    open(f"{work}/tx.ffconcat", "w").write("\n".join(L) + "\n")
    return segs


def fond(p, idx, clips, total, work):
    """Plans lents et sombres, enchaînés en fondu. Chaque vidéo pioche d'autres plans que la précédente."""
    n = max(2, math.ceil((total + XF) / (SHOT - XF)))
    h = int(hashlib.md5(str(idx).encode()).hexdigest(), 16)
    start = (idx * 7) % max(1, len(clips))
    pick = [clips[(start + k * 3 + (h >> k) % 2) % len(clips)] for k in range(n)] if clips else []
    # Banque rangée par rubrique (préfixe « rubrique-… ») : on suit l'ordre de la vidéo de référence
    # (thé, Médine, rideau, Coran, bougie), en changeant de plan d'une vidéo à l'autre.
    ORDRE = ["the", "medine", "rideau", "coran", "bougie"]
    groupes = {g: [c for c in clips if os.path.basename(c).startswith(g + "-")] for g in ORDRE}
    if all(groupes.values()):
        pick = []
        for k in range(n):
            g = groupes[ORDRE[k % len(ORDRE)]]
            pick.append(g[(idx * 3 + k // len(ORDRE) * 5 + (h >> k) % 2) % len(g)])
    # plans numérotés (« 01-… ») : on les prend dans cet ordre, sans tirage
    if clips and all(re.match(r"\d\d-", os.path.basename(c)) for c in clips):
        pick = [sorted(clips)[k % len(clips)] for k in range(n)]
    # pas deux fois le même plan dans une vidéo si on peut l'éviter

    seen, uniq = set(), []
    for k, c in enumerate(pick):
        alt = c
        r = 0
        while alt in seen and r < len(clips):
            r += 1
            alt = clips[(clips.index(c) + r) % len(clips)]
        seen.add(alt)
        uniq.append(alt)
    # plans imposés (« plans » : [{"f": chemin, "t": début dans la vidéo, "ss": départ dans le clip, "clair": bool}]) :
    # chaque plan commence au mot qu'il illustre (règle n° 1 : on voit ce qui est récité)
    imp = p.get("plans")
    if imp:
        uniq = [x["f"] for x in imp]
        cuts = [x["t"] for x in imp][1:]
        durs = [(cuts[k] if k < len(cuts) else total) - imp[k]["t"] + (XF if k < len(cuts) else 0) for k in range(len(imp))]
    files = []
    for k, c in enumerate(uniq):
        d = durs[k] if imp else SHOT
        cd = duree(c)
        slow = max(1.0, min(1.8, (d + 0.5) / max(cd - 0.6, 0.5)))  # lent, comme la référence
        ss = 0.3 if cd * slow < d + 1 else ((h >> (k + 3)) % 100) / 100 * (cd - d / slow - 0.3) + 0.3
        if imp:
            slow = imp[k].get("lent") or max(1.0, min(1.8, (d + 0.2) / max(cd - imp[k].get("ss", 0.3) - 0.3, 0.5)))
            ss = imp[k].get("ss", 0.3)
        z = 0.06
        vf = (f"setpts={slow:.3f}*(PTS-STARTPTS),fps={FPS},"
              f"scale=w='ceil(max(1080/iw,1920/ih)*iw*(1+{z}*t/{d})/2)*2':h='ceil(max(1080/iw,1920/ih)*ih*(1+{z}*t/{d})/2)*2':eval=frame:flags=bicubic,"
              f"crop=1080:1920:x='(iw-1080)/2':y='(ih-1920)/2',"
              + (f"eq=brightness=0.03:contrast=1.08:saturation=1.15," if imp and imp[k].get("clair") else f"eq=brightness=-0.17:contrast=1.04:saturation=0.72,colorbalance=rs=0.05:gs=0.01:bs=-0.05:rh=0.04:bh=-0.04,")
              + ("format=yuv420p" if imp and imp[k].get("clair") else "vignette=PI/3.6,format=yuv420p"))
        wh = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", c],
                            capture_output=True, text=True).stdout.strip().split("\n")[0].split(",")
        if int(wh[0]) > int(wh[1]) and int(wh[1]) < 1600:
            # vidéo couchée en basse définition : montrée entière sur fond flou, jamais recadrée et agrandie
            vf = (f"setpts={slow:.3f}*(PTS-STARTPTS),fps={FPS},split[a][b];"
                  + (f"[a]scale=-2:1920,crop=1080:1920,boxblur=30:2,eq=gamma=1.5:brightness=0.02:saturation=1.1[bg];" if imp and imp[k].get("clair") else f"[a]scale=-2:1920,crop=1080:1920,boxblur=30:2,eq=brightness=-0.25:saturation=0.6[bg];")
                  + (f"[b]scale=1080:-2,eq=gamma=1.6:contrast=1.12:saturation=1.3[fg];" if imp and imp[k].get("clair") else f"[b]scale=1080:-2,eq=brightness=-0.08:contrast=1.04:saturation=0.85[fg];")
                  + f"[bg][fg]overlay=0:(H-h)/2" + (",format=yuv420p" if imp and imp[k].get("clair") else ",vignette=PI/3.6,format=yuv420p"))
        out = f"{work}/p{k}.mp4"
        sh(["ffmpeg", "-v", "error", "-y", "-ss", f"{ss:.2f}", "-stream_loop", "-1", "-i", c, "-t", f"{d:.3f}", "-vf", vf,
            "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-r", str(FPS), out])
        files.append(out)
    # chaîne de fondus
    inp, fc, last, t = [], [], "0:v", (cuts[0] + XF if imp and cuts else SHOT)
    for f in files:
        inp += ["-i", f]
    for k in range(1, len(files)):
        o = f"x{k}"
        fc.append(f"[{last}][{k}:v]xfade=transition=fade:duration={XF}:offset={t - XF:.3f}[{o}]")
        last, t = o, (cuts[k] + XF if imp and k < len(cuts) else t + SHOT - XF)
    fc.append(f"[{last}]fade=in:st=0:d=0.3,trim=0:{total:.3f},setpts=PTS-STARTPTS[v]")
    out = f"{work}/fond.mp4"
    sh(["ffmpeg", "-v", "error", "-y", *inp, "-filter_complex", ";".join(fc), "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast",
        "-crf", "19", "-r", str(FPS), out])
    return out, [os.path.basename(c) for c in uniq]


async def couverture(p, fondv, out, mif, logo, first_words):
    from playwright.async_api import async_playwright
    bg = f"{os.path.dirname(out)}/_cov.jpg"
    sh(["ffmpeg", "-v", "error", "-y", "-ss", "2", "-i", fondv, "-frames:v", "1", bg])
    u = lambda f, t: f"data:{t};base64," + base64.b64encode(open(f, "rb").read()).decode()
    s0 = p["seg"][0][0]
    nom = json.load(open(f"{mif}/s/{pad3(s0)}.json"))["n"]
    titre = p["titre"]
    tsz = 92 if len(titre) < 28 else 76 if len(titre) < 45 else 64
    html = f"""<html><head><style>{fonts_css(mif)}
body{{margin:0;width:1080px;height:1920px;background:url({u(bg, 'image/jpeg')}) center/cover;font-family:Atk;overflow:hidden}}
.sh{{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.55),rgba(0,0,0,.15) 40%,rgba(0,0,0,.25) 60%,rgba(0,0,0,.75))}}
.c{{position:absolute;top:330px;left:70px;right:70px;text-align:center;color:#fff}}
img{{width:230px}}.k{{font:700 40px Atk;letter-spacing:8px;color:#e8c766;margin-top:18px;text-shadow:0 2px 12px #000}}
.ar{{direction:rtl;font:700 104px/1.45 Amiri;margin-top:40px;text-shadow:0 0 40px rgba(0,0,0,.9),0 0 30px rgba(243,190,80,.6)}}
.t{{font:700 {tsz}px/1.1 Atk;margin-top:60px;text-shadow:0 4px 24px #000,0 0 6px #000}}
.s{{font:400 46px Atk;color:#f3d27a;margin-top:34px;text-shadow:0 2px 14px #000}}
</style></head><body><div class="sh"></div><div class="c"><img src="{u(logo, 'image/png')}"><div class="k">{('SOURATE ' + nom).upper()}</div>
<div class="ar">{' '.join(first_words)}</div><div class="t">{titre}</div><div class="s">{p['rec'] if p['rec'].startswith('Rappel') else 'Récitation : ' + NOMS.get(p['rec'], p['rec'])}</div></div></body></html>"""
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        pg = await b.new_page(viewport={"width": 1080, "height": 1920})
        await pg.set_content(html)
        await pg.evaluate("document.fonts.ready")
        await pg.wait_for_timeout(250)
        await pg.screenshot(path=out)
        await b.close()
    os.remove(bg)


def description(p, mif, path, plans):
    L = [p["q"], ""]
    for s, a, b in p["seg"]:
        TR = json.load(open(f"{mif}/tr/{pad3(s)}.json"))
        nom = json.load(open(f"{mif}/s/{pad3(s)}.json"))["n"]
        txt = " ".join(fr(TR, v) for v in range(a, b + 1))
        ref = f"{s}:{a}" if a == b else f"{s}:{a}-{b}"
        L += [f"« {txt} »", f"Sourate {nom}, {ref}, traduction Muhammad Hamidullah", ""]
    L += [f"Récitation : {NOMS.get(p['rec'], p['rec'])}", "",
          "Le Prophète ﷺ a dit : « Celui qui indique un bien a la même récompense que celui qui le fait. » (Sahîh Muslim 1893)",
          "Partagez, commentez, et apprenez l'arabe du Coran gratuitement : https://miftahcoran.fr", "",
          "#coran #quran #islam #recitation #miftah"]
    open(path, "w").write("\n".join(L) + "\n")
    open(path.replace("description.txt", "sources.txt"), "w").write(
        f"Audio : EveryAyah.com ({p['rec']}), verset par verset. Droits des enregistrements : non confirmés.\n"
        "Suivi mot à mot : quran-align, Collin Fair, CC BY 4.0 (données de l'appli Miftâh).\n"
        "Texte arabe : données de l'appli Miftâh. Traduction : Muhammad Hamidullah (QuranEnc), sans modification.\n"
        f"Plans : {', '.join(plans)}. Aucun être vivant.\n")


def slug(p):
    t = unicodedata.normalize("NFKD", p["titre"].replace("œ", "oe").lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:45].strip("-")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clips", action="append", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--miftah", default=os.environ.get("MIFTAH_DIR", "/home/claude/miftah"))
    ap.add_argument("--logo", default=os.environ.get("MIFTAH_LOGO", "/tmp/logo.png"))
    ap.add_argument("--only", default="")
    ap.add_argument("--work", default="/tmp/serie-work")
    ap.add_argument("--fin", default=os.path.join(HERE, "fin-voix.wav"), help="voix de fin (rideau miftahcoran.fr)")
    ap.add_argument("--skip", default="", help="numéros à ne pas refaire")
    a = ap.parse_args()
    P = json.load(open(f"{HERE}/passages.json"))
    clips = sorted(os.path.join(d, f) for d in a.clips for f in os.listdir(d)
                   if f.lower().endswith((".mp4", ".webm", ".mov")) and not f.startswith("."))
    only = {int(x) for x in a.only.split(",") if x}
    for i, p in enumerate(P, 1):
        if only and i not in only:
            continue
        if i in {int(x) for x in a.skip.split(",") if x}:
            continue
        name = f"{i:02d}-{slug(p)}"
        dst = f"{a.out}/{name}"
        if os.path.exists(f"{dst}/{name}.mp4"):
            print(name, "déjà faite");continue
        os.makedirs(dst, exist_ok=True)
        work = f"{a.work}/{i:02d}"
        subprocess.run(["rm", "-rf", work]);os.makedirs(work)
        print(name, "…", flush=True)
        voix, ev, fin = audio(p, f"{a.work}/cache", work, a.miftah)
        global TAIL
        if a.fin and os.path.exists(a.fin):
            TAIL = FIN_GAP + duree(a.fin) + 0.6
            # voix de la récitation, un court silence, puis la fin dite par le narrateur
            sh(["ffmpeg", "-v", "error", "-y", "-i", voix, "-i", a.fin, "-filter_complex",
                f"[0:a]atrim=0:{fin:.3f},afade=t=out:st={fin - 0.6:.3f}:d=0.6,apad=pad_dur={FIN_GAP}[r];[1:a]aresample=44100,aformat=channel_layouts=stereo[f];[r][f]concat=n=2:v=0:a=1[o]",
                "-map", "[o]", f"{work}/voix-fin.wav"])
            voix = f"{work}/voix-fin.wav"
        total = fin + TAIL
        segs = asyncio.run(pages(p, ev, fin, work, a.miftah, a.logo))
        fondv, plans = fond(p, i, clips, total, work)
        tmp = f"{dst}/{name}.tmp.mp4"
        sh(["ffmpeg", "-v", "error", "-y", "-i", fondv, "-f", "concat", "-safe", "0", "-i", f"{work}/tx.ffconcat", "-i", voix,
            "-filter_complex", f"[1:v]fps={FPS},format=rgba[t];[0:v][t]overlay=0:0:eof_action=pass,format=yuv420p[v];" +
            (f"[2:a]apad=whole_dur={total:.3f},aresample=44100[a]" if voix.endswith("voix-fin.wav") else f"[2:a]atrim=0:{fin:.3f},afade=t=out:st={fin - 0.6:.3f}:d=0.6,apad=whole_dur={total:.3f},aresample=44100[a]"),
            "-map", "[v]", "-map", "[a]", "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-r", str(FPS),
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", tmp])
        os.replace(tmp, f"{dst}/{name}.mp4")
        s0, a0, _ = p["seg"][0]
        first = json.load(open(f"{a.miftah}/s/{pad3(s0)}.json"))["ay"][a0 - 1]
        asyncio.run(couverture(p, fondv, f"{dst}/{name}-couverture.png", a.miftah, a.logo, [w["a"] for w in first][:5]))
        description(p, a.miftah, f"{dst}/description.txt", plans)
        subprocess.run(["rm", "-rf", work])
        print(name, f"ok {total:.0f} s", flush=True)


if __name__ == "__main__":
    main()
