import React from "react";
import { IS_STATIC } from "../staticApi";

// Écran d'accueil : on choisit ce qu'on veut faire. Trois familles, dans l'ordre du travail : trouver, créer, publier.

export type HomeTarget = "feed" | "viral" | "all" | "saved" | "followed" | "accounts" | "alerts" | "studio" | "recorder" | "montage" | "jobs" | "planning" | "import" | "avatar" | "facebook";
type Tile = { to: HomeTarget; icon: string; title: string; text: string; badge?: string | number | null; alert?: boolean; pc?: boolean };

export const HomePanel: React.FC<{
  go: (t: HomeTarget) => void;
  channel: string;
  counts: { viral?: number; total?: number; followed?: number; alerts?: number; saved?: number; jobs?: number };
}> = ({ go, channel, counts }) => {
  const groups: { name: string; hint: string; color: string; tiles: Tile[] }[] = [
    {
      name: "Trouver",
      hint: "Ce qui marche en ce moment",
      color: "from-orange-500/25 to-red-500/5 border-orange-500/30",
      tiles: [
        { to: "viral", icon: "🔥", title: "Vidéos virales", text: "Les vidéos qui décollent, triées par vues et par vitesse.", badge: counts.viral },
        { to: "feed", icon: "📺", title: "Fil", text: "Faire défiler les vidéos une par une, garder celles qui inspirent." },
        { to: "followed", icon: "👥", title: "Comptes suivis", text: "Tout ce que publient les comptes que tu suis.", badge: counts.followed },
        { to: "alerts", icon: "🚨", title: "Alertes", text: "Un compte suivi fait bien mieux que d'habitude.", badge: counts.alerts || null, alert: !!counts.alerts },
        { to: "saved", icon: "💾", title: "Gardées", text: "Les vidéos mises de côté pour plus tard.", badge: counts.saved || null },
      ],
    },
    {
      name: "Créer",
      hint: "Enregistrer, monter, refaire",
      color: "from-fuchsia-500/25 to-violet-500/5 border-fuchsia-500/30",
      tiles: [
        { to: "studio", icon: "🎙️", title: "Studio son", text: IS_STATIC ? "Sons et enregistrements d'écran rangés dans le téléphone." : "Le son d'un onglet sans bruit de fond, tes sons rangés et illustrés." },
        { to: "avatar", icon: "🧑", title: "Avatars parlants", text: "Un visage filmé dit une voix : lèvres synchronisées, clignements et mouvements gardés.", pc: true },
        { to: "recorder", icon: "🎥", title: "Enregistreur d'écran", text: "Filmer une zone de l'écran, au bon format, sauvegardé tout seul.", pc: true },
        { to: "montage", icon: "✂️", title: "Montage", text: "Couper, textes, sous-titres, logos, musique, puis exporter.", pc: true },
        { to: "jobs", icon: "🎬", title: "Recréations", text: "Refaire une vidéo virale à ta façon.", badge: counts.jobs || null, pc: true },
        { to: "import", icon: "🔗", title: IS_STATIC ? "Importer par lien" : "Importer et mes imports", text: IS_STATIC ? "Coller un lien TikTok et récupérer la vidéo sans logo." : "Coller un lien (TikTok, YouTube, Instagram), retrouver tes vidéos importées, les monter." },
      ],
    },
    {
      name: "Publier",
      hint: "Programmer et suivre",
      color: "from-emerald-500/25 to-teal-500/5 border-emerald-500/30",
      tiles: [
        { to: "planning", icon: "📅", title: "Planning", text: "Préparer les textes et programmer les publications.", pc: true },
        { to: "facebook", icon: "📘", title: "Facebook", text: "Abonnés, vues des reels et réactions de la Page de la chaîne.", pc: true },
        { to: "accounts", icon: "📇", title: "Comptes", text: "Ajouter ou retirer les comptes surveillés." },
        { to: "all", icon: "🎞️", title: "Toutes les vidéos", text: "Tout ce qui a été relevé, avec les filtres.", badge: counts.total },
      ],
    },
  ];
  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-4 sm:pt-4">
      <div>
        <h1 className="font-[Anton] text-3xl uppercase tracking-wide sm:text-4xl">Que veux-tu faire ?</h1>
        <p className="mt-1 text-sm text-zinc-400">Chaîne active : <span className="font-semibold text-zinc-200">{channel || "…"}</span>. Elle se change en haut à droite.</p>
      </div>
      {groups.map((g) => {
        const tiles = g.tiles.filter((t) => !(IS_STATIC && t.pc));
        if (!tiles.length) return null;
        return (
          <section key={g.name}>
            <div className="mb-2 flex items-baseline gap-2">
              <h2 className="font-[Anton] text-xl uppercase tracking-wide">{g.name}</h2>
              <span className="text-xs text-zinc-500">{g.hint}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
              {tiles.map((t) => (
                <button
                  key={t.to}
                  onClick={() => go(t.to)}
                  className={`group relative flex min-h-[8.5rem] flex-col items-start rounded-2xl border bg-gradient-to-br p-3 text-left transition hover:-translate-y-0.5 hover:brightness-125 active:scale-[0.98] sm:p-4 ${g.color}`}
                >
                  <span className="text-3xl leading-none sm:text-4xl">{t.icon}</span>
                  <span className="mt-2 text-base font-semibold leading-tight">{t.title}</span>
                  <span className="mt-1 text-xs leading-snug text-zinc-300/80">{t.text}</span>
                  {t.badge != null && t.badge !== "" ? (
                    <span className={`absolute right-2 top-2 rounded-full px-2 py-0.5 text-xs font-bold ${t.alert ? "bg-red-500 text-white" : "bg-black/40 text-zinc-100"}`}>{t.badge}</span>
                  ) : null}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {IS_STATIC ? <p className="text-xs text-zinc-500">Montage, enregistreur d'écran, recréations et planning se font dans Rehook sur l'ordinateur.</p> : null}
    </div>
  );
};
