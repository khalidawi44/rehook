import React, { useState } from "react";
import { githubKey, setGithubKey } from "../staticApi";
import { inputCls } from "./Modal";

/** Version en ligne : la clé GitHub qui autorise la page à lancer un import ou à créer une chaîne. Elle reste sur l'appareil. */
export const GithubKey: React.FC<{ onSaved: () => void }> = ({ onSaved }) => {
  const [k, setK] = useState("");
  return (
    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
      <div className="font-semibold text-amber-200">Une seule fois : ta clé GitHub</div>
      <ol className="list-decimal space-y-1 pl-5 text-xs text-zinc-300">
        <li>
          Ouvre{" "}
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="text-green-400 underline">
            la page de création de clé
          </a>
          .
        </li>
        <li>Token name : rehook. Expiration : la plus longue.</li>
        <li>Repository access : Only select repositories, puis rehook.</li>
        <li>Permissions, Repository permissions : Actions et Contents sur « Read and write ».</li>
        <li>Generate token, copie la clé et colle-la ici.</li>
      </ol>
      <input value={k} onChange={(e) => setK(e.target.value)} placeholder="github_pat_…" autoCapitalize="off" autoCorrect="off" className={inputCls} />
      <button
        onClick={() => { setGithubKey(k); onSaved(); }}
        disabled={!k.trim()}
        className="w-full rounded-lg bg-green-500 px-3 py-2 font-semibold text-black disabled:opacity-50"
      >
        Enregistrer la clé sur cet appareil
      </button>
      <p className="text-[11px] text-zinc-400">La clé reste dans ce téléphone et ne sert qu'à parler à GitHub. Ne l'envoie à personne.</p>
    </div>
  );
};
export const hasGithubKey = () => !!githubKey();
