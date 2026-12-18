"""Labo des voix de Rehook : garder seulement la voix d'un passage (retire musique et bruits de fond).

Usage : python tools/voix-isoler.py <entree.wav> <sortie.wav>
Séparation Demucs (modèle htdemucs), sur le processeur, par tranches de 10 s.
Écrit des lignes « PROGRESS a/b » pour que Rehook affiche l'avancement.
Demande le paquet demucs (Rehook l'installe dans le moteur de voix au premier usage).
"""
import sys

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model


def main():
    src, out = sys.argv[1], sys.argv[2]
    model = get_model("htdemucs")
    model.eval()
    sr = model.samplerate
    wav, rate = sf.read(src, dtype="float32", always_2d=True)  # (n, canaux)
    if rate != sr:
        import julius

        wav = julius.resample_frac(torch.from_numpy(wav.T.copy()), rate, sr).numpy().T
    if wav.shape[1] == 1:
        wav = np.repeat(wav, 2, axis=1)
    x = torch.from_numpy(wav[:, :2].T.copy())
    ref = x.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    x = (x - mean) / std
    vocals_i = model.sources.index("vocals")
    step = sr * 10
    parts = []
    n = max(1, -(-x.shape[1] // step))
    torch.set_num_threads(max(1, torch.get_num_threads()))
    with torch.no_grad():
        for k in range(n):
            print(f"PROGRESS {k}/{n}", flush=True)
            seg = x[:, k * step : (k + 1) * step]
            est = apply_model(model, seg[None], overlap=0.25, split=True, progress=False)[0]
            parts.append(est[vocals_i])
    print(f"PROGRESS {n}/{n}", flush=True)
    v = torch.cat(parts, dim=1) * std + mean
    sf.write(out, v.mean(0).numpy(), sr)


if __name__ == "__main__":
    main()
