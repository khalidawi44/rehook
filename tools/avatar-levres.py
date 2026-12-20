# -*- coding: utf-8 -*-
"""Avatar parlant : refait la bouche d'un visage (vidéo ou photo) pour la caler sur une voix.

Le visage vient d'une vraie vidéo : clignements et petits mouvements de tête sont les siens. Seul le bas du visage
est remplacé, image par image, par le modèle Wav2Lip (usage personnel et non commercial, voir sa licence).
La vidéo du visage est lue en aller-retour pour durer aussi longtemps que la voix, sans saut à la reprise.

Usage : python avatar-levres.py --visage v.mp4 --voix v.wav --sortie o.mp4 --modeles DIR --ffmpeg ffmpeg
Écrit des lignes « PROGRESS 0.42 » et, à la fin, « RESULTAT {json} ».
"""
import argparse
import json
import os
import subprocess
import sys
import wave

import cv2
import numpy as np
import torch

IMG = 96        # taille du visage attendue par le modèle
MEL_STEP = 16   # largeur de la fenêtre de son pour une image


def lire_wav(path):
    with wave.open(path, "rb") as w:
        assert w.getframerate() == 16000 and w.getnchannels() == 1 and w.getsampwidth() == 2, "il faut un WAV 16 kHz mono 16 bits"
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


def melspectrogramme(wav):
    """Même réglage que l'entraînement du modèle (16 kHz, 80 bandes, fenêtre 800, pas 200)."""
    import librosa
    wav = np.append(wav[0], wav[1:] - 0.97 * wav[:-1])  # préaccentuation
    d = librosa.stft(y=wav, n_fft=800, hop_length=200, win_length=800)
    base = librosa.filters.mel(sr=16000, n_fft=800, n_mels=80, fmin=55, fmax=7600)
    s = 20 * np.log10(np.maximum(1e-5, np.dot(base, np.abs(d)))) - 20
    return np.clip(8 * ((s + 100) / 100) - 4, -4, 4).astype(np.float32)


def charger_modele(dossier, device):
    sys.path.insert(0, dossier)
    from models.wav2lip import Wav2Lip  # fichiers téléchargés à l'installation, jamais dans le dépôt
    m = Wav2Lip()
    ck = torch.load(os.path.join(dossier, "wav2lip_gan.pth"), map_location="cpu", weights_only=False)
    m.load_state_dict({k.replace("module.", ""): v for k, v in ck["state_dict"].items()})
    return m.to(device).eval()


def lire_visage(path, cote_max):
    """Images du visage, réduites si besoin, gardées compressées en mémoire. Renvoie (images, images_par_seconde)."""
    if os.path.splitext(path)[1].lower() in (".jpg", ".jpeg", ".png", ".webp", ".bmp"):
        img = cv2.imread(path)
        if img is None:
            raise SystemExit("ERREUR Image illisible.")
        return [reduire(img, cote_max)], 25.0
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    fps = fps if 10 <= fps <= 60 else 25.0
    pas = 2 if fps > 31 else 1  # 50 ou 60 images par seconde : une sur deux suffit
    out, n = [], 0
    while len(out) < 1500:  # une minute au plus
        ok, f = cap.read()
        if not ok:
            break
        if n % pas == 0:
            out.append(cv2.imencode(".jpg", reduire(f, cote_max), [cv2.IMWRITE_JPEG_QUALITY, 93])[1])
        n += 1
    cap.release()
    if not out:
        raise SystemExit("ERREUR Vidéo du visage illisible.")
    return [cv2.imdecode(b, cv2.IMREAD_COLOR) for b in out] if len(out) == 1 else out, fps / pas


def reduire(img, cote_max):
    h, w = img.shape[:2]
    k = min(1.0, cote_max / max(h, w))
    w2, h2 = int(w * k) // 2 * 2, int(h * k) // 2 * 2
    return img if (w2, h2) == (w, h) else cv2.resize(img, (w2, h2), interpolation=cv2.INTER_AREA)


def image(images, i):
    f = images[i]
    return f if f.ndim == 3 else cv2.imdecode(f, cv2.IMREAD_COLOR)


