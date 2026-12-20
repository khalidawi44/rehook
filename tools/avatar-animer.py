# -*- coding: utf-8 -*-
"""Donne vie à une photo de visage, avant et après la synchronisation des lèvres.

  base   : photo -> vidéo où la tête bouge un peu, les yeux clignent, le vent passe dans les cheveux.
  effets : vidéo (lèvres déjà synchronisées) -> bisou à la fin, cœur qui bat puis s'envole vers l'écran, neige, son.

Tout est réglé par un fichier de réglages (JSON), le même pour les deux passes :
  tete        0 à 1    ampleur des mouvements de tête
  clignements vrai/faux
  yeux        1 par défaut, plus grand pour un personnage de dessin animé aux grands yeux
  vent        0 à 1    force du vent ; « masque » : image blanche là où ça doit bouger (cheveux), sinon autour du visage
  bisou       vrai/faux (à la fin, après la voix)
  coeur       {x, y, envol} en fraction de l'image, ou rien
  neige       vrai/faux
  fin         secondes ajoutées après la voix (pour le bisou et l'envol)

Écrit « PROGRESS 0.42 » au fil du calcul.
"""
import argparse
import json
import math
import random
import subprocess

import cv2
import numpy as np

IPS = 25


def clamp(v, a, b):
    return max(a, min(b, v))


