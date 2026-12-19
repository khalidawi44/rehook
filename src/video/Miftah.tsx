// Composition « Miftah » : couverture en première image, narration sur clips (NASA, domaine public),
// verset récité d'un seul tenant avec mot à mot surligné, puis question, hadith, épisode suivant et site.
import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  Loop,
  OffthreadVideo,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { M_FPS, segmentStarts, type MiftahProps, type MiftahSegment, type MiftahVisual } from "./miftahTypes";
import { MIFTAH_LOGO } from "./miftahLogo";

const AR = "MiftahAr";
const FR = "MiftahFr";
const LOGO = "data:image/svg+xml;utf8," + encodeURIComponent(MIFTAH_LOGO);

function useFonts() {
  const [h] = useState(() => delayRender("Polices Miftah"));
  useEffect(() => {
    const faces = [
      new FontFace(AR, `url(${staticFile("fonts/miftah/Amiri-400-arabic.woff2")})`, { weight: "400" }),
      new FontFace(AR, `url(${staticFile("fonts/miftah/Amiri-700-arabic.woff2")})`, { weight: "700" }),
      new FontFace(FR, `url(${staticFile("fonts/miftah/ReadexPro-400-latin.woff2")})`, { weight: "400" }),
      new FontFace(FR, `url(${staticFile("fonts/miftah/ReadexPro-700-latin.woff2")})`, { weight: "700" }),
      new FontFace(FR, `url(${staticFile("fonts/miftah/ReadexPro-400-latin-ext.woff2")})`, { weight: "400" }),
      new FontFace(FR, `url(${staticFile("fonts/miftah/ReadexPro-700-latin-ext.woff2")})`, { weight: "700" }),
    ];
    Promise.all(faces.map((f) => f.load().then((x) => document.fonts.add(x)).catch(() => null))).then(() => continueRender(h));
  }, [h]);
}

/** Vitesse de lecture d'un plan : un plan plus court que la phrase est ralenti (jusqu'à moitié) au lieu de
 * repartir du début en pleine phrase (« transitions ratées », Fabrice 19/12/2026). */
const clipRate = (v: MiftahVisual, durationF: number) => {
  const clipS = Math.max(0.1, (v.videoDurationS ?? durationF / M_FPS) - (v.videoStartS ?? 0));
  return Math.min(1, Math.max(0.5, clipS / Math.max(0.1, durationF / M_FPS)));
};

