import React, { useCallback, useEffect, useState } from "react";
import { api, type VideoCard } from "../api";
import { sendToMontage } from "../montageQueue";
import { inputCls } from "./Modal";

// « Mes imports » : coller un lien, et retrouver au même endroit toutes les vidéos importées de la chaîne,
// avec ce qu'on peut en faire : la monter, la télécharger, la voir.

const PLATFORM: Record<string, string> = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", twitter: "X" };
const fmtDur = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

export const ImportsPanel: React.FC<{ notify: (m: string) => void; onOpenVideo: (id: number) => void; onChanged: () => void }> = ({ notify, onOpenVideo, onChanged }) => {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [cards, setCards] = useState<VideoCard[]>([]);
  const [fresh, setFresh] = useState<number[]>([]);

  const load = useCallback(
    () =>
      api
        .videos({ view: "all", period: "all", duration: "all", sort: "recent", unfollowed: "1", imported: "1" })
        .then((v) => setCards(v.sort((a, b) => (b.importedAt ?? 0) - (a.importedAt ?? 0))))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const go = async () => {
    setBusy(true);
    setErrors([]);
    try {
      const r = await api.import(text);
      setErrors(r.errors);
      if (r.ok) {
        setFresh(r.ids);
        setText("");
        notify(`${r.ok} vidéo(s) importée(s) : elles sont juste en dessous.`);
        onChanged();
      }
      await load();
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };
  const mount = (c: VideoCard) => sendToMontage({ source: { kind: "video", id: String(c.id) }, name: `@${c.account.handle} : ${c.caption.slice(0, 60)}`, url: `/api/videos/${c.id}/media`, durationS: c.durationS });
  const remove = async (c: VideoCard) => {
    if (!confirm("Retirer cette vidéo de Rehook ?")) return;
    await api.deleteVideo(c.id).catch((e: Error) => notify(e.message));
    onChanged();
    load();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 sm:pt-4">
      <section className="rounded-2xl border border-fuchsia-500/30 bg-gradient-to-br from-fuchsia-500/15 to-violet-500/5 p-4">
        <h2 className="text-lg font-semibold">🔗 Importer une vidéo par son lien</h2>
        <p className="mt-1 text-xs text-zinc-300">TikTok, YouTube, Instagram, Facebook, X et d'autres. Un lien par ligne. La vidéo arrive dans la liste ci-dessous, prête à être montée ou téléchargée.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="https://…" className={inputCls + " mt-3"} />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button onClick={go} disabled={busy || !text.trim()} className="rounded-xl bg-green-500 px-5 py-2.5 font-semibold text-black hover:bg-green-400 disabled:opacity-50">{busy ? "Lecture du lien…" : "Importer"}</button>
          {busy ? <span className="text-xs text-zinc-400">Quelques secondes par lien.</span> : null}
        </div>
        {errors.length ? (
          <ul className="mt-3 space-y-1 rounded-lg bg-red-500/10 p-3 text-xs text-red-300">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section>
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="text-lg font-semibold">📥 Mes vidéos importées</h2>
          <span className="text-xs text-zinc-500">{cards.length} dans cette chaîne, la plus récente en premier</span>
        </div>
        {!cards.length ? <p className="rounded-xl border border-dashed border-zinc-700 p-6 text-center text-sm text-zinc-400">Aucune vidéo importée dans cette chaîne. Colle un lien au-dessus.</p> : null}
        <ul className="space-y-3">
          {cards.map((c) => (
            <li key={c.id} className={`flex gap-3 rounded-2xl border p-3 ${fresh.includes(c.id) ? "border-green-500 bg-green-500/5" : "border-zinc-800"}`}>
              <button onClick={() => onOpenVideo(c.id)} className="relative h-32 w-20 shrink-0 overflow-hidden rounded-xl bg-zinc-800" title="Voir la vidéo">
                {c.cover ? <img src={c.cover} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                <span className="absolute inset-0 grid place-items-center text-2xl text-white/90">▶</span>
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">{PLATFORM[c.platform] ?? c.platform}</span>
                  <span>@{c.account.handle}</span>
                  {c.durationS ? <span>{fmtDur(c.durationS)}</span> : null}
                  {fresh.includes(c.id) ? <span className="font-semibold text-green-400">vient d'être importée</span> : null}
                </div>
                <div className="mt-1 line-clamp-2 text-sm font-medium">{c.caption || "Sans titre"}</div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={() => mount(c)} className="rounded-xl bg-green-500 px-4 py-2 text-sm font-semibold text-black hover:bg-green-400">✂️ Monter cette vidéo</button>
                  <a href={`/api/videos/${c.id}/media?download=1`} download className="rounded-xl border border-zinc-600 px-4 py-2 text-sm hover:bg-zinc-800">⬇️ Télécharger (CapCut)</a>
                  <button onClick={() => onOpenVideo(c.id)} className="rounded-xl border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-800">Voir</button>
                  <button onClick={() => remove(c)} className="rounded-xl border border-red-900 px-3 py-2 text-sm text-red-300 hover:bg-red-950">Retirer</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-zinc-500">« Monter cette vidéo » ouvre le Montage avec la vidéo déjà posée sur la timeline. Tu la retrouves aussi dans le Montage, colonne de gauche, onglet « Vidéos », case « Importées ».</p>
      </section>
    </div>
  );
};
