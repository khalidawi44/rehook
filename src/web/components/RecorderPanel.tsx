import React, { useCallback, useEffect, useRef, useState } from "react";
import { MoveTo } from "./MoveTo";
import { api, fmtDuration, timeAgo, type Capture } from "../api";
import { Field, inputCls } from "./Modal";
import { sendToMontage } from "../montageQueue";

type Rect = { x: number; y: number; w: number; h: number };
type Aspect = "9:16" | "1:1" | "16:9" | "free";

const PRESETS: { label: string; w: number; h: number; aspect: Aspect }[] = [
  { label: "TikTok / Reels 1080x1920", w: 1080, h: 1920, aspect: "9:16" },
  { label: "Carré 1080x1080", w: 1080, h: 1080, aspect: "1:1" },
  { label: "YouTube 1920x1080", w: 1920, h: 1080, aspect: "16:9" },
  { label: "HD vertical 720x1280", w: 720, h: 1280, aspect: "9:16" },
];

const ratioOf = (a: Aspect) => (a === "9:16" ? 9 / 16 : a === "1:1" ? 1 : a === "16:9" ? 16 / 9 : null);

// Reconnaissance vocale du navigateur (Chrome, Edge) : types minimaux.
type SpeechRecEvent = { resultIndex: number; results: { length: number; [i: number]: { [j: number]: { transcript: string } } } };
type SpeechRec = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: SpeechRecEvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start: () => void; abort: () => void };
type SpeechRecCtor = new () => SpeechRec;
const normalize = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