const Visual: React.FC<{ v: MiftahVisual; durationF: number; palette: string[]; dim?: number; offsetF?: number }> = ({ v, durationF, palette, dim = 0.35, offsetF = 0 }) => {
  const f = useCurrentFrame() + offsetF;
  const zoom = interpolate(f, [0, Math.max(1, durationF)], [1.04, 1.12], { extrapolateRight: "clamp" });
  let media: React.ReactNode = null;
  if (v.video) {
    const rate = clipRate(v, durationF);
    const clipF = Math.max(1, Math.round((v.videoDurationS ?? durationF / M_FPS) * M_FPS));
    const start = Math.round((v.videoStartS ?? 0) * M_FPS);
    const loopF = Math.max(1, Math.floor((clipF - start) / rate) - 1);
    const skip = offsetF % loopF;
    media = (
      <Loop durationInFrames={loopF}>
        <OffthreadVideo src={staticFile(v.video)} muted playbackRate={rate} startFrom={start + Math.round(skip * rate)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />
      </Loop>
    );
  } else if (v.image) {
    media = <Img src={staticFile(v.image)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})` }} />;
  }
  return (
    <AbsoluteFill style={{ background: `radial-gradient(70% 50% at 50% 35%, ${palette[2]}55, transparent 70%), linear-gradient(180deg, ${palette[0]}, #020309)` }}>
      {media}
      <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(0,0,0,${dim}) 0%, rgba(0,0,0,${dim * 0.4}) 35%, rgba(0,0,0,${dim * 0.6}) 60%, rgba(0,0,0,${Math.min(0.9, dim + 0.45)}) 100%)` }} />
    </AbsoluteFill>
  );
};

/** Fondu enchaîné entre deux plans : l'image qui part s'efface sur 0,5 s au-dessus de celle qui arrive. */
const XFADE_F = Math.round(0.5 * M_FPS);
const lastVisual = (s: MiftahSegment) => (s.beats && s.beats.length ? s.beats[s.beats.length - 1].visual : s.visual);
const lastVisualStartF = (s: MiftahSegment) => (s.beats && s.beats.length ? Math.max(0, Math.round(s.beats[s.beats.length - 1].startS * M_FPS)) : 0);
const FadeOut: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ opacity: interpolate(f, [0, XFADE_F], [1, 0], { extrapolateRight: "clamp" }) }}>{children}</AbsoluteFill>;
};

const fadeIn = (f: number, a = 0, b = 10) => interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const Brand: React.FC<{ site: string }> = ({ site }) => (
  <div style={{ position: "absolute", top: 70, left: 0, right: 0, display: "flex", justifyContent: "center", alignItems: "center", gap: 18, opacity: 0.92 }}>
    <img src={LOGO} style={{ width: 64, height: 64 }} />
    <div style={{ fontFamily: FR, fontWeight: 700, fontSize: 40, color: "#f4dc8f", letterSpacing: 1 }}>
      Miftâh <span style={{ fontFamily: AR, fontWeight: 400 }}>مفتاح</span>
    </div>
  </div>
);

const Cover: React.FC<{ p: MiftahProps; s: MiftahSegment; df: number }> = ({ p, s, df }) => (
  <AbsoluteFill>
    <Visual v={s.visual} durationF={df} palette={p.palette} dim={0.5} />
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 80, textAlign: "center" }}>
      <img src={LOGO} style={{ width: 230, height: 230, marginBottom: 40, filter: "drop-shadow(0 8px 30px rgba(0,0,0,.6))" }} />
      <div style={{ fontFamily: FR, fontWeight: 700, fontSize: 46, color: p.palette[1], letterSpacing: 6, textTransform: "uppercase" }}>{p.series}</div>
      <div style={{ fontFamily: FR, fontWeight: 400, fontSize: 40, color: "#e8ecfb", marginTop: 14 }}>Épisode {p.episode}</div>
      <div style={{ fontFamily: FR, fontWeight: 700, fontSize: 118, lineHeight: 1.05, color: "#fff", marginTop: 40, textShadow: "0 6px 40px rgba(0,0,0,.7)" }}>{p.title}</div>
      {p.subtitle ? <div style={{ fontFamily: FR, fontSize: 48, color: "#f4dc8f", marginTop: 34, lineHeight: 1.25 }}>{p.subtitle}</div> : null}
    </AbsoluteFill>
  </AbsoluteFill>
);

const Karaoke: React.FC<{ s: MiftahSegment; gold: string }> = ({ s, gold }) => {
  const f = useCurrentFrame();
  const t = f / M_FPS;
  if (!s.words.length) return null;
  // lignes de 4 à 6 mots, on affiche la ligne en cours
  const lines: { w: typeof s.words }[] = [];
  let cur: typeof s.words = [];
  for (const w of s.words) {
    cur.push(w);
    if (cur.length >= 5 || /[.,;:!?]$/.test(w.text)) {
      lines.push({ w: cur });
      cur = [];
    }
  }
  if (cur.length) lines.push({ w: cur });
  const line = lines.find((l) => t < l.w[l.w.length - 1].end + 0.15) ?? lines[lines.length - 1];
  return (
    <div style={{ position: "absolute", bottom: 330, left: 60, right: 60, textAlign: "center", fontFamily: FR, fontWeight: 700, fontSize: 66, lineHeight: 1.25, textShadow: "0 4px 20px rgba(0,0,0,.9)" }}>
      {line.w.map((w, i) => (
        <span key={i} style={{ color: t >= w.start ? gold : "#ffffff", marginRight: 16, display: "inline-block" }}>
          {w.text}
        </span>
      ))}
    </div>
  );
};

const Scene: React.FC<{ p: MiftahProps; s: MiftahSegment; df: number }> = ({ p, s, df }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Visual v={s.visual} durationF={df} palette={p.palette} />
      {(s.beats ?? []).map((b, i) => {
        const from = Math.max(0, Math.round(b.startS * M_FPS));
        return from < df ? (
          <Sequence key={i} from={from} durationInFrames={df - from}>
            <Visual v={b.visual} durationF={df - from} palette={p.palette} />
          </Sequence>
        ) : null;
      })}
      <Brand site={p.site} />
      {s.onScreen ? (
        <div style={{ position: "absolute", top: 210, left: 70, right: 70, textAlign: "center", fontFamily: FR, fontWeight: 700, fontSize: 78, color: "#fff", lineHeight: 1.1, opacity: fadeIn(f), textShadow: "0 6px 30px rgba(0,0,0,.8)" }}>
          {s.onScreen}
        </div>
      ) : null}
      <Karaoke s={s} gold={p.palette[1]} />
    </AbsoluteFill>
  );
};

const Verse: React.FC<{ p: MiftahProps; s: MiftahSegment; df: number }> = ({ p, s, df }) => {
  const f = useCurrentFrame();
  const t = f / M_FPS;
  const words = s.verseWords ?? [];
  const tr = s.translation ?? [];
  const curTr = tr.find((x) => t >= x.start && t < x.end) ?? tr[tr.length - 1];
  const verse = curTr?.verse ?? (words[0]?.verse ?? 0);
  const vw = words.filter((w) => w.verse === verse);
  // le verset en cours, découpé en lignes de 5 mots maximum
  const idx = vw.findIndex((w) => t >= w.start && t < w.end + 0.05);
  const cur = idx >= 0 ? vw[idx] : null;
  // Versets longs (ex. Al-Hadîd 57:25) : 4 mots par ligne, 3 lignes à la fois (page qui suit la récitation),
  // et la traduction découpée en morceaux qui suivent l'avancée du verset. Sinon tout se chevauche.
  const lines: (typeof vw)[] = [];
  for (let i = 0; i < vw.length; i += 4) lines.push(vw.slice(i, i + 4));
  let last = -1;
  vw.forEach((w, i) => { if (t >= w.start) last = i; });
  const page = Math.floor(Math.max(0, Math.floor(Math.max(0, last) / 4)) / 3);
  const shown = lines.slice(page * 3, page * 3 + 3);
  const trChunks: string[] = [];
  for (const sent of (curTr?.text ?? "").split(/(?<=[.!?;])\s+/)) {
    const prev = trChunks[trChunks.length - 1];
    if (prev && (prev + " " + sent).length <= 150) trChunks[trChunks.length - 1] = prev + " " + sent;
    else trChunks.push(sent);
  }
  const progress = vw.length ? (last + 1) / vw.length : 0;
  const trText = trChunks.length > 1 ? trChunks[Math.min(trChunks.length - 1, Math.floor(progress * trChunks.length * 0.999))] : curTr?.text ?? "";
  return (
    <AbsoluteFill>
      <Visual v={s.visual} durationF={df} palette={p.palette} dim={0.62} />
      <Brand site={p.site} />
      {s.onScreen ? (
        // Accroche écrite pendant le verset d'ouverture (format court, Fabrice 18/12/2026).
        <div style={{ position: "absolute", top: 160, left: 60, right: 60, textAlign: "center", fontFamily: FR, fontWeight: 800, fontSize: 56, lineHeight: 1.12, color: "#fff", textShadow: "0 6px 30px rgba(0,0,0,.9)" }}>{s.onScreen}</div>
      ) : null}
      <div style={{ position: "absolute", top: s.onScreen ? 362 : 220, left: 0, right: 0, textAlign: "center", fontFamily: FR, fontSize: 40, color: p.palette[1], letterSpacing: 2 }}>
        {s.ref}
        {s.reciter ? <div style={{ fontSize: 32, color: "#cfd6f5", marginTop: 8 }}>Récitation : {s.reciter}</div> : null}
      </div>
      <div style={{ position: "absolute", top: 470, left: 50, right: 50, direction: "rtl", textAlign: "center", fontFamily: AR, fontSize: 84, lineHeight: 1.75, color: "#fff", textShadow: "0 4px 24px rgba(0,0,0,.8)" }}>
        {shown.map((l, k) => (
          <div key={k}>
            {l.map((w, i) => (
              <span key={i} style={{ color: w === cur ? p.palette[1] : t >= w.end ? "#ffffff" : "rgba(255,255,255,.55)", margin: "0 12px" }}>
                {w.ar}
              </span>
            ))}
          </div>
        ))}
      </div>
      {cur ? (
        <div style={{ position: "absolute", top: 940, left: 0, right: 0, textAlign: "center", fontFamily: FR, fontWeight: 700, fontSize: 56, color: p.palette[1], textShadow: "0 4px 20px rgba(0,0,0,.9)" }}>{cur.fr}</div>
      ) : null}
      {curTr ? (
        <div style={{ position: "absolute", bottom: 250, left: 80, right: 80, textAlign: "center", fontFamily: FR, fontSize: 48, lineHeight: 1.35, color: "#f2f4fb", textShadow: "0 4px 20px rgba(0,0,0,.9)" }}>
          {trText}
          <div style={{ fontSize: 28, color: "#aab3d6", marginTop: 14 }}>Traduction : Muhammad Hamidullah</div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const Card: React.FC<{ p: MiftahProps; s: MiftahSegment; df: number }> = ({ p, s, df }) => {
  const f = useCurrentFrame();
  const big = s.kind === "site";
  return (
    <AbsoluteFill>
      <Visual v={s.visual} durationF={df} palette={p.palette} dim={0.66} />
      {big ? null : <Brand site={p.site} />}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 90, textAlign: "center", opacity: fadeIn(f, 0, 12) }}>
        {big ? (
          <>
            <img src={LOGO} style={{ width: 300, height: 300, marginBottom: 40 }} />
            <div style={{ fontFamily: FR, fontWeight: 700, fontSize: 104, color: "#fff" }}>{p.site}</div>
            <div style={{ fontFamily: FR, fontSize: 48, color: p.palette[1], marginTop: 26 }}>{s.text}</div>
          </>
        ) : (
          <>
            {s.kind === "hadith" ? <div style={{ fontFamily: FR, fontSize: 40, color: p.palette[1], letterSpacing: 3, marginBottom: 30 }}>LE PROPHÈTE <span style={{ fontFamily: AR }}>ﷺ</span> A DIT</div> : null}
            {s.kind === "next" ? <div style={{ fontFamily: FR, fontSize: 40, color: p.palette[1], letterSpacing: 3, marginBottom: 30 }}>PROCHAIN ÉPISODE</div> : null}
            <div style={{ fontFamily: FR, fontWeight: 700, fontSize: s.kind === "question" ? 84 : 70, lineHeight: 1.2, color: "#fff", textShadow: "0 6px 30px rgba(0,0,0,.8)" }}>{s.onScreen || s.text}</div>
            {s.ref ? <div style={{ fontFamily: FR, fontSize: 38, color: "#cfd6f5", marginTop: 30 }}>{s.ref}</div> : null}
            {s.kind === "question" ? <div style={{ fontFamily: FR, fontSize: 44, color: p.palette[1], marginTop: 46 }}>Ta réponse en commentaire</div> : null}
          </>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const Miftah: React.FC<MiftahProps> = (p) => {
  useFonts();
  const starts = segmentStarts(p);
  return (
    <AbsoluteFill style={{ background: p.palette[0] }}>
      {p.segments.map((s, i) => {
        const from = Math.round(starts[i] * M_FPS);
        const df = Math.max(1, Math.round(s.durationS * M_FPS));
        const Body = s.kind === "cover" ? Cover : s.kind === "scene" ? Scene : s.kind === "verse" ? Verse : Card;
        return (
          <Sequence key={i} from={from} durationInFrames={df} name={`${i + 1}. ${s.kind}`}>
            <Body p={p} s={s} df={df} />
            {i > 0 && p.segments[i - 1].visual && s.kind !== "cover" ? (
              <Sequence durationInFrames={XFADE_F} name="fondu">
                <FadeOut>
                  {(() => {
                    const prev = p.segments[i - 1];
                    const pdf = Math.max(1, Math.round(prev.durationS * M_FPS));
                    const st = lastVisualStartF(prev);
                    return <Visual v={lastVisual(prev)} durationF={pdf - st} palette={p.palette} dim={prev.kind === "cover" ? 0.5 : 0.35} offsetF={pdf - st} />;
                  })()}
                </FadeOut>
              </Sequence>
            ) : null}
            {s.audio ? <Audio src={staticFile(s.audio)} /> : null}
            {(s.audioParts ?? []).map((a, k) => (
              <Sequence key={k} from={Math.round(a.startS * M_FPS)}>
                <Audio src={staticFile(a.file)} />
              </Sequence>
            ))}
          </Sequence>
        );
      })}
      {p.sounds.map((x, i) => {
        const from = Math.round(x.startS * M_FPS);
        const dur = x.durationS ? Math.max(1, Math.round(x.durationS * M_FPS)) : undefined;
        const fade = Math.max(1, Math.round((x.fadeS ?? 0.6) * M_FPS));
        return (
          <Sequence key={"s" + i} from={from} durationInFrames={dur}>
            <Audio
              src={staticFile(x.file)}
              volume={(f) => {
                const a = interpolate(f, [0, fade], [0, x.volume], { extrapolateRight: "clamp" });
                if (!dur) return a;
                return Math.min(a, interpolate(f, [dur - fade, dur], [x.volume, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
              }}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