def trouver_visages(images, modele):
    """Pour chaque image : centre, largeur, hauteur et inclinaison du plus grand visage, lissés dans le temps,
    ou rien s'il n'y a pas de visage (la bouche n'est alors pas touchée).
    L'inclinaison vient de la ligne des yeux : le visage est redressé avant d'être donné au modèle, qui a appris
    sur des visages droits (une tête penchée donnait une bouche déformée)."""
    h, w = image(images, 0).shape[:2]
    det = cv2.FaceDetectorYN.create(modele, "", (w, h), 0.5, 0.3, 50)
    vus = []
    for i in range(len(images)):
        _, faces = det.detect(image(images, i))
        if faces is not None and len(faces):
            f = max(faces, key=lambda f: f[2] * f[3])
            x, y, fw, fh = f[:4]
            ang = np.degrees(np.arctan2(f[7] - f[5], f[6] - f[4]))  # œil droit moins œil gauche de l'image
            vus.append([x + fw / 2, y + fh / 2, fw, fh, ang if abs(ang) < 50 else 0.0] if fw >= 40 else None)
        else:
            vus.append(None)
    if all(c is None for c in vus):
        raise SystemExit("ERREUR Aucun visage trouvé. Il faut un visage de face, bien éclairé, assez grand dans l'image.")
    if len(vus) == 1:
        return [tuple(float(v) for v in vus[0])]
    # Un trou d'une ou deux images dans une suite de visages : on reprend le cadre voisin.
    for i in range(len(vus)):
        if vus[i] is None:
            avant = next((vus[k] for k in range(i - 1, max(-1, i - 3), -1) if vus[k] is not None), None)
            apres = next((vus[k] for k in range(i + 1, min(len(vus), i + 3)) if vus[k] is not None), None)
            if avant is not None and apres is not None and abs(avant[0] - apres[0]) < avant[2] * 0.5:
                vus[i] = [(a + b) / 2 for a, b in zip(avant, apres)]
    # Lissage par suites continues : jamais à travers un changement de plan (visage absent ou qui saute d'un coup).
    out, debut = [None] * len(vus), 0
    while debut < len(vus):
        if vus[debut] is None:
            debut += 1
            continue
        fin = debut
        while fin + 1 < len(vus) and vus[fin + 1] is not None and abs(vus[fin + 1][0] - vus[fin][0]) < vus[fin][2] * 0.6 and abs(vus[fin + 1][1] - vus[fin][1]) < vus[fin][3] * 0.6:
            fin += 1
        suite = np.array(vus[debut:fin + 1], dtype=np.float32)
        if len(suite) > 4:
            pad = np.pad(suite, ((2, 2), (0, 0)), mode="edge")
            suite = np.stack([pad[i:i + 5].mean(0) for i in range(len(suite))])
        if len(suite) >= 4:  # un visage vu moins de 4 images de suite : sans doute une fausse détection
            for k, c in enumerate(suite):
                out[debut + k] = tuple(float(v) for v in c)
        debut = fin + 1
    return out


def matrice(cadre):
    """Transformation qui amène le visage, redressé, dans le carré attendu par le modèle (avec un peu de menton en plus)."""
    cx, cy, fw, fh, ang = cadre
    fh2 = fh * 1.08
    r = np.radians(ang)
    c, s = np.cos(r), np.sin(r)
    # centre décalé vers le bas le long de l'axe du visage, pour le menton
    cx2, cy2 = cx - s * fh * 0.04, cy + c * fh * 0.04
    sx, sy = IMG / fw, IMG / fh2
    # rotation de -ang autour du centre, puis mise à l'échelle, puis centrage dans le carré
    return np.array([[sx * c, sx * s, IMG / 2 - sx * (c * cx2 + s * cy2)], [-sy * s, sy * c, IMG / 2 - sy * (-s * cx2 + c * cy2)]], dtype=np.float32)


