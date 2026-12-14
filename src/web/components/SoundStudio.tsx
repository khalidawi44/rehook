import React, { useCallback, useEffect, useRef, useState } from "react";
import { MoveTo } from "./MoveTo";
import { api, type MusicTrack } from "../api";
import { inputCls } from "./Modal";

// Son « studio » sur ordinateur : le son d'un onglet ou du PC est capté directement (pas de micro, donc aucun
// bruit de fond), sans compression, et écrit sur le disque pendant l'enregistrement. Une petite fenêtre
// toujours au-dessus garde le bouton Stop visible quand on change d'onglet.

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.l = []; this.r = []; this.n = 0; }
  process(inputs) {
    const i = inputs[0];
    if (i && i[0]) {
      this.l.push(i[0].slice()); this.r.push((i[1] || i[0]).slice()); this.n += i[0].length;
      if (this.n >= 24000) { this.port.postMessage({ l: this.l, r: this.r }); this.l = []; this.r = []; this.n = 0; }
    }
    return true;
  }
}
registerProcessor("rehook-tap", Tap);`;

type PipWindow = Window & { document: Document };
const pipApi = () => (window as unknown as { documentPictureInPicture?: { requestWindow: (o: { width: number; height: number }) => Promise<PipWindow> } }).documentPictureInPicture;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export const SoundStudio: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [name, setName] = useState("");
  const [silenceS, setSilenceS] = useState(() => Number(localStorage.getItem("rehook.sound.silence") ?? 3));
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [floating, setFloating] = useState(false);
  const stopRef = useRef<(why?: string) => void>(() => {});
  const pipRef = useRef<PipWindow | null>(null);
  const stateRef = useRef({ elapsed: 0, level: 0 });

  const load = useCallback(() => api.music().then(setTracks).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  /** Petite fenêtre toujours visible, avec le chrono et le bouton Stop. */
  const openFloat = async () => {
    const dp = pipApi();
    if (!dp) return notify("Fenêtre flottante indisponible dans ce navigateur (il faut Chrome ou Edge récent).");
    try {
      const w = await dp.requestWindow({ width: 300, height: 130 });
      pipRef.current = w;
      setFloating(true);
      const d = w.document;
      d.body.style.cssText = "margin:0;background:#0b0b10;color:#fff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;height:100vh";
      const t = d.createElement("div");
      t.style.cssText = "font-size:20px;font-weight:700";
      const bar = d.createElement("div");
      bar.style.cssText = "width:80%;height:6px;background:#27272a;border-radius:3px;overflow:hidden";
      const fill = d.createElement("div");
      fill.style.cssText = "height:100%;width:0;background:#22c55e";
      bar.appendChild(fill);
      const b = d.createElement("button");
      b.textContent = "■ Stop et sauvegarder";
      b.style.cssText = "background:#ef4444;color:#fff;border:0;border-radius:10px;padding:8px 14px;font-size:15px;font-weight:700;cursor:pointer";
      b.onclick = () => stopRef.current();
      d.body.append(t, bar, b);
      const tick = setInterval(() => {
        t.textContent = `● ${fmt(stateRef.current.elapsed)}`;
        fill.style.width = `${Math.min(100, stateRef.current.level * 140)}%`;
      }, 250);
      w.addEventListener("pagehide", () => { clearInterval(tick); pipRef.current = null; setFloating(false); });
    } catch {
      notify("Clique sur « Garder le Stop toujours visible » pour ouvrir la petite fenêtre.");
    }
  };

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        // Écran entier proposé d'abord : avec « l'audio du système », tout ce que joue le PC est pris, quel que soit l'onglet.
        video: { displaySurface: "monitor" },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 },
        systemAudio: "include",
        selfBrowserSurface: "exclude",
        monitorTypeSurfaces: "include",
      } as DisplayMediaStreamOptions);
    } catch {
      return;
    }
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach((t) => t.stop());
      return notify("Aucun son partagé : choisis « Écran entier » et coche « Partager aussi l'audio du système » en bas de la fenêtre de Chrome.");
    }
    const ctx = new AudioContext({ sampleRate: 48000 });
    let id = "";
    try {
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })));
      id = (await api.soundBegin(name, ctx.sampleRate, 2)).id;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
      return notify("Enregistrement impossible : " + (e as Error).message);
    }
    const tap = new AudioWorkletNode(ctx, "rehook-tap", { channelCount: 2, channelCountMode: "explicit" });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(tap);
    tap.connect(mute).connect(ctx.destination);

    let queue: Promise<void> = Promise.resolve();
    let failed = false;
    let frames = 0;
    let heard = false;
    let quietFrames = 0;
    let done = false;
    const send = (buf: ArrayBuffer) => {
      queue = queue.then(async () => {
        for (let essai = 0; !failed; essai++) {
          try {
            return await api.soundChunk(id, buf);
          } catch {
            if (essai >= 4) failed = true;
            else await new Promise((r) => setTimeout(r, 1000 * (essai + 1)));
          }
        }
      });
    };
    tap.port.onmessage = (e: MessageEvent<{ l: Float32Array[]; r: Float32Array[] }>) => {
      if (done) return;
      const n = e.data.l.reduce((a, b) => a + b.length, 0);
      const out = new Int16Array(n * 2);
      let k = 0;
      let peak = 0;
      for (let b = 0; b < e.data.l.length; b++) {
        const L = e.data.l[b];
        const R = e.data.r[b];
        for (let i = 0; i < L.length; i++) {
          const l = Math.max(-1, Math.min(1, L[i]));
          const r = Math.max(-1, Math.min(1, R[i]));
          peak = Math.max(peak, Math.abs(l), Math.abs(r));
          out[k++] = l * 0x7fff;
          out[k++] = r * 0x7fff;
        }
      }
      send(out.buffer);
      frames += n;
      stateRef.current = { elapsed: frames / ctx.sampleRate, level: peak };
      setElapsed(stateRef.current.elapsed);
      setLevel(peak);
      // Fin du son : après un vrai silence de la durée choisie, on s'arrête tout seul.
      if (peak > 0.002) { heard = true; quietFrames = 0; }
      else if (heard) {
        quietFrames += n;
        if (silenceS > 0 && quietFrames / ctx.sampleRate >= silenceS) stop(`Le son s'est arrêté : enregistrement sauvegardé.`);
      }
    };
    const stop = (why?: string) => {
      if (done) return;
      done = true;
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
      pipRef.current?.close();
      setRecording(false);
      queue
        .then(() => api.soundFinish(id, name))
        .then((r) => {
          notify(why ?? `« ${r.name} » sauvegardé (${fmt(r.durationS)}, WAV).`);
          setName("");
          load();
        })
        .catch(() => notify("Rehook n'a pas répondu à la fin : le son reçu jusque-là sera rangé au prochain démarrage."));
    };
    stopRef.current = stop;
    // « Arrêter le partage » dans la barre de Chrome : on sauvegarde aussi.
    stream.getAudioTracks()[0].addEventListener("ended", () => stop());
    setElapsed(0);
    setRecording(true);
    openFloat();
  };

  const setCover = async (t: MusicTrack, f: File | undefined) => {
    if (!f) return;
    await api.soundCover(t.file, f).catch((e: Error) => notify(e.message));
    load();
  };
  const remove = async (t: MusicTrack) => {
    if (!confirm(`Supprimer « ${t.name} » ?`)) return;
    await api.deleteMusic(t.file).catch(() => {});
    load();
  };

  return (
    <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
      <h2 className="font-semibold">🎚️ Son studio : le son d'un onglet ou du PC, sans micro</h2>
      <p className="text-xs text-zinc-400">Le son est pris à la source, donc sans bruit de fond, et gardé sans compression (WAV 48 kHz stéréo). Lance l'enregistrement, choisis « Écran entier » et coche « Partager aussi l'audio du système » : tout ce que joue le PC est enregistré, quel que soit l'onglet où tu vas ensuite. (Si tu choisis un onglet précis, seul le son de cet onglet-là est pris.)</p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du son" disabled={recording} className={inputCls + " max-w-xs"} />
        <label className="flex items-center gap-1 text-xs text-zinc-300">
          Arrêt après
          <select value={silenceS} onChange={(e) => { setSilenceS(Number(e.target.value)); localStorage.setItem("rehook.sound.silence", e.target.value); }} disabled={recording} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5">
            <option value={0}>jamais</option>
            <option value={3}>3 s</option>
            <option value={5}>5 s</option>
            <option value={10}>10 s</option>
          </select>
          de silence
        </label>
      </div>
      {recording ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => stopRef.current()} className="rounded-xl bg-red-500 px-4 py-3 font-semibold text-white">■ Stop et sauvegarder ({fmt(elapsed)})</button>
            {!floating ? <button onClick={openFloat} className="rounded-xl border border-zinc-700 px-4 py-3 text-sm hover:bg-zinc-800">📌 Garder le Stop toujours visible</button> : <span className="text-xs text-green-300">Petite fenêtre ouverte : elle reste au-dessus de tout.</span>}
          </div>
          <div className="h-2 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-green-500" style={{ width: `${Math.min(100, level * 140)}%` }} /></div>
          <p className="text-xs text-zinc-500">Déjà écrit sur le disque au fur et à mesure. {level < 0.002 ? "Aucun son reçu pour l'instant." : ""}</p>
        </div>
      ) : (
        <button onClick={start} className="rounded-xl bg-green-500 px-4 py-3 font-semibold text-black">● Enregistrer le son d'un onglet ou du PC</button>
      )}
      <ul className="space-y-2">
        {tracks.map((t) => (
          <li key={t.file} className="flex items-center gap-3 rounded-xl border border-zinc-800 p-2">
            <label className="relative grid h-14 w-14 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-lg bg-zinc-800 text-xl" title="Choisir une image">
              {t.cover ? <img src={`${t.cover}?v=${t.durationS}`} alt="" className="h-full w-full object-cover" /> : "🎵"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => setCover(t, e.target.files?.[0])} />
            </label>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{t.name}</div>
              <audio src={t.url} controls preload="none" className="mt-1 h-8 w-full" />
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              <a href={t.url} download={t.file} className="rounded-lg border border-green-700 px-2 py-1 text-center text-xs text-green-300 hover:bg-green-950">⬇️ Fichier</a>
              <MoveTo kind="music" id={t.file} onMoved={load} notify={notify} />
              <button onClick={() => remove(t)} className="rounded-lg border border-red-900 px-2 py-1 text-xs text-red-300 hover:bg-red-950">Supprimer</button>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-zinc-500">Chaque chaîne a ses sons : ceux-ci sont ceux de la chaîne active, et apparaissent dans « Musiques » du Montage. À n'utiliser que pour des sons que tu as le droit d'enregistrer.</p>
    </section>
  );
};
