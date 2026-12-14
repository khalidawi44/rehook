import React from "react";
import { Composition } from "remotion";
import { Rehook } from "./Rehook";
import { Miftah } from "./Miftah";
import { M_FPS, miftahFrames, type MiftahProps } from "./miftahTypes";
import { FPS, HEIGHT, WIDTH, totalFrames, type RehookProps } from "./types";

const DEMO_PROPS: RehookProps = {
  title: "Le facteur qui livrait des lettres au futur",
  hook: "Il a ouvert la lettre 40 ans trop tôt",
  language: "fr",
  scenes: [
    {
      onScreen: "Une lettre sans timbre",
      narration: "Chaque matin, le facteur trouvait une lettre sans timbre sur son vélo. Toujours la même écriture.",
      image: null,
      video: null,
      videoDurationS: null,
      audio: null,
      durationS: 5,
      words: [],
    },
    {
      onScreen: "Elle venait de 2066",
      narration: "Un jour, il a lu la date. Elle venait de l'année deux mille soixante-six.",
      image: null,
      video: null,
      videoDurationS: null,
      audio: null,
      durationS: 4.5,
      words: [],
    },
    {
      onScreen: "Signée de son nom",
      narration: "Et la lettre était signée de son propre nom. Il a compris qu'il devait répondre.",
      image: null,
      video: null,
      videoDurationS: null,
      audio: null,
      durationS: 5,
      words: [],
    },
  ],
  cta: "Abonne-toi pour la suite",
  handle: "@moncompte",
  palette: ["#0f0a1f", "#a855f7", "#f472b6"],
  music: null,
  musicVolume: 0.12,
  captionStyle: "karaoke",
  showHookCard: true,
};

const MIFTAH_DEMO: MiftahProps = {
  series: "Science et Coran",
  episode: 3,
  title: "Les montagnes",
  subtitle: "Des piquets pour la Terre ?",
  site: "miftahcoran.fr",
  palette: ["#0b1030", "#e8c766", "#3b46c4"],
  segments: [
    { kind: "cover", durationS: 1.2, text: "", audio: null, words: [], visual: { video: null, videoDurationS: null, image: null } },
    { kind: "scene", durationS: 4, text: "Regarde ces montagnes.", onScreen: "Les montagnes", audio: null, words: [{ text: "Regarde", start: 0.2, end: 0.8 }, { text: "ces", start: 0.8, end: 1 }, { text: "montagnes.", start: 1, end: 1.8 }], visual: { video: null, videoDurationS: null, image: null } },
    { kind: "question", durationS: 3, text: "Et toi ?", audio: null, words: [], visual: { video: null, videoDurationS: null, image: null } },
    { kind: "site", durationS: 3, text: "Apprends l'arabe du Coran, gratuitement", audio: null, words: [], visual: { video: null, videoDurationS: null, image: null } },
  ],
  sounds: [],
};

export const Root: React.FC = () => {
  return (
    <>
    <Composition
      id="Miftah"
      component={Miftah}
      durationInFrames={miftahFrames(MIFTAH_DEMO)}
      fps={M_FPS}
      width={WIDTH}
      height={HEIGHT}
      defaultProps={MIFTAH_DEMO}
      calculateMetadata={({ props }) => ({ durationInFrames: miftahFrames(props) })}
    />
    <Composition
      id="Rehook"
      component={Rehook}
      durationInFrames={totalFrames(DEMO_PROPS)}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
      defaultProps={DEMO_PROPS}
      calculateMetadata={({ props }) => ({ durationInFrames: totalFrames(props) })}
    />
    </>
  );
};