def masque_bas():
    """Dans le carré du modèle : on ne garde que le bas du visage (bouche, mâchoire), bords adoucis, pour ne pas voir de cadre."""
    m = np.zeros((IMG, IMG), np.float32)
    m[int(IMG * 0.54):int(IMG * 0.96), int(IMG * 0.14):int(IMG * 0.86)] = 1.0
    return cv2.GaussianBlur(m, (15, 15), 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--visage", required=True)
    ap.add_argument("--voix", required=True)
    ap.add_argument("--sortie", required=True)
    ap.add_argument("--modeles", required=True)
    ap.add_argument("--ffmpeg", default="ffmpeg")
    ap.add_argument("--cote-max", type=int, default=960)
    ap.add_argument("--lot", type=int, default=16)
    a = ap.parse_args()

    torch.set_grad_enabled(False)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print("ETAPE Lecture du visage", flush=True)
    images, fps = lire_visage(a.visage, a.cote_max)
    cadres = trouver_visages(images, os.path.join(a.modeles, "yunet.onnx"))
    h, w = image(images, 0).shape[:2]

    print("ETAPE Analyse de la voix", flush=True)
    mel = melspectrogramme(lire_wav(a.voix))
    total = int(mel.shape[1] / (80.0 / fps))
    if total < 2:
        raise SystemExit("ERREUR Voix trop courte.")
    # Aller-retour dans la vidéo du visage : pas de saut quand elle recommence.
    n = len(images)
    ordre = list(range(n)) + list(range(n - 2, 0, -1)) if n > 2 else [0]

    print("ETAPE Chargement du modèle", flush=True)
    modele = charger_modele(a.modeles, device)

    enc = subprocess.Popen(
        [a.ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", f"{fps:.3f}", "-i", "-",
         "-i", a.voix, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", a.sortie],
        stdin=subprocess.PIPE)
    print("ETAPE Synchronisation des lèvres", flush=True)
    mk96 = masque_bas()
    for debut in range(0, total, a.lot):
        idx = list(range(debut, min(total, debut + a.lot)))
        mats, faces, mels, fonds = [], [], [], []
        for i in idx:
            k = ordre[i % len(ordre)]
            f = image(images, k).copy()
            # Pas de visage sur cette image (plan large, autre plan) : elle passe telle quelle.
            M = matrice(cadres[k]) if cadres[k] is not None else None
            faces.append(cv2.warpAffine(f, M, (IMG, IMG), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REFLECT) if M is not None else np.zeros((IMG, IMG, 3), np.uint8))
            s = int(i * 80.0 / fps)
            m = mel[:, s:s + MEL_STEP] if s + MEL_STEP <= mel.shape[1] else mel[:, -MEL_STEP:]
            mels.append(m)
            fonds.append(f)
            mats.append(M)
        fa = np.asarray(faces)
        masque = fa.copy()
        masque[:, IMG // 2:] = 0  # le modèle reçoit le visage sans sa moitié basse, plus le visage entier comme repère
        x = torch.from_numpy(np.concatenate((masque, fa), axis=3).transpose(0, 3, 1, 2).astype(np.float32) / 255.0).to(device)
        ms = torch.from_numpy(np.asarray(mels)[:, None]).to(device)
        pred = (modele(ms, x).cpu().numpy().transpose(0, 2, 3, 1) * 255.0)
        for p, f, M in zip(pred, fonds, mats):
            if M is None:
                enc.stdin.write(f.tobytes())
                continue
            # Le visage refait est reposé à sa place, avec son inclinaison, et fondu dans l'image d'origine.
            inv = cv2.WARP_INVERSE_MAP | cv2.INTER_CUBIC
            neuf = cv2.warpAffine(p.astype(np.float32), M, (w, h), flags=inv, borderMode=cv2.BORDER_CONSTANT)
            mk = cv2.warpAffine(mk96, M, (w, h), flags=cv2.WARP_INVERSE_MAP | cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)[..., None]
            # Le modèle travaille en petit (96 pixels) : un peu de netteté rendue après agrandissement.
            ech = max(1.0, 1.0 / max(1e-6, float(np.hypot(M[0, 0], M[0, 1]))))
            neuf = np.clip(cv2.addWeighted(neuf, 1.6, cv2.GaussianBlur(neuf, (0, 0), ech), -0.6, 0), 0, 255)
            f[:] = (neuf * mk + f.astype(np.float32) * (1 - mk)).astype(np.uint8)
            enc.stdin.write(f.tobytes())
        print(f"PROGRESS {min(0.99, (debut + len(idx)) / total):.3f}", flush=True)
    enc.stdin.close()
    if enc.wait() != 0:
        raise SystemExit("ERREUR L'encodage de la vidéo a échoué.")
    print("RESULTAT " + json.dumps({"images": total, "ips": round(fps, 2), "largeur": w, "hauteur": h, "calcul": device}), flush=True)


if __name__ == "__main__":
    main()
