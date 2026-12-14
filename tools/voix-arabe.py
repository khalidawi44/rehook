"""Voix arabe au même timbre que la narration française (clone de la voix Rémy avec Chatterbox multilingue).

Usage : python tools/voix-arabe.py <reference.wav> "<texte arabe>" ["<texte arabe>" ...]
Chaque phrase est rangée dans data/public/miftah-voix-ar/<clé>.wav, où la clé est le sha1 du texte
(16 premiers caractères) : Rehook la reprend toute seule à la place de la voix arabe d'Edge.
Demande le paquet chatterbox-tts (pip install chatterbox-tts). Sur processeur : environ 30 s par phrase.
"""
import hashlib, os, sys, unicodedata

def key(t: str) -> str:
    return hashlib.sha1(unicodedata.normalize("NFC", t).strip().encode()).hexdigest()[:16]

def main():
    ref, texts = sys.argv[1], sys.argv[2:]
    out_dir = os.path.join(os.path.dirname(__file__), "..", "data", "public", "miftah-voix-ar")
    os.makedirs(out_dir, exist_ok=True)
    todo = [t for t in texts if not os.path.exists(os.path.join(out_dir, key(t) + ".wav"))]
    if not todo:
        print("déjà prêt")
        return
    import torch, torchaudio
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    torch.set_num_threads(max(1, (os.cpu_count() or 2)))
    m = ChatterboxMultilingualTTS.from_pretrained(device="cuda" if torch.cuda.is_available() else "cpu")
    for t in todo:
        w = m.generate(t, language_id="ar", audio_prompt_path=ref, exaggeration=0.4, cfg_weight=0.5, temperature=0.7)
        f = os.path.join(out_dir, key(t) + ".wav")
        torchaudio.save(f, w, m.sr)
        print(key(t), t, flush=True)

if __name__ == "__main__":
    main()