def lisse(x):
    x = clamp(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def cloche(t, debut, duree):
    """0 hors de [debut, debut+duree], monte puis redescend en douceur."""
    d = (t - debut) / max(1e-6, duree)
    return math.sin(math.pi * d) ** 2 if 0 <= d <= 1 else 0.0


class Scene:
    """Tout ce qu'on sait de la photo : visage, yeux, bouche, et le déroulé (clignements, rafales, bisou)."""

    def __init__(self, img, cfg, duree, modeles):
        self.cfg = cfg
        self.duree = duree
        h0, w0 = img.shape[:2]
        k = clamp(1080.0 / max(h0, w0), 1.0, 2.0) if max(h0, w0) < 1080 else min(1.0, 1280.0 / max(h0, w0))
        W, H = int(w0 * k) // 2 * 2, int(h0 * k) // 2 * 2
        self.img = cv2.resize(img, (W, H), interpolation=cv2.INTER_LANCZOS4 if k > 1 else cv2.INTER_AREA)
        self.W, self.H = W, H
        det = cv2.FaceDetectorYN.create(modeles + "/yunet.onnx", "", (W, H), 0.3, 0.3, 50)
        _, faces = det.detect(self.img)
        if faces is None or not len(faces):
            raise SystemExit("ERREUR Aucun visage trouvé sur la photo. Il faut un visage assez grand, bien visible.")
        f = max(faces, key=lambda f: f[2] * f[3])
        self.fx, self.fy, self.fw, self.fh = [float(v) for v in f[:4]]
        self.oeil_g, self.oeil_d = (float(f[4]), float(f[5])), (float(f[6]), float(f[7]))
        self.bouche = ((float(f[10]) + float(f[12])) / 2, (float(f[11]) + float(f[13])) / 2)
        self.larg_bouche = math.hypot(f[12] - f[10], f[13] - f[11])
        self.angle = math.degrees(math.atan2(self.oeil_d[1] - self.oeil_g[1], self.oeil_d[0] - self.oeil_g[0]))
        self.cx, self.cy = self.fx + self.fw / 2, self.fy + self.fh / 2
        self.yy, self.xx = np.mgrid[0:H, 0:W].astype(np.float32)
        # Zone de la tête : pleine au centre, fondue vers le reste de l'image. Pivot au cou.
        r = np.sqrt(((self.xx - self.cx) / (self.fw * 0.95)) ** 2 + ((self.yy - (self.cy - self.fh * 0.12)) / (self.fh * 1.05)) ** 2)
        p = np.clip(1.25 - r, 0, 1)
        self.poids = cv2.GaussianBlur(p * p * (3 - 2 * p), (0, 0), max(3.0, self.fw * 0.06))
        self.pivot = (self.cx, self.fy + self.fh * 1.2)
        # Relief : le centre du visage bouge plus que les bords quand la tête tourne (faux effet de profondeur).
        self.relief = np.exp(-(((self.xx - self.cx) / (self.fw * 0.55)) ** 2 + ((self.yy - self.cy) / (self.fh * 0.6)) ** 2))
        # Vent : masque peint, sinon les cheveux supposés autour du visage.
        self.vent = self._masque_vent()
        self.phase = (self.xx * 0.013 + self.yy * 0.021).astype(np.float32)
        rnd = random.Random(7)
        self.clins, t = [], 1.3
        while t < duree:
            self.clins.append(t)
            t += rnd.uniform(2.3, 4.2)
        self.rafales, t = [], rnd.uniform(0.5, 1.5)
        while t < duree:
            self.rafales.append((t, rnd.uniform(1.6, 2.8)))
            t += rnd.uniform(3.0, 5.5)
        self.t_bisou = duree - float(cfg.get("fin", 3.0)) + 0.35 if cfg.get("bisou") else None

    def _masque_vent(self):
        cfg = self.cfg
        if not float(cfg.get("vent") or 0):
            return None
        chemin = cfg.get("masque")
        if chemin:
            m = cv2.imread(chemin, cv2.IMREAD_GRAYSCALE)
            if m is not None:
                m = cv2.resize(m, (self.W, self.H), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
                return cv2.GaussianBlur(m, (0, 0), max(2.0, self.fw * 0.03))
        # Sans masque : une couronne autour du visage (là où sont en général les cheveux), jamais le visage lui-même.
        dehors = np.clip(1.9 - np.sqrt(((self.xx - self.cx) / (self.fw * 0.75)) ** 2 + ((self.yy - (self.cy - self.fh * 0.1)) / (self.fh * 0.9)) ** 2), 0, 1)
        dedans = np.clip(np.sqrt(((self.xx - self.cx) / (self.fw * 0.56)) ** 2 + ((self.yy - self.cy) / (self.fh * 0.66)) ** 2) - 1.0, 0, 1)
        return cv2.GaussianBlur(np.minimum(dehors, dedans * 3).clip(0, 1), (0, 0), max(2.0, self.fw * 0.04))

    # ----- déroulé -----
    def ferme(self, t):
        """Paupières : 0 ouvertes, 1 fermées (clignements, et yeux fermés pendant le bisou)."""
        f = 0.0
        if self.cfg.get("clignements", True):
            for c in self.clins:
                f = max(f, cloche(t, c, 0.3) ** 0.6)
        if self.t_bisou is not None:
            f = max(f, lisse((t - self.t_bisou) / 0.25) * lisse((self.t_bisou + 1.05 - t) / 0.25))
        return f

    def bisou(self, t):
        return 0.0 if self.t_bisou is None else cloche(t, self.t_bisou, 1.1)

    def mouvement(self, t):
        """Rotation (degrés), hochement et tour de tête (pixels), zoom : plusieurs rythmes mêlés, jamais réguliers."""
        a = float(self.cfg.get("tete", 0.6))
        s = self.fw / 200.0
        rot = a * (2.6 * math.sin(2 * math.pi * t / 5.3) + 1.1 * math.sin(2 * math.pi * t / 2.1 + 1.0) + 0.5 * math.sin(2 * math.pi * t / 0.9 + 2.0))
        haut = a * s * (3.0 * math.sin(2 * math.pi * t / 3.4 + 0.5) + 1.2 * math.sin(2 * math.pi * t / 1.3))
        tour = a * s * (7.0 * math.sin(2 * math.pi * t / 6.1 + 0.8) + 2.5 * math.sin(2 * math.pi * t / 2.7))
        zoom = 1.0 + 0.012 * math.sin(2 * math.pi * t / 7.0) * a
        b = self.bisou(t)  # elle se penche un peu vers l'avant pour le bisou
        return rot + 2.5 * b, haut + 5.0 * s * b, tour, zoom + 0.035 * b

    def rafale(self, t):
        return max([cloche(t, d, l) for d, l in self.rafales] + [0.0])

    # ----- image de base -----
    def paupieres(self, img, f):
        if f <= 0.01:
            return img
        out = img.astype(np.float32)
        g = float(self.cfg.get("yeux", 1.0))
        a, b = self.fw * 0.125 * g, self.fw * 0.072 * g
        r = math.radians(self.angle)
        ux, uy = math.cos(r), math.sin(r)
        vx, vy = -uy, ux
        for cx, cy in (self.oeil_g, self.oeil_d):
            x0, x1 = int(clamp(cx - a * 1.6, 0, self.W)), int(clamp(cx + a * 1.6, 0, self.W))
            y0, y1 = int(clamp(cy - b * 3.2, 0, self.H)), int(clamp(cy + b * 3.2, 0, self.H))
            xx, yy = self.xx[y0:y1, x0:x1], self.yy[y0:y1, x0:x1]
            u = (xx - cx) * ux + (yy - cy) * uy
            v = (xx - cx) * vx + (yy - cy) * vy

            def couleur(px, py):
                px, py = int(clamp(px, 3, self.W - 4)), int(clamp(py, 3, self.H - 4))
                return img[py - 2:py + 3, px - 3:px + 4].reshape(-1, 3).mean(0)

            peau = couleur(cx + vx * b * 2.5, cy + vy * b * 2.5)     # sous l'œil
            haut = couleur(cx - vx * b * 1.4, cy - vy * b * 1.4)     # juste au-dessus (fard ou paupière)
            dans = ((u / (a * 1.12)) ** 2 + (v / (b * 1.2)) ** 2) < 1
            bas = -b * 1.2 + f * b * 2.3
            m = cv2.GaussianBlur((dans & (v < bas)).astype(np.float32), (0, 0), max(1.0, b * 0.08))[..., None]
            mel = np.clip((v + b * 1.2) / (b * 2.4), 0, 1)[..., None]
            col = haut * (1 - mel) * 0.8 + peau * (0.2 + 0.8 * mel)
            zone = out[y0:y1, x0:x1] * (1 - m) + col * m
            cils = dans & (np.abs(v - bas) < max(1.2, b * 0.1)) & (f > 0.15)
            mc = cv2.GaussianBlur(cils.astype(np.float32), (0, 0), max(0.8, b * 0.05))[..., None] * 0.85
            out[y0:y1, x0:x1] = zone * (1 - mc) + np.array([40, 30, 45]) * mc
        return out.astype(np.uint8)

    def base(self, t):
        img = self.paupieres(self.img, self.ferme(t))
        rot, haut, tour, zoom = self.mouvement(t)
        ang = np.radians(rot) * self.poids
        c, s = np.cos(ang), np.sin(ang)
        rx, ry = self.xx - self.pivot[0], self.yy - self.pivot[1]
        mx = self.pivot[0] + c * rx + s * ry - tour * self.poids * (0.35 + 0.65 * self.relief)
        my = self.pivot[1] - s * rx + c * ry - haut * self.poids
        if self.vent is not None:
            f = float(self.cfg.get("vent") or 0) * self.fw * 0.045
            r = 0.25 + 0.75 * self.rafale(t)  # un souffle léger tout le temps, des rafales par moments
            onde = np.sin(self.phase * (400.0 / self.fw) - t * 5.2) + 0.5 * np.sin(self.phase * (900.0 / self.fw) - t * 8.3 + 1.7)
            mx = mx - self.vent * f * r * (onde + 0.9)
            my = my - self.vent * f * r * 0.35 * np.cos(self.phase * (400.0 / self.fw) - t * 4.1)
        # zoom très lent autour du visage (respiration)
        mx = self.cx + (mx - self.cx) / zoom
        my = self.cy + (my - self.cy) / zoom
        return cv2.remap(img, mx.astype(np.float32), my.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


def encodeur(ffmpeg, W, H, sortie, son=None):
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(IPS), "-i", "-"]
    if son:
        cmd += ["-i", son, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-shortest"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast" if not son else "medium", "-crf", "14" if not son else "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", sortie]
    return subprocess.Popen(cmd, stdin=subprocess.PIPE)


def passe_base(a, cfg):
    img = cv2.imread(a.image)
    if img is None:
        raise SystemExit("ERREUR Photo illisible.")
    sc = Scene(img, cfg, a.duree, a.modeles)
    enc = encodeur(a.ffmpeg, sc.W, sc.H, a.sortie)
    n = int(a.duree * IPS)
    for i in range(n):
        enc.stdin.write(sc.base(i / IPS).tobytes())
        if i % 10 == 0:
            print(f"PROGRESS {i / n:.3f}", flush=True)
    enc.stdin.close()
    if enc.wait() != 0:
        raise SystemExit("ERREUR L'encodage de la vidéo a échoué.")


def passe_effets(a, cfg):
    img = cv2.imread(a.image)
    sc = Scene(img, cfg, a.duree, a.modeles)
    W, H = sc.W, sc.H
    cap = cv2.VideoCapture(a.video)
    enc = encodeur(a.ffmpeg, W, H, a.sortie, a.son)
    yy, xx = sc.yy, sc.xx
    rng = np.random.default_rng(3)
    nf = 90
    flocons = np.column_stack([rng.uniform(0, W, nf), rng.uniform(0, H, nf), rng.uniform(1.2, 3.6, nf) * W / 1056, rng.uniform(25, 70, nf) * H / 988, rng.uniform(0, 6.28, nf)])
    th = np.linspace(0, 2 * math.pi, 140)
    hx, hy = 16 * np.sin(th) ** 3, -(13 * np.cos(th) - 5 * np.cos(2 * th) - 2 * np.cos(3 * th) - np.cos(4 * th))
    coeur = cfg.get("coeur")
    n = int(a.duree * IPS)
    t_envol = (sc.t_bisou + 0.55) if (coeur and coeur.get("envol") and sc.t_bisou is not None) else (a.duree - 1.6 if coeur and coeur.get("envol") else None)
    i = 0
    while i < n:
        ok, f = cap.read()
        if not ok:
            break
        t = i / IPS
        i += 1
        # Bisou : les lèvres se resserrent et avancent.
        b = sc.bisou(t)
        if b > 0.01:
            rot, haut, tour, zoom = sc.mouvement(t)
            bx, by = sc.bouche[0] + tour * 0.9, sc.bouche[1] + haut
            bx, by = sc.cx + (bx - sc.cx) * zoom, sc.cy + (by - sc.cy) * zoom
            lb = sc.larg_bouche * zoom
            g = np.exp(-(((xx - bx) / (lb * 0.95)) ** 2 + ((yy - by) / (lb * 0.6)) ** 2))
            mx = xx + (xx - bx) * g * 0.55 * b          # on lit plus loin du centre : la bouche rétrécit en largeur
            my = yy - (yy - by) * g * 0.22 * b          # et s'arrondit un peu en hauteur
            f = cv2.remap(f, mx.astype(np.float32), my.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        f = f.astype(np.float32)
        # Cœur : apparaît, flotte et bat ; à l'envol il file vers le spectateur et grossit jusqu'à remplir l'écran.
        if coeur:
            app = clamp(t / 0.9, 0.03, 1.0)
            bat = 1 + 0.09 * max(0, math.sin(2 * math.pi * t * 1.15)) ** 3 + 0.05 * max(0, math.sin(2 * math.pi * t * 1.15 - 0.9)) ** 3
            ox, oy = float(coeur.get("x", 0.1)) * W + 4 * math.sin(t * 1.3), float(coeur.get("y", 0.35)) * H + 6 * math.sin(t * 0.9)
            taille = W / 340.0 * app * bat
            opac = 0.93
            if t_envol is not None and t >= t_envol:
                e = (t - t_envol) / max(0.3, a.duree - t_envol - 0.15)
                e2 = lisse(e) ** 2
                ox, oy = ox + (W / 2 - ox) * lisse(e * 1.6), oy + (H / 2 - oy) * lisse(e * 1.6)
                taille *= 1 + e2 * 34
                opac = 0.93 * (1 - lisse((e - 0.72) / 0.28) * 0.35)
            pts = np.column_stack([ox + hx * taille, oy + hy * taille]).astype(np.int32)
            forme = np.zeros((H, W), np.float32)
            cv2.fillPoly(forme, [pts], 1.0)
            lueur = cv2.GaussianBlur(cv2.resize(forme, (W // 4, H // 4)), (0, 0), max(2.0, 4.5 * taille))
            lueur = cv2.resize(lueur, (W, H))[..., None] * 0.7 * app
            f = np.clip(f + lueur * np.array([190, 120, 255]), 0, 255)
            corps = cv2.GaussianBlur(forme, (0, 0), 1.2)[..., None] * opac
            deg = np.clip((yy - (oy - 16 * taille)) / (34 * taille), 0, 1)[..., None]
            f = f * (1 - corps) + (np.array([125, 75, 255]) * (1 - deg) + np.array([70, 30, 215]) * deg) * corps
            reflet = np.zeros((H, W), np.float32)
            cv2.ellipse(reflet, (int(ox - 6 * taille), int(oy - 7 * taille)), (max(1, int(3.2 * taille)), max(1, int(2 * taille))), -30, 0, 360, 1.0, -1)
            f = np.clip(f + cv2.GaussianBlur(reflet, (0, 0), max(1.5, taille))[..., None] * 80 * app, 0, 255)
            if t_envol is not None and t >= t_envol:  # éclat doux quand le cœur arrive sur l'écran
                e = (t - t_envol) / max(0.3, a.duree - t_envol - 0.15)
                f = np.clip(f + 255 * 0.55 * lisse((e - 0.8) / 0.2) * np.array([0.92, 0.85, 1.0]), 0, 255)
        if cfg.get("neige"):
            nb = np.zeros((H, W), np.float32)
            for x0, y0, r, v, ph in flocons:
                cv2.circle(nb, (int((x0 + 14 * math.sin(t * 0.8 + ph) + t * 6) % W), int((y0 + v * t) % H)), max(1, int(r)), 1.0, -1, cv2.LINE_AA)
            nb = cv2.GaussianBlur(nb, (0, 0), 1.1)[..., None] * 0.8
            f = f * (1 - nb) + 255 * nb
        enc.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
        if i % 10 == 0:
            print(f"PROGRESS {i / n:.3f}", flush=True)
    enc.stdin.close()
    if enc.wait() != 0:
        raise SystemExit("ERREUR L'encodage de la vidéo a échoué.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("passe", choices=["base", "effets"])
    ap.add_argument("--image", required=True)
    ap.add_argument("--reglages", required=True)
    ap.add_argument("--duree", type=float, required=True)
    ap.add_argument("--sortie", required=True)
    ap.add_argument("--modeles", required=True)
    ap.add_argument("--ffmpeg", default="ffmpeg")
    ap.add_argument("--video")
    ap.add_argument("--son")
    a = ap.parse_args()
    with open(a.reglages, encoding="utf-8") as fh:
        cfg = json.load(fh)
    (passe_base if a.passe == "base" else passe_effets)(a, cfg)
    print("PROGRESS 1.000", flush=True)


if __name__ == "__main__":
    main()
