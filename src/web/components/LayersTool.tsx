import React, { useEffect, useRef, useState } from "react";
import { api, type ClipSource, type Overlay, type Sticker } from "../api";
import { Field, inputCls } from "./Modal";

const uid = () => Math.random().toString(36).slice(2, 10);

/** Couleur du coin haut gauche de l'image : c'est presque toujours celle du fond à enlever. */
function cornerColor(url?: string): Promise<string> {
  return new Promise((resolve) => {
    if (!url) return resolve("#ffffff");
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 4;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight);
        const [r, g, b, a] = ctx.getImageData(1, 1, 1, 1).data;
        resolve(a < 10 ? "#ffffff" : "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join(""));
      } catch {
        resolve("#ffffff");
      }
    };
    img.onerror = () => resolve("#ffffff");
    img.src = url;
  });
}

/** Calques : stickers, logos, images et vidéos incrustées (PiP) posés sur le montage. */
export const LayersTool: React.FC<{
  overlays: Overlay[];
  setOverlays: (f: (o: Overlay[]) => Overlay[]) => void;
  head: number;
  total: number;
  videoSources: { label: string; source: ClipSource; durationS: number | null }[];
  notify: (m: string) => void;
}> = ({ overlays, setOverlays, head, total, videoSources, notify }) => {
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = () => api.stickers().then(setStickers).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const added: string[] = [];
      for (const f of Array.from(files)) added.push((await api.uploadSticker(f, f.name)).file);
      const list = await api.stickers();
      setStickers(list);
      // La première image envoyée est posée tout de suite sur la vidéo : pas besoin de la rechercher.
      const first = list.find((s) => s.file === added[0]);
      if (first) addImage(first);
      notify(first ? "Image posée en haut à droite, sur toute la vidéo. Glisse-la sur l'aperçu pour la placer." : `${files.length} image(s) ajoutée(s).`);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const addImage = (s: Sticker) =>
    setOverlays((o) => [...o, { id: uid(), kind: "image", file: s.file, x: 0.66, y: 0.04, w: 0.28, start: 0, end: Math.round((total || 5) * 10) / 10, opacity: 1, full: true }]);
  const addVideo = (v: { label: string; source: ClipSource; durationS: number | null }) =>
    setOverlays((o) => [...o, { id: uid(), kind: "video", source: v.source, x: 0.55, y: 0.05, w: 0.4, start: Math.round(head * 10) / 10, end: Math.min(total || 5, Math.round(head * 10) / 10 + Math.min(v.durationS ?? 5, 8)), opacity: 1, mute: true, shape: "rounded" }]);
  const update = (id: string, patch: Partial<Overlay>) => setOverlays((o) => o.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const remove = (id: string) => setOverlays((o) => o.filter((x) => x.id !== id));
  const removeSticker = async (s: Sticker) => {
    if (!confirm(`Supprimer l'image ${s.file} de la bibliothèque ?`)) return;
    await api.deleteSticker(s.file);
    load();
  };

  const POS: [string, number, number][] = [
    ["Haut gauche", 0.04, 0.04],
    ["Haut droite", 0.66, 0.04],
    ["Centre", 0.35, 0.4],
    ["Bas gauche", 0.04, 0.78],
    ["Bas droite", 0.66, 0.78],
  ];

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-zinc-800 p-2">
        <div className="mb-1 flex items-center gap-2 text-xs">
          <span className="font-medium">Ton logo, ta marque, des images</span>
          <span className="text-zinc-500">PNG transparent de préférence, GIF animé accepté</span>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={(e) => upload(e.target.files)} className="hidden" />
          <button onClick={() => fileRef.current?.click()} disabled={busy} className="ml-auto rounded-lg bg-green-500 px-3 py-2 text-sm font-semibold text-black hover:bg-green-400 disabled:opacity-50">{busy ? "Envoi…" : "＋ Ajouter mon logo ou une image"}</button>
        </div>
        {stickers.length ? (
          <div className="flex flex-wrap gap-1">
            {stickers.map((s) => (
              <div key={s.file} className="group relative">
                <button onClick={() => addImage(s)} title={`Poser ${s.file} au curseur`} className="h-14 w-14 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800/60 hover:border-green-500">
                  <img src={s.url} alt="" className="h-full w-full object-contain" />
                </button>
                <button onClick={() => removeSticker(s)} className="absolute -right-1 -top-1 hidden h-5 w-5 rounded-full bg-red-600 text-[10px] text-white group-hover:block" title="Supprimer de la bibliothèque">✕</button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">Aucune image pour l'instant. Clique sur « Ajouter mon logo ou une image » : elle est posée sur la vidéo, et gardée ici pour les prochains montages.</p>
        )}
      </div>
      <div className="rounded-lg border border-zinc-800 p-2">
        <div className="mb-1 text-xs font-medium">Vidéo incrustée (image dans l'image)</div>
        <div className="flex gap-1">
          <select id="pip-src" className={inputCls + " flex-1"} defaultValue="">
            <option value="">Choisir une vidéo du chutier…</option>
            {videoSources.map((v) => (
              <option key={`${v.source.kind}:${v.source.id}`} value={`${v.source.kind}:${v.source.id}`}>{v.label}</option>
            ))}
          </select>
          <button
            onClick={() => {
              const el = document.getElementById("pip-src") as HTMLSelectElement | null;
              const v = videoSources.find((x) => `${x.source.kind}:${x.source.id}` === el?.value);
              if (v) addVideo(v);
              else notify("Choisis une vidéo d'abord.");
            }}
            className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800"
          >
            + Poser au curseur
          </button>
        </div>
      </div>
      {overlays.map((o, i) => (
        <div key={o.id} className="space-y-1 rounded-lg border border-zinc-700 p-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium">Élément {i + 1} · {o.kind === "image" ? o.file : "vidéo incrustée"}</span>
            <label className="flex items-center gap-1 text-zinc-300"><input type="checkbox" checked={!!o.full} onChange={(e) => update(o.id, e.target.checked ? { full: true, start: 0, end: Math.round((total || 5) * 10) / 10 } : { full: false })} className="accent-green-500" /> Sur toute la vidéo</label>
            <select value="" onChange={(e) => { const p = POS.find((x) => x[0] === e.target.value); if (p) update(o.id, { x: p[1], y: p[2] }); }} className="rounded-lg border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-xs">
              <option value="">Position…</option>
              {POS.map((p) => (
                <option key={p[0]} value={p[0]}>{p[0]}</option>
              ))}
            </select>
            <button onClick={() => update(o.id, { full: false, start: Math.round(head * 10) / 10 })} className="rounded-lg border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800" title="Début au curseur">⇤ début</button>
            <button onClick={() => update(o.id, { full: false, end: Math.round(head * 10) / 10 })} className="rounded-lg border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800" title="Fin au curseur">fin ⇥</button>
            <button onClick={() => remove(o.id)} className="ml-auto text-red-300">✕</button>
          </div>
          <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
            <Field label="Début (s)"><input type="number" step="0.1" min={0} value={o.start} disabled={!!o.full} onChange={(e) => update(o.id, { start: Number(e.target.value) })} className={inputCls} /></Field>
            <Field label="Fin (s)"><input type="number" step="0.1" min={0} value={o.end} disabled={!!o.full} onChange={(e) => update(o.id, { end: Number(e.target.value) })} className={inputCls} /></Field>
            <Field label={`Largeur ${Math.round(o.w * 100)} %`}><input type="range" min={0.05} max={1} step={0.01} value={o.w} onChange={(e) => update(o.id, { w: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
            <Field label={`Gauche ${Math.round(o.x * 100)} %`}><input type="range" min={0} max={1} step={0.01} value={o.x} onChange={(e) => update(o.id, { x: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
            <Field label={`Haut ${Math.round(o.y * 100)} %`}><input type="range" min={0} max={1} step={0.01} value={o.y} onChange={(e) => update(o.id, { y: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
            <Field label={`Opacité ${Math.round((o.opacity ?? 1) * 100)} %`}><input type="range" min={0} max={1} step={0.01} value={o.opacity ?? 1} onChange={(e) => update(o.id, { opacity: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
            <Field label="Rotation (°)"><input type="number" step="5" min={-360} max={360} value={o.rotate ?? 0} onChange={(e) => update(o.id, { rotate: Number(e.target.value) })} className={inputCls} /></Field>
            <Field label="Forme">
              <select value={o.shape ?? "rect"} onChange={(e) => update(o.id, { shape: e.target.value as Overlay["shape"] })} className={inputCls}>
                <option value="rect">Rectangle</option>
                <option value="rounded">Coins arrondis</option>
                <option value="circle">Cercle</option>
              </select>
            </Field>
            {o.kind === "image" ? (
              <div className="col-span-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-zinc-800 pt-2 text-xs sm:col-span-6">
                <span className="text-zinc-400">Taille : {o.h ? "libre" : "proportions d'origine"}</span>
                {o.h ? <button onClick={() => update(o.id, { h: undefined })} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Remettre les proportions</button> : null}
                {o.h ? <label className="flex items-center gap-1">Hauteur {Math.round(o.h * 100)} %<input type="range" min={0.03} max={1} step={0.01} value={o.h} onChange={(e) => update(o.id, { h: Number(e.target.value) })} className="w-24 accent-green-500" /></label> : null}
                <button onClick={() => update(o.id, { flipH: !o.flipH })} className={`rounded-lg border px-2 py-1 ${o.flipH ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>⇋ Miroir</button>
                <button onClick={() => update(o.id, { flipV: !o.flipV })} className={`rounded-lg border px-2 py-1 ${o.flipV ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>⇅ Retourner</button>
                <button onClick={() => setOverlays((l) => [...l, { ...o, id: uid(), x: Math.min(0.9, o.x + 0.05), y: Math.min(0.9, o.y + 0.05) }])} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Dupliquer</button>
                <button onClick={() => setOverlays((l) => [...l.filter((x) => x.id !== o.id), o])} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800" title="Passe au-dessus des autres éléments">Devant</button>
                <button onClick={() => setOverlays((l) => [o, ...l.filter((x) => x.id !== o.id)])} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800" title="Passe sous les autres éléments">Derrière</button>
                <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={!!o.bg} onChange={(e) => update(o.id, { bg: e.target.checked ? { color: "#000000", pad: 0.06 } : null })} className="accent-green-500" /> Fond
                    {o.bg ? <><input type="color" value={o.bg.color} onChange={(e) => update(o.id, { bg: { ...o.bg!, color: e.target.value } })} className="h-6 w-8" /><span className="text-zinc-400">marge</span><input type="range" min={0} max={0.3} step={0.01} value={o.bg.pad} onChange={(e) => update(o.id, { bg: { ...o.bg!, pad: Number(e.target.value) } })} className="w-20 accent-green-500" /></> : null}
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={!!o.border} onChange={(e) => update(o.id, { border: e.target.checked ? { color: "#ffffff", size: 0.03 } : null })} className="accent-green-500" /> Contour
                    {o.border ? <><input type="color" value={o.border.color} onChange={(e) => update(o.id, { border: { ...o.border!, color: e.target.value } })} className="h-6 w-8" /><input type="range" min={0.01} max={0.15} step={0.01} value={o.border.size} onChange={(e) => update(o.id, { border: { ...o.border!, size: Number(e.target.value) } })} className="w-20 accent-green-500" /></> : null}
                  </label>
                  <label className="flex items-center gap-1" title="Rend transparente la couleur du fond de l'image (fond uni : blanc, noir, vert…)">
                    <input type="checkbox" checked={!!o.removeBg} onChange={(e) => {
                      if (!e.target.checked) return update(o.id, { removeBg: null });
                      update(o.id, { removeBg: { color: "#ffffff", tol: 0.12 } });
                      // La couleur du coin de l'image remplace le blanc par défaut dès qu'elle est lue.
                      cornerColor(stickers.find((s) => s.file === o.file)?.url).then((color) => update(o.id, { removeBg: { color, tol: 0.12 } }));
                    }} className="accent-green-500" /> Enlever le fond de l'image
                    {o.removeBg ? <><input type="color" value={o.removeBg.color} onChange={(e) => update(o.id, { removeBg: { ...o.removeBg!, color: e.target.value } })} className="h-6 w-8" title="Couleur à rendre transparente" /><span className="text-zinc-400">force</span><input type="range" min={0.02} max={0.5} step={0.01} value={o.removeBg.tol} onChange={(e) => update(o.id, { removeBg: { ...o.removeBg!, tol: Number(e.target.value) } })} className="w-20 accent-green-500" /></> : null}
                  </label>
                </div>
              </div>
            ) : null}
            {o.kind === "video" ? (
              <label className="col-span-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={!o.mute} onChange={(e) => update(o.id, { mute: !e.target.checked })} className="accent-green-500" /> Garder le son de la vidéo incrustée</label>
            ) : null}
          </div>
        </div>
      ))}
      {!overlays.length ? <p className="text-xs text-zinc-500">Les éléments se posent par-dessus la vidéo. Sur l'aperçu, glisse une image pour la déplacer ; le coin vert l'agrandit, les poignées des bords changent la largeur ou la hauteur seule. Pour du texte (nom, slogan), utilise l'outil « Textes ».</p> : null}
    </div>
  );
};
