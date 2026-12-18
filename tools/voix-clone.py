"""Labo des voix de Rehook : voix clonée (Chatterbox) à partir d'un échantillon importé.

Usage : python tools/voix-clone.py <demande.json>
La demande contient :
  mode        "tts" (lire un texte avec la voix) ou "vc" (changer la voix d'un enregistrement)
  ref         échantillon de la voix (wav, 5 à 25 s)
  text        texte à dire (mode tts)
  lang        "fr", "ar", "en"… (mode tts)
  source      enregistrement à transformer (mode vc)
  out         fichier wav à écrire
  exaggeration, cfg, temperature, seed (réglages, facultatifs)
Le script écrit des lignes « PROGRESS a/b » pour que Rehook affiche l'avancement.
Demande le paquet chatterbox-tts (Rehook l'installe avec le bouton « Installer le moteur de voix »).
"""
import json, os, re, sys


def phrases(text: str, maxlen: int = 240):
    """Découpe le texte en phrases (le modèle dit mieux des phrases courtes)."""
    parts = re.split(r"(?<=[.!?؟…])\s+|\n+", text.strip())
    out, cur = [], ""
    for p in parts:
        p = p.strip()
        if not p:
            continue
        if cur and len(cur) + 1 + len(p) > maxlen:
            out.append(cur)
            cur = p
        else:
            cur = (cur + " " + p).strip()
        while len(cur) > maxlen:
            cut = cur.rfind(",", 0, maxlen)
            cut = cut if cut > 40 else cur.rfind(" ", 0, maxlen)
            out.append(cur[: cut + 1].strip())
            cur = cur[cut + 1 :].strip()
    if cur:
        out.append(cur)
    return out


def main():
    req = json.load(open(sys.argv[1], encoding="utf-8"))
    import torch, torchaudio

    torch.set_num_threads(max(1, os.cpu_count() or 2))
    device = "cuda" if torch.cuda.is_available() else "cpu"
    out = req["out"]
    if req.get("mode") == "vc":
        from chatterbox.vc import ChatterboxVC

        print("PROGRESS 0/1", flush=True)
        m = ChatterboxVC.from_pretrained(device=device)
        w = m.generate(audio=req["source"], target_voice_path=req["ref"])
        torchaudio.save(out, w, m.sr)
        print("PROGRESS 1/1", flush=True)
        return

    lang = (req.get("lang") or "fr").lower()
    if lang == "en":
        from chatterbox.tts import ChatterboxTTS

        m = ChatterboxTTS.from_pretrained(device=device)
        gen = lambda t: m.generate(t, audio_prompt_path=req["ref"], exaggeration=req.get("exaggeration", 0.5), cfg_weight=req.get("cfg", 0.5), temperature=req.get("temperature", 0.7))
    else:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        m = ChatterboxMultilingualTTS.from_pretrained(device=device)
        gen = lambda t: m.generate(t, language_id=lang, audio_prompt_path=req["ref"], exaggeration=req.get("exaggeration", 0.5), cfg_weight=req.get("cfg", 0.5), temperature=req.get("temperature", 0.7))

    ps = phrases(req["text"])
    torch.manual_seed(int(req.get("seed", 1234)))
    pieces = []
    gap = torch.zeros(1, int(m.sr * 0.18))
    for i, p in enumerate(ps):
        print(f"PROGRESS {i}/{len(ps)}", flush=True)
        w = gen(p)
        if w.dim() == 1:
            w = w.unsqueeze(0)
        pieces += [w, gap]
    print(f"PROGRESS {len(ps)}/{len(ps)}", flush=True)
    torchaudio.save(out, torch.cat(pieces[:-1], dim=1), m.sr)


if __name__ == "__main__":
    main()
