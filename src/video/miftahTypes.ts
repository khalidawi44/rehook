// Props de la composition « Miftah » (vidéos de la chaîne Miftâh : narration, verset récité, fin).
import type { Word } from "./types";

export type MiftahVisual = {
  video: string | null; // chemin dans le dossier public, clip muet
  videoDurationS: number | null;
  videoStartS?: number;
  image: string | null;
};

export type MiftahVerseWord = { ar: string; fr: string; start: number; end: number; verse: number };

export type MiftahSegment = {
  kind: "cover" | "scene" | "verse" | "question" | "hadith" | "next" | "site";
  durationS: number;
  text: string; // texte lu ou affiché
  onScreen?: string; // titre court affiché (scènes)
  audio: string | null; // voix ou récitation
  audioParts?: { file: string; startS: number }[]; // verset : un fichier par verset, mis bout à bout
  words: Word[]; // sous-titres karaoké de la narration
  visual: MiftahVisual;
  /** Plans sur les mots : la vidéo change quand la voix dit le mot (début en secondes dans le segment). */
  beats?: { startS: number; visual: MiftahVisual }[];
  verseWords?: MiftahVerseWord[];
  translation?: { verse: number; text: string; start: number; end: number }[];
  ref?: string; // « An-Naba' 78:6-7 »
  reciter?: string;
};

export type MiftahSound = { file: string; startS: number; durationS?: number; volume: number; fadeS?: number };

export type MiftahProps = {
  series: string;
  episode: number;
  title: string;
  subtitle: string;
  site: string;
  palette: [string, string, string]; // fond, or, accent
  segments: MiftahSegment[];
  sounds: MiftahSound[];
};

export const M_FPS = 30;
export const M_GAP = 0.25; // respiration entre deux phrases (pas de blanc)

export function miftahFrames(p: MiftahProps): number {
  const s = p.segments.reduce((a, x) => a + x.durationS, 0);
  return Math.max(M_FPS * 3, Math.round(s * M_FPS));
}

export function segmentStarts(p: MiftahProps): number[] {
  let t = 0;
  return p.segments.map((s) => {
    const a = t;
    t += s.durationS;
    return a;
  });
}
