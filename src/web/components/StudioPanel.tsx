import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { inputCls } from "./Modal";
import { IS_STATIC } from "../staticApi";
import { SoundStudio } from "./SoundStudio";

// Studio du téléphone : sons et enregistrements d'écran gardés sur l'appareil (base locale du navigateur),
// nommés, illustrés par une image. Aucun serveur : ça marche aussi dans la version en ligne.

type Item = { channel?: string; id: string; kind: "son" | "ecran"; name: string; blob: Blob; mime: string; image: Blob | null; durationS: number; createdAt: number; draft?: boolean };

const DB = "rehook-studio";
const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("items", { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction("items", mode);
    const q = fn(t.objectStore("items"));
    t.oncomplete = () => resolve(q.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
};
const putItem = (i: Item) => tx("readwrite", (s) => s.put(i));
const delItem = (id: string) => tx("readwrite", (s) => s.delete(id));
const allItems = () => tx<Item[]>("readonly", (s) => s.getAll() as IDBRequest<Item[]>);

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const ext = (mime: string) => (mime.includes("wav") ? "wav" : mime.includes("webm") ? "webm" : mime.includes("mpeg") ? "mp3" : mime.includes("quicktime") ? "mov" : mime.startsWith("audio") ? "m4a" : "mp4");
const size = (b: Blob) => (b.size > 1e6 ? `${(b.size / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(b.size / 1e3))} ko`);

/** Une image tirée de la vidéo, pour l'illustrer. */
function videoThumb(blob: Blob): Promise<{ image: Blob | null; durationS: number }> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(blob);
    let done = false;
    const end = (image: Blob | null) => {
      if (done) return;
      done = true;
      const durationS = Number.isFinite(v.duration) ? v.duration : 0;
      URL.revokeObjectURL(url);
      resolve({ image, durationS });
    };
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      try {
        const c = document.createElement("canvas");
        const k = 360 / Math.max(v.videoWidth, v.videoHeight, 1);
        c.width = Math.round(v.videoWidth * k);
        c.height = Math.round(v.videoHeight * k);
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => end(b), "image/jpeg", 0.8);
      } catch {
        end(null);
      }
    };
    v.onerror = () => end(null);
    setTimeout(() => end(null), 8000);
    v.src = url;
    v.load();
  });
}

/** Le son d'une vidéo, en fichier WAV (mono, pour rester léger). */
async function extractAudio(blob: Blob): Promise<{ wav: Blob; durationS: number }> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const n = buf.length;
    const mono = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels;
    }
    const out = new DataView(new ArrayBuffer(44 + n * 2));
    const w = (o: number, s: string) => [...s].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
    w(0, "RIFF"); out.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, "data"); out.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, mono[i])) * 0x7fff, true);
    return { wav: new Blob([out], { type: "audio/wav" }), durationS: buf.duration };
  } finally {
    ctx.close().catch(() => {});
  }
}

