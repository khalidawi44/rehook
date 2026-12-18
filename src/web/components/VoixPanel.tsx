import React, { useCallback, useEffect, useRef, useState } from "react";

// Labo des voix (Fabrice, 18/12/2026) : comme ElevenLabs, mais dans Rehook et sur le PC.
// 1. Mes voix : on importe ou on enregistre un échantillon (10 à 20 s d'une seule voix).
// 2. Créer : on écrit un texte, on choisit la voix, la vitesse, la hauteur, l'expression, et Rehook la dit.
// 3. Changer une voix : un enregistrement garde ses mots et son ton, mais prend le timbre d'une de mes voix.
// Chaque création est rangée avec les voix du studio Miftâh (data/public/miftah-voix), et chaque voix
// importée est proposée dans la liste des voix du studio Miftâh (« Ma voix : … »).

type Modele = { id: string; name: string; createdAt: number; durationS: number; sample: string };
type Creation = { name: string; url: string; text: string; voix: string; createdAt: number };
type Job = { id: number; kind: string; status: "en cours" | "terminé" | "erreur"; progress: number; step: string; log: string[]; result?: { name: string; url: string; durationS: number }; error?: string };
type Etat = { moteur: boolean; installation: { id: number } | null; dossier: string; base: Record<string, string> };

const btn = "rounded-xl px-4 py-2 font-semibold disabled:opacity-40";
const card = "rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4";
const LANGS: [string, string][] = [["fr", "Français"], ["ar", "Arabe"], ["en", "Anglais"]];
const READ_ME = "Bismillah. Je lis ce texte calmement, avec ma voix naturelle, pour que Rehook apprenne à parler comme moi. Les montagnes, la pluie et les étoiles sont des signes pour ceux qui réfléchissent.";

/** « 1:23 », « 83 » ou « 1:02:03 » en secondes. */
function secs(v: string): number {
  const p = v.trim().replace(",", ".").split(":").map(Number);
  if (!v.trim() || p.some((x) => Number.isNaN(x))) return 0;
  return p.reduce((a, x) => a * 60 + x, 0);
}

async function j<T>(r: Promise<Response>): Promise<T> {
  const res = await r;
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((d as { error?: string }).error || `Erreur ${res.status}`);
  return d as T;
}

