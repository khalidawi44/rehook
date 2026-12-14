import React, { useState } from "react";
import { api } from "../api";
import { Field, Modal, inputCls } from "./Modal";
import { IS_STATIC, githubKey, importStatus, requestImport } from "../staticApi";
import { GithubKey } from "./GithubKey";

export const ImportModal: React.FC<{ onClose: () => void; onImported: (n: number) => void }> = ({ onClose, onImported }) => {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // Après l'import : un bouton par vidéo pour l'enregistrer sur l'appareil (puis l'ouvrir dans CapCut).
  const [done, setDone] = useState<number[]>([]);
  // Version en ligne : GitHub va chercher la vidéo, la page attend qu'elle soit publiée.
  const [hasKey, setHasKey] = useState(() => !IS_STATIC || !!githubKey());
  const [wait, setWait] = useState<{ since: number } | null>(null);
  const [ready, setReady] = useState("");
  const goOnline = async () => {
    setBusy(true);
    setErrors([]);
    setReady("");
    try {
      const jeton = await requestImport(text.split(/\s+/).find(Boolean) ?? "");
      const since = Date.now();
      setWait({ since });
      for (;;) {
        await new Promise((r) => setTimeout(r, 15_000));
        const st = await importStatus(jeton);
        if (st.ready) { setReady(st.ready); break; }
        if (st.error) throw new Error(st.error);
        if (Date.now() - since > 12 * 60_000) throw new Error("Toujours rien après 12 minutes : GitHub est peut-être en retard, réessaie.");
        setWait({ since });
      }
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setWait(null);
      setBusy(false);
    }
  };
  const go = async () => {
    if (IS_STATIC) return goOnline();
    setBusy(true);
    setErrors([]);
    try {
      const r = await api.import(text);
      if (r.errors.length) setErrors(r.errors);
      if (r.ok && r.ids?.length) setDone(r.ids);
      else if (r.ok) onImported(r.ok);
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Importer une vidéo par son lien" onClose={onClose}>
      <Field label={IS_STATIC ? "Lien de la vidéo (un seul à la fois)" : "Liens des vidéos (un par ligne)"} hint={IS_STATIC ? "TikTok, YouTube, Instagram, Facebook, X et d'autres. La vidéo d'origine, à enregistrer sur ton téléphone. Certains sites refusent les vidéos privées ou réservées aux comptes connectés." : "TikTok, YouTube, Instagram, Facebook, X et d'autres. La vidéo est ajoutée à la chaîne active, avec un bouton pour la télécharger."}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={IS_STATIC ? 2 : 6} placeholder="https://…" className={inputCls} />
      </Field>
      {!hasKey ? <div className="mt-3"><GithubKey onSaved={() => setHasKey(true)} /></div> : null}
      {wait ? (
        <p className="mt-3 rounded-lg bg-zinc-800 p-3 text-sm text-zinc-200">
          GitHub va chercher la vidéo : compte 1 à 3 minutes. Garde cette page ouverte ({Math.round((Date.now() - wait.since) / 1000)} s).
        </p>
      ) : null}
      {ready ? (
        <div className="mt-3 space-y-2 rounded-lg bg-green-500/10 p-3 text-sm">
          <a href={ready} download className="block rounded-xl bg-green-500 px-4 py-3 text-center font-semibold text-black">⬇️ Télécharger la vidéo</a>
          <p className="text-xs text-zinc-400">Appuie sur Télécharger, puis sur la flèche de téléchargement de Safari, ouvre la vidéo, Partager, « Enregistrer la vidéo ». Le fichier reste disponible une demi-heure au plus.</p>
        </div>
      ) : null}
      {errors.length ? (
        <ul className="mt-3 space-y-1 rounded-lg bg-red-500/10 p-3 text-xs text-red-300">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}
      {done.length ? (
        <div className="mt-3 space-y-2 rounded-lg bg-green-500/10 p-3 text-sm">
          <div className="font-semibold text-green-300">{done.length} vidéo(s) importée(s). Enregistre-les sur ton appareil pour CapCut :</div>
          {done.map((id, i) => (
            <a key={id} href={`/api/videos/${id}/media?download=1`} download className="block rounded-xl bg-green-500 px-4 py-3 text-center font-semibold text-black hover:bg-green-400">
              ⬇️ Télécharger la vidéo {done.length > 1 ? i + 1 : ""}
            </a>
          ))}
          <p className="text-xs text-zinc-400">Sur iPhone : appuie sur Télécharger, puis sur la flèche de téléchargement de Safari, ouvre la vidéo, Partager, « Enregistrer la vidéo ». Elle arrive dans Photos, prête pour CapCut.</p>
        </div>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button onClick={() => (done.length ? onImported(done.length) : onClose())} className="rounded-xl border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800">
          {done.length ? "Terminé" : "Annuler"}
        </button>
        <button onClick={go} disabled={busy || !text.trim() || !hasKey} className="rounded-xl bg-green-500 px-5 py-2 text-sm font-semibold text-black hover:bg-green-400 disabled:opacity-50">
          {busy ? (IS_STATIC ? "En cours…" : "Lecture des pages…") : "Importer"}
        </button>
      </div>
    </Modal>
  );
};
