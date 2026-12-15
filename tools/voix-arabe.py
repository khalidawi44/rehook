"""Voix arabe au même timbre que la narration française (clone de la voix Rémy avec Chatterbox multilingue).

Usage : python tools/voix-arabe.py <reference.wav> "<texte arabe>" ["<texte arabe>" ...]
Chaque phrase est rangée dans data/public/miftah-voix-ar/<clé>.wav, où la clé est le sha1 du texte
(16 premiers caractères) : Rehook la reprend toute seule à la place de la voix arabe d'Edge.
Demande le paquet chatterbox-tts (pip install chatterbox-tts). Sur processeur : environ 30 s par phrase.
"""
import hashlib, os, sys, unicodedata

AR_DIAC = "".join(chr(c) for c in range(0x064B, 0x0653)) + "\u0670\u0640"

def norm(t: str) -> str:
    t = "".join(ch for ch in unicodedata.normalize("NFC", t) if ch not in AR_DIAC)
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ٱ", "ا"), ("ة", "ه"), ("ى", "ي"), ("ؤ", "و"), ("ئ", "ي"), ("ء", "")):
        t = t.replace(a, b)
    return " ".join(t.split())

def dist(a: str, b: str) -> int:
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (x != y))
    return d[-1]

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
    # Contrôle à l'écoute automatique : la phrase doit être dite telle quelle (ni mot répété, ni mot manquant).
    try:
        from faster_whisper import WhisperModel
        asr = WhisperModel("small", device="cpu", compute_type="int8")
    except Exception:
        asr = None
    for t in todo:
        best = None
        for attempt in range(6):
            torch.manual_seed(1000 + attempt)
            w = m.generate(t, language_id="ar", audio_prompt_path=ref, exaggeration=0.4, cfg_weight=0.5, temperature=0.55 if attempt else 0.5)
            if asr is None:
                best = (0, w, "")
                break
            a = torchaudio.functional.resample(w, m.sr, 16000)[0].numpy()
            heard = "".join(x.text for x in asr.transcribe(a, language="ar")[0])
            d = dist(norm(heard), norm(t))
            if best is None or d < best[0]:
                best = (d, w, heard)
            if d == 0:
                break
        f = os.path.join(out_dir, key(t) + ".wav")
        torchaudio.save(f, best[1], m.sr)
        print(key(t), t, "| entendu :", best[2].strip(), "| écart", best[0], flush=True)

if __name__ == "__main__":
    main()