function useJob(id: number | null, onDone: (j: Job) => void) {
  const [job, setJob] = useState<Job | null>(null);
  useEffect(() => {
    if (!id) return;
    let stop = false;
    const tick = async () => {
      try {
        const x = await j<Job>(fetch(`/api/voix/jobs/${id}`));
        if (stop) return;
        setJob(x);
        if (x.status !== "en cours") return onDone(x);
      } catch {
        // on réessaie
      }
      if (!stop) setTimeout(tick, 1200);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return job;
}

const Progress: React.FC<{ job: Job | null }> = ({ job }) =>
  job && job.status === "en cours" ? (
    <div className="mt-3">
      <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
        <div className="h-full bg-amber-400 transition-all" style={{ width: `${Math.round(job.progress * 100)}%` }} />
      </div>
      <div className="mt-1 text-xs text-zinc-400">{job.step}</div>
    </div>
  ) : job?.status === "erreur" ? (
    <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{job.error}</div>
  ) : null;

const Slider: React.FC<{ label: string; hint: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; fmt: (v: number) => string }> = ({ label, hint, min, max, step, value, onChange, fmt }) => (
  <label className="block">
    <div className="flex justify-between text-sm">
      <span className="font-semibold">{label}</span>
      <span className="text-amber-300">{fmt(value)}</span>
    </div>
    <input type="range" className="w-full accent-amber-400" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    <div className="text-xs text-zinc-500">{hint}</div>
  </label>
);

export const VoixPanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [modeles, setModeles] = useState<Modele[]>([]);
  const [creations, setCreations] = useState<Creation[]>([]);
  const load = useCallback(() => {
    j<Etat>(fetch("/api/voix/etat")).then(setEtat).catch(() => {});
    j<{ modeles: Modele[] }>(fetch("/api/voix/modeles")).then((d) => setModeles(d.modeles)).catch(() => {});
    j<{ creations: Creation[] }>(fetch("/api/voix/creations")).then((d) => setCreations(d.creations)).catch(() => {});
  }, []);
  useEffect(load, [load]);

  // ---- installation du moteur ----
  const [installId, setInstallId] = useState<number | null>(null);
  useEffect(() => {
    if (etat?.installation) setInstallId(etat.installation.id);
  }, [etat?.installation]);
  const install = useJob(installId, (x) => {
    notify(x.status === "terminé" ? "Moteur de voix installé" : "Installation du moteur : erreur");
    load();
  });

  // ---- import / enregistrement d'une voix ----
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [isoler, setIsoler] = useState(true);
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [modeleJobId, setModeleJobId] = useState<number | null>(null);
  const modeleJob = useJob(modeleJobId, (x) => {
    if (x.status === "terminé") notify(x.step);
    setNewName("");
    load();
  });
  const upload = async (blob: Blob, name: string, fichier: boolean) => {
    setBusy(true);
    try {
      const q = new URLSearchParams({ name: name || "Ma voix" });
      if (fichier) {
        if (isoler) q.set("isoler", "1");
        const d = secs(debut);
        const f = secs(fin);
        if (d) q.set("debut", String(d));
        if (f) q.set("fin", String(f));
      }
      const r = await j<{ id?: number; modele?: Modele }>(fetch(`/api/voix/modeles?${q}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: blob }));
      if (r.id) setModeleJobId(r.id);
      else {
        notify(`Voix « ${name || "Ma voix"} » ajoutée`);
        setNewName("");
        load();
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const [rec, setRec] = useState<{ r: MediaRecorder; t0: number } | null>(null);
  const [recS, setRecS] = useState(0);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setRecS(Math.floor((Date.now() - rec.t0) / 1000)), 250);
    return () => clearInterval(t);
  }, [rec]);
  const startRec = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
      const r = new MediaRecorder(s);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        s.getTracks().forEach((t) => t.stop());
        upload(new Blob(parts, { type: r.mimeType }), newName || "Ma voix enregistrée", false);
      };
      r.start();
      setRec({ r, t0: Date.now() });
      setRecS(0);
    } catch {
      notify("Micro refusé ou introuvable");
    }
  };
  const stopRec = () => {
    rec?.r.stop();
    setRec(null);
  };

  // ---- créer ----
  const [text, setText] = useState("");
  const [voix, setVoix] = useState("base:remy");
  const [lang, setLang] = useState("fr");
  const [vitesse, setVitesse] = useState(1);
  const [hauteur, setHauteur] = useState(0);
  const [expr, setExpr] = useState(0.5);
  const [nom, setNom] = useState("");
  const [createId, setCreateId] = useState<number | null>(null);
  const created = useJob(createId, (x) => {
    if (x.status === "terminé") notify("Voix créée");
    load();
  });
  const creer = async () => {
    try {
      const d = await j<{ id: number }>(fetch("/api/voix/creer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voix, lang, vitesse, hauteur, expressivite: expr, nom }) }));
      setCreateId(d.id);
    } catch (e) {
      notify((e as Error).message);
    }
  };
  const isClone = !voix.startsWith("base:");

  // ---- changer la voix d'un enregistrement ----
  const [convVoix, setConvVoix] = useState("");
  const [convId, setConvId] = useState<number | null>(null);
  const conv = useJob(convId, (x) => {
    if (x.status === "terminé") notify("Voix changée");
    load();
  });
  const convFile = useRef<HTMLInputElement>(null);
  const convertir = async (f: File) => {
    try {
      const d = await j<{ id: number }>(fetch(`/api/voix/convertir?voix=${encodeURIComponent(convVoix)}&nom=${encodeURIComponent(f.name.replace(/\.[^.]+$/, "") + "-voix-changee")}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: f }));
      setConvId(d.id);
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const del = async (url: string, what: string) => {
    if (!confirm(`Supprimer ${what} ?`)) return;
    await fetch(url, { method: "DELETE" });
    load();
  };
  const rename = async (m: Modele) => {
    const n = prompt("Nouveau nom de la voix", m.name);
    if (!n) return;
    await fetch(`/api/voix/modeles/${m.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n }) });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-indigo-950 to-zinc-950 p-4">
        <h2 className="text-xl font-bold">🗣️ Labo des voix</h2>
        <p className="mt-1 text-sm text-zinc-300">Importe une voix, puis fais-lui dire n'importe quel texte. Tout se passe sur ton PC, sans abonnement. Chaque voix créée sert aussi dans le studio Miftâh.</p>
        {etat && !etat.moteur ? (
          <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <b>Moteur de voix à installer (une seule fois).</b> Sans lui, seules les voix de base marchent. Il pèse plusieurs Go et s'installe dans <code>{etat.dossier}</code> (réglable avec <code>VOIX_ENV_DIR</code> dans <code>E:\REHOOK\.env</code>, par exemple sur F:). Il faut Python 3.11 sur le PC.
            <div className="mt-2">
              <button className={`${btn} bg-amber-400 text-black`} disabled={Boolean(install && install.status === "en cours")} onClick={() => j<{ id?: number }>(fetch("/api/voix/installer", { method: "POST" })).then((d) => d.id && setInstallId(d.id)).catch((e) => notify(e.message))}>
                Installer le moteur de voix
              </button>
            </div>
            <Progress job={install} />
            {install?.status === "en cours" && install.log.length ? <pre className="mt-2 max-h-28 overflow-auto text-[11px] text-zinc-400">{install.log.slice(-6).join("\n")}</pre> : null}
          </div>
        ) : etat?.moteur ? (
          <div className="mt-2 text-sm text-green-400">✓ Moteur de voix prêt</div>
        ) : null}
      </div>

      {/* 1. Mes voix */}
      <section className={card}>
        <h3 className="text-lg font-semibold">1. Mes voix</h3>
        <p className="text-sm text-zinc-400">Un échantillon de 10 à 20 secondes, une seule personne qui parle, sans musique ni bruit. Plus c'est propre, plus la copie est fidèle.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className="min-w-48 flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2" placeholder="Nom de la voix (ex. Ma voix posée)" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button className={`${btn} border border-zinc-600`} disabled={busy || Boolean(rec)} onClick={() => fileRef.current?.click()}>
            📂 Importer un fichier
          </button>
          {rec ? (
            <button className={`${btn} bg-red-500 text-white`} onClick={stopRec}>
              ■ Arrêter ({recS} s)
            </button>
          ) : (
            <button className={`${btn} bg-green-500 text-black`} disabled={busy} onClick={startRec}>
              🎤 Enregistrer ma voix
            </button>
          )}
          <input ref={fileRef} type="file" accept="audio/*,video/*" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f, newName || f.name.replace(/\.[^.]+$/, ""), true);
            e.target.value = "";
          }} />
        </div>
        <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-sm">
          <div className="font-semibold">Voix prise dans un documentaire, une vidéo ou un son avec musique</div>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-amber-400" checked={isoler} onChange={(e) => setIsoler(e.target.checked)} />
            Garder seulement la voix (retire la musique et les bruits derrière)
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span>Passage où la voix parle seule : de</span>
            <input className="w-20 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1" placeholder="1:20" value={debut} onChange={(e) => setDebut(e.target.value)} />
            <span>à</span>
            <input className="w-20 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1" placeholder="1:45" value={fin} onChange={(e) => setFin(e.target.value)} />
            <span className="text-xs text-zinc-500">vide : le début du fichier. 40 s au plus sont gardées.</span>
          </div>
          <div className="mt-1 text-xs text-zinc-500">Ces réglages servent pour « Importer un fichier ». Depuis le Montage : clique sur un son de la piste son, puis « 🗣️ Ajouter aux voix ».</div>
          <Progress job={modeleJob} />
        </div>
        {rec ? <div className="mt-2 rounded-lg bg-zinc-900 p-3 text-sm text-zinc-200">Lis ce texte à voix haute, calmement (15 à 20 s) : <i>« {READ_ME} »</i></div> : null}
        {busy ? <div className="mt-2 text-sm text-amber-300">Préparation de l'échantillon…</div> : null}
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {modeles.map((m) => (
            <div key={m.id} className="flex items-center gap-2 rounded-xl border border-zinc-800 p-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{m.name}</div>
                <audio controls preload="none" src={m.sample} className="mt-1 h-8 w-full" />
              </div>
              <button className="rounded-lg border border-zinc-700 px-2 py-1 text-xs" onClick={() => rename(m)}>Renommer</button>
              <button className="rounded-lg border border-red-500/50 px-2 py-1 text-xs text-red-300" onClick={() => del(`/api/voix/modeles/${m.id}`, `la voix « ${m.name} »`)}>Supprimer</button>
            </div>
          ))}
          {!modeles.length ? <div className="text-sm text-zinc-500">Aucune voix importée pour l'instant.</div> : null}
        </div>
      </section>

      {/* 2. Créer */}
      <section className={card}>
        <h3 className="text-lg font-semibold">2. Faire dire un texte</h3>
        <textarea className="mt-2 h-32 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3" placeholder="Le texte à dire (commentaire d'une vidéo, narration…)" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="text-right text-xs text-zinc-500">{text.length} / 5000 signes</div>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold">Voix</span>
            <select className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2" value={voix} onChange={(e) => setVoix(e.target.value)}>
              {modeles.length ? (
                <optgroup label="Mes voix (copie de l'échantillon)">
                  {modeles.map((m) => (
                    <option key={m.id} value={m.id} disabled={!etat?.moteur}>
                      {m.name}{!etat?.moteur ? " (moteur à installer)" : ""}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="Voix de base (immédiates)">
                {Object.entries(etat?.base ?? { "base:remy": "Rémy" }).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </optgroup>
            </select>
          </label>
          <label className="block text-sm">
            <span className="font-semibold">Langue du texte</span>
            <select className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2" value={lang} onChange={(e) => setLang(e.target.value)} disabled={!isClone}>
              {LANGS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <Slider label="Vitesse" hint="Plus lent ← → plus rapide" min={0.7} max={1.4} step={0.02} value={vitesse} onChange={setVitesse} fmt={(v) => `× ${v.toFixed(2)}`} />
          <Slider label="Hauteur" hint="Plus grave ← → plus aigu (en demi-tons)" min={-6} max={6} step={0.5} value={hauteur} onChange={setHauteur} fmt={(v) => (v > 0 ? `+${v}` : String(v))} />
          {isClone ? <Slider label="Expression" hint="Calme et posé ← → vivant et expressif" min={0.25} max={1} step={0.05} value={expr} onChange={setExpr} fmt={(v) => `${Math.round(v * 100)} %`} /> : null}
          <label className="block text-sm">
            <span className="font-semibold">Nom du fichier</span>
            <input className="mt-1 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2" placeholder="facultatif" value={nom} onChange={(e) => setNom(e.target.value)} />
          </label>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button className={`${btn} bg-amber-400 text-black`} disabled={!text.trim() || created?.status === "en cours"} onClick={creer}>
            ▶ Créer la voix
          </button>
          {isClone ? <span className="text-xs text-zinc-400">Sur le processeur du PC : environ 20 à 40 s par phrase.</span> : null}
        </div>
        <Progress job={created} />
        {created?.status === "terminé" && created.result ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-green-500/40 bg-green-500/10 p-3">
            <audio controls autoPlay src={created.result.url} className="h-9 flex-1" />
            <a className="rounded-lg bg-green-500 px-3 py-2 text-sm font-semibold text-black" href={created.result.url} download={created.result.name}>Télécharger</a>
          </div>
        ) : null}
      </section>

      {/* 3. Changer une voix */}
      <section className={card}>
        <h3 className="text-lg font-semibold">3. Changer la voix d'un enregistrement</h3>
        <p className="text-sm text-zinc-400">Tu enregistres le texte toi-même, avec ton rythme et ton émotion ; Rehook garde les mots et le ton, et met le timbre d'une de tes voix.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2" value={convVoix} onChange={(e) => setConvVoix(e.target.value)}>
            <option value="">Choisis la voix d'arrivée…</option>
            {modeles.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button className={`${btn} border border-zinc-600`} disabled={!convVoix || !etat?.moteur || conv?.status === "en cours"} onClick={() => convFile.current?.click()}>
            📂 Choisir l'enregistrement
          </button>
          <input ref={convFile} type="file" accept="audio/*,video/*" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) convertir(f);
            e.target.value = "";
          }} />
          {!etat?.moteur ? <span className="text-xs text-zinc-500">Demande le moteur de voix.</span> : null}
        </div>
        <Progress job={conv} />
        {conv?.status === "terminé" && conv.result ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-green-500/40 bg-green-500/10 p-3">
            <audio controls src={conv.result.url} className="h-9 flex-1" />
            <a className="rounded-lg bg-green-500 px-3 py-2 text-sm font-semibold text-black" href={conv.result.url} download={conv.result.name}>Télécharger</a>
          </div>
        ) : null}
      </section>

      {/* Créations */}
      <section className={card}>
        <h3 className="text-lg font-semibold">Mes créations</h3>
        <p className="text-sm text-zinc-400">Rangées dans E:\REHOOK\data\public\miftah-voix : dans le studio Miftâh, choisis-les passage par passage (« Voix importées »), ou choisis directement « Ma voix : … » comme voix de toute la vidéo.</p>
        <div className="mt-3 space-y-2">
          {creations.map((c) => (
            <div key={c.name} className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 p-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{c.name}</div>
                {c.text ? <div className="truncate text-xs text-zinc-400">{c.text}</div> : null}
              </div>
              <audio controls preload="none" src={c.url} className="h-8" />
              <a className="rounded-lg border border-zinc-700 px-2 py-1 text-xs" href={c.url} download={c.name}>Télécharger</a>
              <button className="rounded-lg border border-red-500/50 px-2 py-1 text-xs text-red-300" onClick={() => del(`/api/voix/creations/${encodeURIComponent(c.name)}`, `« ${c.name} »`)}>Supprimer</button>
            </div>
          ))}
          {!creations.length ? <div className="text-sm text-zinc-500">Rien pour l'instant.</div> : null}
        </div>
      </section>
    </div>
  );
};
