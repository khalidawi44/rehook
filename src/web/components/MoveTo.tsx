import React, { useEffect, useState } from "react";
import { api, type Channel } from "../api";

/** Petit menu « Déplacer vers une autre chaîne » pour un son, un enregistrement ou un projet. */
export const MoveTo: React.FC<{ kind: "music" | "capture" | "project" | "montage"; id: string; onMoved: () => void; notify: (m: string) => void }> = ({ kind, id, onMoved, notify }) => {
  const [list, setList] = useState<{ channels: Channel[]; active: string } | null>(null);
  useEffect(() => {
    api.channels().then(setList).catch(() => {});
  }, []);
  const others = list?.channels.filter((c) => c.id !== list.active) ?? [];
  if (!others.length) return null;
  return (
    <select
      value=""
      onChange={async (e) => {
        const to = others.find((c) => c.id === e.target.value);
        if (!to) return;
        try {
          await api.moveToChannel(kind, id, to.id);
          notify(`Déplacé dans la chaîne « ${to.name} ».`);
          onMoved();
        } catch (err) {
          notify((err as Error).message);
        }
      }}
      className="rounded-lg border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-xs text-zinc-300"
      title="Déplacer dans une autre chaîne"
    >
      <option value="">↪ Chaîne…</option>
      {others.map((c) => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </select>
  );
};