export const StudioPanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [items, setItems] = useState<Item[]>([]);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  // Arrêt tout seul quand le son s'arrête (3 secondes par défaut), choix gardé.
  const [silenceS, setSilenceRaw] = useState<number>(() => {
    try {
      return Number(localStorage.getItem("rehook.studio.silence") ?? 3);
    } catch {
      return 3;
    }
  });
  const setSilence = (n: number) => {
    setSilenceRaw(n);
    try { localStorage.setItem("rehook.studio.silence", String(n)); } catch { /* stockage indisponible */ }
  };
  const recRef = useRef<MediaRecorder | null>(null);
  const urls = useRef(new Map<Blob, string>());
  const urlOf = (b: Blob) => {
    if (!urls.current.has(b)) urls.current.set(b, URL.createObjectURL(b));
    return urls.current.get(b)!;
  };

  // Chaque chaîne a ses sons et ses enregistrements. Ce qui date d'avant le cloisonnement va à la première chaîne.
  const chRef = useRef<{ active: string; first: string }>({ active: "", first: "" });
  const [chans, setChans] = useState<{ id: string; name: string }[]>([]);
  const load = useCallback(async () => {
    try {
      if (!chRef.current.active) {
        const c = await api.channels().catch(() => null);
        if (c) {
          chRef.current = { active: c.active, first: c.channels[0]?.id ?? c.active };
          setChans(c.channels.filter((x) => x.id !== c.active));
        }
      }
      for (const i of (await allItems()).filter((x) => !x.channel && chRef.current.first)) await putItem({ ...i, channel: chRef.current.first });
      const list = await allItems();
      // Un enregistrement coupé net (page fermée, batterie) : on le retrouve tel qu'il était.
      for (const i of list.filter((x) => x.draft)) await putItem({ ...i, draft: false, name: i.name + " (récupéré)" });
      setItems((await allItems()).filter((i) => !chRef.current.active || i.channel === chRef.current.active).sort((a, b) => b.createdAt - a.createdAt));
    } catch (e) {
      notify("Stockage local indisponible : " + (e as Error).message);
    }
  }, [notify]);
  useEffect(() => {
    load();
    navigator.storage?.persist?.().catch(() => {});
    const map = urls.current;
    return () => map.forEach((u) => URL.revokeObjectURL(u));
  }, [load]);
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      return notify("Micro refusé : autorise le micro pour ce site dans les réglages du navigateur.");
    }
    const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const id = newId();
    const label = name.trim() || `son-${stamp()}`;
    const createdAt = Math.floor(Date.now() / 1000);
    const chunks: Blob[] = [];
    const startedAt = Date.now();
    const type = mime || rec.mimeType || "audio/mp4";
    const save = (draft: boolean) =>
      putItem({ channel: chRef.current.active, id, kind: "son", name: label, blob: new Blob(chunks, { type }), mime: type, image: null, durationS: (Date.now() - startedAt) / 1000, createdAt, draft });
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      // Écrit au fur et à mesure : rien n'attend le bouton Stop.
      if (rec.state === "recording") save(true).catch(() => {});
    };
    // Écoute du niveau : dès qu'il y a eu du son puis plus rien pendant la durée choisie, on arrête.
    let watcher: ReturnType<typeof setInterval> | null = null;
    let actx: AudioContext | null = null;
    let autoStopped = false;
    if (silenceS > 0) {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        actx = new Ctx();
        actx.resume().catch(() => {});
        const an = actx.createAnalyser();
        an.fftSize = 2048;
        actx.createMediaStreamSource(stream).connect(an);
        const buf = new Float32Array(an.fftSize);
        let loudest = 0;
        let quietSince = 0;
        watcher = setInterval(() => {
          if (rec.state !== "recording") return;
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          const rms = Math.sqrt(sum / buf.length);
          loudest = Math.max(loudest, rms);
          // « Silence » : très en dessous de ce qu'on a entendu de plus fort (un micro n'est jamais à zéro).
          const quiet = loudest > 0.02 && rms < Math.max(0.008, loudest * 0.12);
          if (!quiet) quietSince = 0;
          else if (!quietSince) quietSince = Date.now();
          else if (Date.now() - quietSince >= silenceS * 1000) {
            autoStopped = true;
            rec.stop();
          }
        }, 200);
      } catch {
        watcher = null;
      }
    }
    rec.onstop = async () => {
      if (watcher) clearInterval(watcher);
      actx?.close().catch(() => {});
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      try {
        await save(false);
        notify(autoStopped ? `Le son s'est arrêté : « ${label} » enregistré sur l'appareil.` : `« ${label} » enregistré sur l'appareil.`);
        setName("");
      } catch (e) {
        notify("Sauvegarde impossible : " + (e as Error).message);
      }
      load();
    };
    recRef.current = rec;
    setElapsed(0);
    rec.start(3000);
    setRecording(true);
  };

  const importFiles = async (files: FileList | null, kind: "son" | "ecran") => {
    for (const f of Array.from(files ?? [])) {
      setBusy(`Import de ${f.name}`);
      try {
        const base = name.trim() || f.name.replace(/\.[^.]+$/, "") || `${kind}-${stamp()}`;
        const meta = kind === "ecran" ? await videoThumb(f) : { image: null, durationS: 0 };
        await putItem({ channel: chRef.current.active, id: newId(), kind, name: base, blob: f, mime: f.type || (kind === "ecran" ? "video/mp4" : "audio/mp4"), image: meta.image, durationS: meta.durationS, createdAt: Math.floor(Date.now() / 1000) });
        notify(`« ${base} » gardé sur l'appareil.`);
      } catch (e) {
        notify("Import impossible : " + (e as Error).message);
      }
    }
    setBusy("");
    setName("");
    load();
  };

  const toSound = async (i: Item) => {
    setBusy("Extraction du son");
    try {
      const { wav, durationS } = await extractAudio(i.blob);
      await putItem({ channel: chRef.current.active, id: newId(), kind: "son", name: `${i.name} (son)`, blob: wav, mime: "audio/wav", image: i.image, durationS, createdAt: Math.floor(Date.now() / 1000) });
      notify("Son extrait et gardé dans « Mes sons ».");
      load();
    } catch {
      notify("Extraction impossible : la vidéo n'a pas de son lisible, ou elle est trop longue pour la mémoire du téléphone.");
    }
    setBusy("");
  };
  const rename = async (i: Item) => {
    const n = prompt("Nom :", i.name);
    if (!n?.trim()) return;
    await putItem({ ...i, name: n.trim() });
    load();
  };
  const setImage = async (i: Item, f: File | undefined) => {
    if (!f) return;
    await putItem({ ...i, image: f });
    load();
  };
  const remove = async (i: Item) => {
    if (!confirm(`Supprimer « ${i.name} » de l'appareil ?`)) return;
    await delItem(i.id);
    load();
  };
  const share = async (i: Item) => {
    const file = new File([i.blob], `${i.name.replace(/[^\p{L}\p{N} ._-]/gu, "_")}.${ext(i.mime)}`, { type: i.mime });
    try {
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: i.name });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
    const a = document.createElement("a");
    a.href = urlOf(i.blob);
    a.download = file.name;
    a.click();
  };

  const btn = "rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800";
  const list = (kind: "son" | "ecran") => {
    const l = items.filter((i) => i.kind === kind);
    if (!l.length) return <p className="text-xs text-zinc-500">{kind === "son" ? "Aucun son pour l'instant." : "Aucun enregistrement d'écran pour l'instant."}</p>;
    return (
      <ul className="space-y-3">
        {l.map((i) => (
          <li key={i.id} className="rounded-xl border border-zinc-800 p-2">
            <div className="flex gap-3">
              <label className="relative grid h-20 w-20 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-lg bg-zinc-800 text-2xl" title="Changer l'image">
                {i.image ? <img src={urlOf(i.image)} alt="" className="h-full w-full object-cover" /> : kind === "son" ? "🎵" : "🎥"}
                <span className="absolute bottom-0 inset-x-0 bg-black/60 text-center text-[10px] text-zinc-200">image</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => setImage(i, e.target.files?.[0])} />
              </label>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{i.name}</div>
                <div className="text-xs text-zinc-500">{i.durationS ? fmt(i.durationS) + " · " : ""}{size(i.blob)} · {new Date(i.createdAt * 1000).toLocaleDateString("fr-FR")}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <button onClick={() => share(i)} className={btn + " border-green-700 text-green-300"}>⬇️ Enregistrer dans le téléphone</button>
                  <button onClick={() => rename(i)} className={btn}>Renommer</button>
                  {kind === "ecran" ? <button onClick={() => toSound(i)} disabled={!!busy} className={btn}>🎵 Extraire le son</button> : null}
                  {chans.length ? (
                    <select value="" onChange={async (e) => { if (!e.target.value) return; await putItem({ ...i, channel: e.target.value }); notify("Déplacé dans l'autre chaîne."); load(); }} className="rounded-lg border border-zinc-700 bg-zinc-900 px-1 py-1 text-xs text-zinc-300">
                      <option value="">↪ Chaîne…</option>
                      {chans.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  ) : null}
                  <button onClick={() => remove(i)} className={btn + " border-red-900 text-red-300"}>Supprimer</button>
                </div>
              </div>
            </div>
            {kind === "son" ? <audio src={urlOf(i.blob)} controls preload="none" className="mt-2 w-full" /> : <video src={urlOf(i.blob)} controls playsInline preload="none" poster={i.image ? urlOf(i.image) : undefined} className="mt-2 max-h-72 w-full rounded-lg bg-black" />}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {!IS_STATIC && typeof navigator.mediaDevices?.getDisplayMedia === "function" ? <SoundStudio notify={notify} /> : null}
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du prochain enregistrement (facultatif)" className={inputCls} />
      {busy ? <div className="rounded-lg bg-zinc-800 p-2 text-sm text-zinc-200">{busy}…</div> : null}

      <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
        <h2 className="font-semibold">🎥 Enregistrement d'écran, avec le son du téléphone</h2>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-zinc-300">
          <li>Ouvre le Centre de contrôle de l'iPhone (glisse depuis le coin en haut à droite) et appuie sur le rond « Enregistrement de l'écran ». Le son joué par le téléphone est pris avec.</li>
          <li>Fais ce que tu veux filmer ou écouter, puis appuie sur la barre rouge en haut pour arrêter. La vidéo arrive dans Photos.</li>
          <li>Reviens ici et appuie sur le bouton ci-dessous pour la ranger dans Rehook.</li>
        </ol>
        <label className="block cursor-pointer rounded-xl bg-green-500 px-4 py-3 text-center font-semibold text-black">
          ＋ Ranger un enregistrement d'écran
          <input type="file" accept="video/*" multiple className="hidden" onChange={(e) => { importFiles(e.target.files, "ecran"); e.target.value = ""; }} />
        </label>
        <p className="text-[11px] text-zinc-500">Une page web n'a pas le droit de filmer l'écran d'un téléphone ni de capter son son interne : c'est le téléphone qui enregistre, Rehook range, nomme, illustre et extrait le son.</p>
        {list("ecran")}
      </section>

      <section className="space-y-3 rounded-xl border border-zinc-800 p-3">
        <h2 className="font-semibold">🎙️ Sons</h2>
        <div className="flex flex-wrap items-center gap-2">
          {recording ? (
            <button onClick={() => recRef.current?.stop()} className="rounded-xl bg-red-500 px-4 py-3 font-semibold text-white">■ Stop ({fmt(elapsed)})</button>
          ) : (
            <button onClick={start} className="rounded-xl bg-green-500 px-4 py-3 font-semibold text-black">● Enregistrer au micro</button>
          )}
          <label className="cursor-pointer rounded-xl border border-zinc-700 px-4 py-3 text-sm">
            ＋ Ranger un son
            <input type="file" accept="audio/*" multiple className="hidden" onChange={(e) => { importFiles(e.target.files, "son"); e.target.value = ""; }} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          Arrêt tout seul après
          <select value={silenceS} onChange={(e) => setSilence(Number(e.target.value))} disabled={recording} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm">
            <option value={0}>jamais</option>
            <option value={3}>3 secondes</option>
            <option value={5}>5 secondes</option>
            <option value={10}>10 secondes</option>
          </select>
          sans son
        </label>
        <p className="text-[11px] text-zinc-500">Le micro prend la voix et ce qu'on entend autour, et seulement tant que Rehook reste à l'écran : sur un téléphone, il s'arrête dès qu'on passe dans une autre appli. Pour le son d'une autre appli, fais un enregistrement d'écran du téléphone puis « Extraire le son ».</p>
        {list("son")}
      </section>

      <p className="text-[11px] text-zinc-500">Tout est gardé dans ce téléphone, dans la mémoire de Rehook. Pour une copie qui ne dépend pas de Rehook, appuie sur « Enregistrer dans le téléphone » (Fichiers ou Photos).</p>
    </div>
  );
};