export const RecorderPanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const outRef = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [src, setSrc] = useState({ w: 0, h: 0 });
  const [sel, setSel] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const selRef = useRef(sel);
  selRef.current = sel;
  const [aspect, setAspect] = useState<Aspect>("9:16");
  const [out, setOut] = useState({ w: 1080, h: 1920 });
  const [mic, setMic] = useState(false);
  // Arrêt sans cliquer : mot dit à voix haute, silence prolongé (fin d'une musique), durée fixée. Choix gardés d'une fois sur l'autre.
  const [auto, setAutoRaw] = useState<{ word: string; silenceS: number; maxMin: number }>(() => {
    try {
      return { word: "", silenceS: 0, maxMin: 0, ...JSON.parse(localStorage.getItem("rehook.recorder.auto") ?? "{}") };
    } catch {
      return { word: "", silenceS: 0, maxMin: 0 };
    }
  });
  const setAuto = (a: typeof auto) => {
    setAutoRaw(a);
    try { localStorage.setItem("rehook.recorder.auto", JSON.stringify(a)); } catch { /* stockage indisponible */ }
  };
  const [autoNote, setAutoNote] = useState("");
  const [fps, setFps] = useState(30);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ phase: "envoi" | "conversion"; p: number } | null>(null);
  const [name, setName] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const rafRef = useRef<number>(0);
  const dragRef = useRef<{ mode: "move" | "resize" | "new"; start: { x: number; y: number }; orig: Rect } | null>(null);

  const loadCaptures = useCallback(() => api.captures().then(setCaptures).catch(() => {}), []);
  useEffect(() => {
    loadCaptures();
  }, [loadCaptures]);
  // Tant qu'un MP4 se prépare, la liste se rafraîchit toute seule.
  useEffect(() => {
    if (!captures.some((c) => c.state === "converting")) return;
    const t = setInterval(loadCaptures, 2000);
    return () => clearInterval(t);
  }, [captures, loadCaptures]);

  const stopStream = useCallback(() => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    setSrc({ w: 0, h: 0 });
  }, [stream]);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  const fitSelection = useCallback(
    (w: number, h: number, a: Aspect): Rect => {
      const r = ratioOf(a);
      if (!r) return { x: 0, y: 0, w, h };
      let sw = w;
      let sh = sw / r;
      if (sh > h) {
        sh = h;
        sw = sh * r;
      }
      return { x: Math.round((w - sw) / 2), y: Math.round((h - sh) / 2), w: Math.round(sw), h: Math.round(sh) };
    },
    [],
  );

  const pickScreen = async () => {
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: true });
      setStream(s);
      s.getVideoTracks()[0].addEventListener("ended", () => {
        setStream(null);
        setSrc({ w: 0, h: 0 });
      });
      const v = videoRef.current!;
      v.srcObject = s;
      await v.play();
      const w = v.videoWidth;
      const h = v.videoHeight;
      setSrc({ w, h });
      setSel(fitSelection(w, h, aspect));
    } catch (e) {
      notify("Capture refusée : " + (e as Error).message);
    }
  };

  // Aperçu : image + zone sélectionnée.
  useEffect(() => {
    if (!stream || !src.w) return;
    const canvas = previewRef.current!;
    const video = videoRef.current!;
    let alive = true;
    const draw = () => {
      if (!alive) return;
      const maxW = canvas.parentElement?.clientWidth ?? 640;
      const scale = Math.min(maxW / src.w, Math.max(320, window.innerHeight * 0.62) / src.h);
      canvas.width = Math.round(src.w * scale);
      canvas.height = Math.round(src.h * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const s = selRef.current;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(video, s.x, s.y, s.w, s.h, s.x * scale, s.y * scale, s.w * scale, s.h * scale);
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 2;
      ctx.strokeRect(s.x * scale, s.y * scale, s.w * scale, s.h * scale);
      ctx.fillStyle = "#22c55e";
      ctx.fillRect((s.x + s.w) * scale - 7, (s.y + s.h) * scale - 7, 14, 14);
      rafRef.current = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      alive = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [stream, src]);

  const toSource = (e: React.MouseEvent) => {
    const canvas = previewRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / src.w;
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  };

  const onDown = (e: React.MouseEvent) => {
    if (!src.w) return;
    const p = toSource(e);
    const s = selRef.current;
    const nearHandle = Math.abs(p.x - (s.x + s.w)) < 24 / (previewRef.current!.width / src.w) && Math.abs(p.y - (s.y + s.h)) < 24 / (previewRef.current!.width / src.w);
    const inside = p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h;
    dragRef.current = { mode: nearHandle ? "resize" : inside ? "move" : "new", start: p, orig: nearHandle || inside ? s : { x: p.x, y: p.y, w: 0, h: 0 } };
  };

  const clamp = (r: Rect): Rect => {
    const w = Math.max(16, Math.min(r.w, src.w));
    const h = Math.max(16, Math.min(r.h, src.h));
    return { x: Math.round(Math.min(Math.max(0, r.x), src.w - w)), y: Math.round(Math.min(Math.max(0, r.y), src.h - h)), w: Math.round(w), h: Math.round(h) };
  };

  const onMove = (e: React.MouseEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const p = toSource(e);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    const r = ratioOf(aspect);
    if (d.mode === "move") {
      setSel(clamp({ ...d.orig, x: d.orig.x + dx, y: d.orig.y + dy }));
    } else {
      let w = d.mode === "resize" ? d.orig.w + dx : Math.abs(dx);
      let h = d.mode === "resize" ? d.orig.h + dy : Math.abs(dy);
      if (r) h = w / r;
      const x = d.mode === "resize" ? d.orig.x : Math.min(d.start.x, p.x);
      const y = d.mode === "resize" ? d.orig.y : r ? d.start.y : Math.min(d.start.y, p.y);
      setSel(clamp({ x, y, w, h }));
    }
  };
  const onUp = () => (dragRef.current = null);

  const applyAspect = (a: Aspect) => {
    setAspect(a);
    if (src.w) setSel(fitSelection(src.w, src.h, a));
  };

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setOut({ w: p.w, h: p.h });
    applyAspect(p.aspect);
  };

  const start = async () => {
    if (!stream || !src.w) return;
    const outCanvas = outRef.current!;
    outCanvas.width = out.w - (out.w % 2);
    outCanvas.height = out.h - (out.h % 2);
    const ctx = outCanvas.getContext("2d")!;
    const video = videoRef.current!;
    let alive = true;
    const paint = () => {
      const s = selRef.current;
      ctx.drawImage(video, s.x, s.y, s.w, s.h, 0, 0, outCanvas.width, outCanvas.height);
    };
    // Le rythme des images vient d'un fil à part : quand on travaille dans une autre fenêtre ou un autre onglet,
    // Chrome ralentit les minuteries de la page à une par seconde, et la vidéo saccadait.
    let watch: () => void = () => {};
    let ticker: Worker | null = null;
    try {
      const code = `let t=null;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}`;
      ticker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
      ticker.onmessage = () => { if (alive) { paint(); watch(); } };
      ticker.postMessage(1000 / fps);
    } catch {
      ticker = null;
    }
    if (!ticker) {
      const draw = () => {
        if (!alive) return;
        paint();
        watch();
        setTimeout(draw, 1000 / fps);
      };
      draw();
    }
    paint();
    const outStream = outCanvas.captureStream(fps);
    // Audio : son du système (si l'écran partagé le fournit) + micro, mixés.
    const audioTracks: MediaStreamTrack[] = [];
    const audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    let hasAudio = false;
    if (stream.getAudioTracks().length) {
      const srcNode = audioCtx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      srcNode.connect(dest);
      srcNode.connect(analyser);
      hasAudio = true;
    }
    if (mic) {
      try {
        const m = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioTracks.push(...m.getAudioTracks());
        const micNode = audioCtx.createMediaStreamSource(m);
        micNode.connect(dest);
        micNode.connect(analyser);
        hasAudio = true;
      } catch {
        notify("Micro indisponible");
      }
    }
    if (hasAudio) dest.stream.getAudioTracks().forEach((t) => outStream.addTrack(t));
    // H.264 d'abord : le MP4 se fait alors par simple recopie, en quelques secondes.
    const mime = ["video/webm;codecs=h264,opus", "video/webm;codecs=avc1,opus", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const rec = new MediaRecorder(outStream, { mimeType: mime || undefined, videoBitsPerSecond: 10_000_000 });
    const chunks: Blob[] = [];
    // Chaque morceau part tout de suite sur le disque de Rehook : l'enregistrement existe avant même d'appuyer sur Stop.
    let liveId = "";
    let liveOk = true;
    try {
      liveId = (await api.liveCaptureBegin(name)).id;
    } catch {
      liveOk = false;
    }
    let queue: Promise<void> = Promise.resolve();
    const startedAt = Date.now();
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      if (!liveOk) return;
      const part = e.data;
      queue = queue.then(async () => {
        if (!liveOk) return;
        for (let essai = 0; ; essai++) {
          try {
            return await api.liveCaptureChunk(liveId, part);
          } catch {
            if (essai >= 4) {
              liveOk = false;
              return;
            }
            await new Promise((r) => setTimeout(r, 1000 * (essai + 1)));
          }
        }
      });
    };
    rec.onstop = () => {
      alive = false;
      ticker?.terminate();
      audioTracks.forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
      const b = new Blob(chunks, { type: mime || "video/webm" });
      setRecording(false);
      const keepInPage = () => {
        setBlob(b);
        setBlobUrl(URL.createObjectURL(b));
      };
      queue
        .then(async () => {
          if (!liveOk) throw new Error("envoi interrompu");
          await api.liveCaptureFinish(liveId, Math.round((Date.now() - startedAt) / 1000), name);
          notify("Enregistrement sauvegardé. Le MP4 se prépare tout seul.");
          setName("");
          loadCaptures();
        })
        .catch(() => {
          // Rehook ne répond pas : la vidéo reste dans la page, à garder à la main.
          keepInPage();
          notify("Rehook n'a pas reçu tout l'enregistrement : il est gardé dans la page, appuie sur « Garder dans Rehook ».");
        });
    };
    recorderRef.current = rec;
    setBlob(null);
    setBlobUrl(null);
    setElapsed(0);
    rec.start(2000);

    // ---- Arrêt sans cliquer ----
    const cfg = auto;
    const t0 = Date.now();
    const level = new Uint8Array(analyser.fftSize);
    let heardSound = false;
    let quietSince = 0;
    let checks = 0;
    const stopBecause = (why: string) => {
      if (rec.state !== "recording") return;
      setAutoNote(why);
      notify(why);
      rec.stop();
    };
    watch = () => {
      // Appelé à chaque image par le fil à part : on vérifie une fois par seconde environ, même onglet en arrière-plan.
      if (++checks % Math.max(1, Math.round(fps)) !== 0 || rec.state !== "recording") return;
      if (cfg.maxMin > 0 && Date.now() - t0 >= cfg.maxMin * 60_000) return stopBecause(`Arrêt automatique : ${cfg.maxMin} min atteintes.`);
      if (cfg.silenceS > 0 && hasAudio) {
        analyser.getByteTimeDomainData(level);
        let peak = 0;
        for (const v of level) peak = Math.max(peak, Math.abs(v - 128));
        if (peak > 3) {
          heardSound = true;
          quietSince = 0;
        } else if (heardSound) {
          if (!quietSince) quietSince = Date.now();
          else if (Date.now() - quietSince >= cfg.silenceS * 1000) stopBecause(`Arrêt automatique : ${cfg.silenceS} s de silence.`);
        }
      }
    };
    const word = normalize(cfg.word);
    const SR = (window as unknown as { SpeechRecognition?: SpeechRecCtor; webkitSpeechRecognition?: SpeechRecCtor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: SpeechRecCtor }).webkitSpeechRecognition;
    if (word && SR) {
      const listen = () => {
        if (rec.state !== "recording") return;
        const sr = new SR();
        sr.lang = "fr-FR";
        sr.continuous = true;
        sr.interimResults = true;
        sr.onresult = (e) => {
          let heard = "";
          for (let i = e.resultIndex; i < e.results.length; i++) heard += " " + e.results[i][0].transcript;
          if (normalize(heard).includes(word)) {
            try { sr.abort(); } catch { /* déjà arrêté */ }
            stopBecause(`Arrêt à la voix : « ${cfg.word.trim()} » entendu.`);
          }
        };
        sr.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") notify("Mot magique : micro refusé, l'écoute de la voix est coupée."); };
        // Chrome coupe l'écoute de lui-même au bout d'un moment : on la relance tant que ça enregistre.
        sr.onend = () => setTimeout(listen, 300);
        try { sr.start(); } catch { /* écoute déjà en cours */ }
      };
      listen();
    } else if (word) {
      notify("Mot magique indisponible dans ce navigateur (il faut Chrome ou Edge).");
    }
    setAutoNote("");
    setRecording(true);
  };

  useEffect(() => {
    // Signalé à la page : pas de rechargement automatique pendant une capture.
    (window as unknown as { rehookRecording?: boolean }).rehookRecording = recording;
    if (!recording) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const stop = () => recorderRef.current?.stop();

  const save = async () => {
    if (!blob) return;
    setSaving(true);
    setSaveProgress({ phase: "envoi", p: 0 });
    try {
      const label = name || `capture-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
      const { jobId } = await api.uploadCaptureAsync(blob, label, elapsed, (p) => setSaveProgress({ phase: "envoi", p }));
      setSaveProgress({ phase: "conversion", p: 0 });
      let job = await api.captureJob(jobId);
      while (job.status === "running") {
        await new Promise((r) => setTimeout(r, 700));
        job = await api.captureJob(jobId);
        setSaveProgress({ phase: "conversion", p: job.progress });
      }
      if (job.status === "error" || !job.capture) throw new Error(job.error ?? "Conversion échouée");
      notify(`Enregistrement converti en MP4 (${fmtDuration(job.capture.durationS)})`);
      setBlob(null);
      setBlobUrl(null);
      setName("");
      loadCaptures();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSaving(false);
      setSaveProgress(null);
    }
  };

  const remove = async (c: Capture) => {
    if (!confirm(`Supprimer « ${c.name} » ?`)) return;
    await api.deleteCapture(c.id);
    loadCaptures();
  };

  const supported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

  return (
    <div className="my-4 grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        {!supported ? (
          <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200">
            La capture d'écran du navigateur n'existe pas sur téléphone (ni sur Firefox). Sur iPhone et Android, utilise l'enregistreur d'écran du système, puis importe la vidéo dans l'onglet Montage (« Importer une vidéo »). Sur PC : Chrome ou Edge.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {!stream ? (
            <button onClick={pickScreen} disabled={!supported} className="rounded-lg bg-green-500 px-4 py-2 font-semibold text-black hover:bg-green-400 disabled:opacity-50">
              🖥 Choisir l'écran, la fenêtre ou l'onglet
            </button>
          ) : (
            <>
              {!recording ? (
                <button onClick={start} className="rounded-lg bg-red-500 px-4 py-2 font-semibold text-white hover:bg-red-400">
                  ● Enregistrer
                </button>
              ) : (
                <button onClick={stop} className="rounded-lg bg-zinc-100 px-4 py-2 font-semibold text-black hover:bg-white">
                  ■ Arrêter ({fmtDuration(elapsed)})
                </button>
              )}
              <button onClick={stopStream} disabled={recording} className="rounded-lg border border-zinc-700 px-3 py-2 hover:bg-zinc-800 disabled:opacity-50">
                Changer de source
              </button>
              <span className="text-xs text-zinc-500">
                Source {src.w}x{src.h} · zone {sel.w}x{sel.h} · sortie {out.w}x{out.h}
              </span>
            </>
          )}
        </div>
        <div className="rounded-xl border border-zinc-800 bg-black p-2">
          <video ref={videoRef} muted playsInline className="hidden" />
          <canvas ref={outRef} className="hidden" />
          {stream ? (
            <canvas ref={previewRef} onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp} className="mx-auto block cursor-move rounded" />
          ) : (
            <div className="grid h-72 place-items-center text-center text-sm text-zinc-500">
              Choisis une source. Tu pourras ensuite déplacer la zone verte, la redimensionner par son coin, ou tracer une nouvelle zone.
            </div>
          )}
        </div>
        {blobUrl ? (
          <div className="rounded-xl border border-zinc-800 p-3">
            <div className="mb-2 text-sm font-medium">Enregistrement terminé ({fmtDuration(elapsed)})</div>
            <video src={blobUrl} controls className="max-h-[50vh] rounded-lg bg-black" />
            {saveProgress ? (
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-xs text-zinc-400">
                  <span>{saveProgress.phase === "envoi" ? "1/2 Envoi au serveur" : "2/2 Conversion MP4"}</span>
                  <span>{Math.round(saveProgress.p * 100)} %</span>
                </div>
                <div className="h-2 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-green-500 transition-all" style={{ width: `${saveProgress.p * 100}%` }} /></div>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom de l'enregistrement" className={inputCls + " max-w-xs"} />
              <button onClick={save} disabled={saving} className="rounded-lg bg-green-500 px-4 py-2 text-sm font-semibold text-black hover:bg-green-400 disabled:opacity-50">
                {saving ? (saveProgress?.phase === "envoi" ? "Envoi…" : "Conversion…") : "Garder dans Rehook (MP4)"}
              </button>
              <a href={blobUrl} download={`${name || "capture"}.webm`} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800">
                Télécharger le WebM
              </a>
            </div>
          </div>
        ) : null}
      </div>
      <div className="space-y-4">
        <div className="rounded-xl border border-zinc-800 p-3">
          <div className="mb-2 text-sm font-medium">Taille de sortie</div>
          <div className="flex flex-wrap gap-1">
            {PRESETS.map((p) => (
              <button key={p.label} onClick={() => applyPreset(p)} className={`rounded-lg border px-2 py-1 text-xs ${out.w === p.w && out.h === p.h ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="Largeur">
              <input type="number" min={16} value={out.w} onChange={(e) => setOut({ ...out, w: Number(e.target.value) })} className={inputCls} />
            </Field>
            <Field label="Hauteur">
              <input type="number" min={16} value={out.h} onChange={(e) => setOut({ ...out, h: Number(e.target.value) })} className={inputCls} />
            </Field>
          </div>
          <Field label="Forme de la zone de capture">
            <select value={aspect} onChange={(e) => applyAspect(e.target.value as Aspect)} className={inputCls}>
              <option value="9:16">Verticale 9:16</option>
              <option value="1:1">Carrée</option>
              <option value="16:9">Horizontale 16:9</option>
              <option value="free">Libre</option>
            </select>
          </Field>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="Images par seconde">
              <select value={fps} onChange={(e) => setFps(Number(e.target.value))} className={inputCls}>
                <option value={24}>24</option>
                <option value={30}>30</option>
                <option value={60}>60</option>
              </select>
            </Field>
            <label className="mt-6 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} className="accent-green-500" /> Micro
            </label>
          </div>
          <div className="mt-3 space-y-2 border-t border-zinc-800 pt-3">
            <div className="text-sm font-medium">Arrêter sans cliquer</div>
            <Field label="Mot magique (dit à voix haute)" hint="Dès que le micro entend ce mot, l'enregistrement s'arrête. Chrome ou Edge ; la voix passe par le service de reconnaissance du navigateur.">
              <input value={auto.word} onChange={(e) => setAuto({ ...auto, word: e.target.value })} placeholder="ex. terminé" disabled={recording} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Après un silence de">
                <select value={auto.silenceS} onChange={(e) => setAuto({ ...auto, silenceS: Number(e.target.value) })} disabled={recording} className={inputCls}>
                  <option value={0}>Jamais</option>
                  <option value={3}>3 secondes</option>
                  <option value={5}>5 secondes</option>
                  <option value={10}>10 secondes</option>
                  <option value={30}>30 secondes</option>
                </select>
              </Field>
              <Field label="Au bout de (minutes)">
                <input type="number" min={0} value={auto.maxMin || ""} onChange={(e) => setAuto({ ...auto, maxMin: Math.max(0, Number(e.target.value)) })} placeholder="jamais" disabled={recording} className={inputCls} />
              </Field>
            </div>
            <p className="text-xs text-zinc-500">Le silence sert pour une musique : l'enregistrement s'arrête tout seul quand elle est finie. Tout marche avec l'onglet Rehook en arrière-plan, et la vidéo est déjà sauvegardée.</p>
            {autoNote ? <p className="text-xs text-green-300">{autoNote}</p> : null}
          </div>
          <p className="mt-2 text-xs text-zinc-500">La zone verte est recadrée et mise à l'échelle vers la taille de sortie. Le son du système est pris si le navigateur le propose (onglet ou écran entier sur Windows).</p>
        </div>
        <div className="rounded-xl border border-zinc-800 p-3">
          <div className="mb-2 text-sm font-medium">Mes enregistrements ({captures.length})</div>
          {!captures.length ? <p className="text-xs text-zinc-500">Aucun pour l'instant. Un enregistrement gardé peut servir de fond à une recréation (fenêtre « Recréer »).</p> : null}
          <ul className="space-y-2">
            {captures.map((c) => (
              <li key={c.id} className="flex items-center gap-2 text-sm">
                <video src={c.url} className="h-24 w-16 rounded bg-black object-cover" muted preload="metadata" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{c.name}</div>
                  <div className="text-xs text-zinc-500">
                    {fmtDuration(c.durationS)} · {c.width}x{c.height} · {timeAgo(c.createdAt)}
                  </div>
                  {c.state === "converting" ? <div className="text-xs text-amber-300">Sauvegardé. MP4 en préparation : {Math.round((c.progress ?? 0) * 100)} %</div> : null}
                  {c.state === "recording" ? <div className="text-xs text-red-300">Enregistrement en cours, déjà sur le disque</div> : null}
                  {c.state === "webm" ? <div className="text-xs text-amber-300">Sauvegardé en WebM (le MP4 sera retenté au prochain démarrage)</div> : null}
                  <div className="mt-1 flex flex-wrap gap-1">
                    <button onClick={() => sendToMontage({ source: { kind: "capture", id: c.id }, name: c.name, url: c.url, durationS: c.durationS })} className="rounded-lg border border-green-700 px-2 py-0.5 text-xs text-green-300 hover:bg-green-950">✂️ Montage</button>
                    <a href={c.url} download className="rounded-lg border border-zinc-700 px-2 py-0.5 text-xs hover:bg-zinc-800">{c.state ? "WebM" : "MP4"}</a>
                    <MoveTo kind="capture" id={c.id} onMoved={loadCaptures} notify={notify} />
                    <button onClick={() => remove(c)} className="rounded-lg border border-red-900 px-2 py-0.5 text-xs text-red-300 hover:bg-red-950">Supprimer</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
