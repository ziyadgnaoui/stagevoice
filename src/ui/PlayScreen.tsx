import { useEffect, useMemo, useRef, useState } from "react";
import { estimatedLatency } from "../audio/latency";
import { decodeAudio } from "../audio/player";
import type { Grade } from "../audio/pitchMath";
import { applyVoiceSettings, debugVoice, ensureMic, gameVoice, mic } from "../game/devices";
import { live } from "../game/live";
import { readAudio } from "../game/persist";
import { computeProfile } from "../game/performance";
import { rankFor } from "../game/scoring";
import { VocalCoach } from "../game/coach";
import { cleanName, DUEL_COLORS, DuelTally, duelParts } from "../game/duel";
import { GameSession } from "../game/session";
import { allSongs, useGame } from "../game/store";
import { buildLyricLines } from "../data/lyrics";
import { isSingable, type Song } from "../data/types";
import { Button, Panel, Slider, formatTime, useFrameValue } from "./common";
import { Lyrics } from "./Lyrics";
import { NoteHighway } from "./NoteHighway";
import { PitchBar } from "./PitchBar";

const VERDICT_LABEL: Record<Grade, string> = { perfect: "PARFAIT !", good: "JUSTE", ok: "ACCEPTABLE", miss: "RATÉ" };
const VERDICT_CLASS: Record<Grade, string> = {
  perfect: "text-gold",
  good: "text-emerald-300",
  ok: "text-yellow-200",
  miss: "text-red-400",
};

interface Popup {
  id: number;
  grade: Grade;
  golden: boolean;
  points: number;
}

export function PlayScreen() {
  const store = useGame();
  const song = allSongs(store).find((s) => s.id === store.songId)!;
  const sessionRef = useRef<GameSession | null>(null);
  const verdicts = useRef(new Map<number, Grade>());
  const [, force] = useState(0);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [paused, setPaused] = useState(false);
  const [debugOpen, setDebugOpen] = useState(store.settings.inputMode === "debug");
  const [status, setStatus] = useState<string | null>("Chargement…");
  const [micError, setMicError] = useState<string | null>(null);
  // Duel à deux : fixé au lancement de la partie.
  const [duel] = useState(() => {
    const s = useGame.getState().settings;
    if (!s.duel) return null;
    const names: [string, string] = [cleanName(s.duelNames[0], "Joueur 1"), cleanName(s.duelNames[1], "Joueur 2")];
    return new DuelTally(song, duelParts(song), names);
  });
  const [duelScores, setDuelScores] = useState<[number, number]>([0, 0]);
  const [coach] = useState(() => (useGame.getState().settings.coach ? new VocalCoach(song.notes) : null));

  // Démarrage de la partie
  useEffect(() => {
    let cancelled = false;
    let session: GameSession | null = null;
    (async () => {
      const s = useGame.getState().settings;
      applyVoiceSettings();
      if (s.inputMode === "mic") {
        try {
          await ensureMic();
        } catch (e) {
          setMicError(`Micro indisponible (${(e as Error).message}). Passage en mode sans micro.`);
          useGame.getState().updateSettings({ inputMode: "debug", autoSing: true });
          applyVoiceSettings();
          setDebugOpen(true);
        }
      }
      let audio: AudioBuffer | null = null;
      if (song.audioFile) {
        const bytes = await readAudio(song.audioFile);
        if (bytes) {
          try {
            audio = await decodeAudio(bytes);
          } catch {
            setMicError("Fichier audio illisible : la voix guide jouera seule.");
          }
        } else {
          setMicError("Audio introuvable (non conservé dans cette session navigateur) : la voix guide jouera seule.");
        }
      }
      if (cancelled) return;
      session = new GameSession({
        song,
        voice: gameVoice,
        debug: debugVoice,
        audio,
        guideVolume: audio ? 0 : s.guideVolume,
        musicVolume: s.musicVolume,
        latency: useGame.getState().settings.inputMode === "mic" ? estimatedLatency() + s.latencyMs / 1000 : 0,
        voiceNode: useGame.getState().settings.inputMode === "mic" ? mic.output : null,
        onVerdict: (v, golden) => {
          verdicts.current.set(v.noteIdx, v.grade);
          if (duel) {
            duel.add(v);
            setDuelScores(duel.scores());
          }
          coach?.verdict(v.grade);
          const id = performance.now() + Math.random();
          setPopups([{ id, grade: v.grade, golden, points: Math.round(v.points) }]);
          window.setTimeout(() => setPopups((p) => p.filter((x) => x.id !== id)), 900);
        },
        onFinish: (engine) => {
          const snap = engine.snapshot();
          const st = useGame.getState();
          const frames = session?.recorder.frames ?? [];
          const profile = computeProfile(song.notes, frames, engine.breaths);
          // Courbe allégée pour l'écran de fin : un point toutes les 40 ms au plus.
          const trace: { t: number; sung: number }[] = [];
          for (const f of frames) if (!trace.length || f.t - trace[trace.length - 1].t >= 0.04) trace.push({ t: f.t, sung: f.sung });
          void st.recordResult({
            ...snap,
            songId: song.id,
            artistId: st.artistId,
            rank: rankFor(snap.accuracy),
            breaths: engine.breaths,
            totalNotes: song.notes.filter(isSingable).length,
            profile,
            trace,
            ...(duel ? { duel: duel.result() } : {}),
          });
        },
      });
      sessionRef.current = session;
      await session.start();
      setStatus(null);
      force((x) => x + 1);
    })();
    return () => {
      cancelled = true;
      session?.stop();
      sessionRef.current = null;
    };
    // La partie est recréée à chaque nouveau runId (clé du composant).
  }, []);

  const togglePause = async () => {
    const s = sessionRef.current;
    if (!s) return;
    if (s.paused) {
      await s.resume();
      setPaused(false);
    } else {
      await s.pause();
      setPaused(true);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "p" || e.key === "P") void togglePause();
      if (e.key === "F2") {
        e.preventDefault();
        setDebugOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const quit = () => {
    sessionRef.current?.stop();
    useGame.getState().go("song");
  };

  return (
    <div className="absolute inset-0">
      <TopBar title={song.title} artist={song.artist} duel={duel ? { names: duel.names, scores: duelScores, song } : null} />
      <NoteHighway song={song} verdicts={verdicts.current} parts={duel?.parts} />
      <HypeMeter />
      <PitchBar />
      <Lyrics song={song} verdicts={verdicts.current} duelNames={duel?.names} />
      {coach && <CoachBubble coach={coach} song={song} />}
      <Countdown />

      <div className="pointer-events-none absolute left-1/2 top-[27%]">
        {popups.map((p) => (
          <div key={p.id} className={`verdict-pop absolute left-0 whitespace-nowrap text-center text-4xl font-black text-glow ${VERDICT_CLASS[p.grade]}`}>
            {p.golden && p.grade !== "miss" ? "★ " : ""}
            {VERDICT_LABEL[p.grade]}
            {p.points > 0 && <div className="text-base font-bold text-white/80">+{p.points.toLocaleString("fr-FR")}</div>}
          </div>
        ))}
      </div>

      {status && <div className="absolute inset-0 flex items-center justify-center text-2xl text-white/80">{status}</div>}
      {micError && (
        <div className="pointer-events-auto absolute left-1/2 top-24 -translate-x-1/2 rounded-lg bg-amber-500/20 px-4 py-2 text-sm text-amber-100">
          {micError} <button className="ml-2 underline" onClick={() => setMicError(null)}>OK</button>
        </div>
      )}

      {debugOpen && <DebugPanel onClose={() => setDebugOpen(false)} />}
      {!debugOpen && (
        <div className="absolute bottom-2 right-3 text-[11px] text-white/35">Échap : pause · F2 : mode sans micro</div>
      )}

      {paused && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/50">
          <Panel className="w-80 space-y-3 text-center">
            <div className="text-3xl font-black">Pause</div>
            <Button className="w-full" onClick={() => void togglePause()}>Reprendre</Button>
            {store.settings.inputMode === "mic" && (
              <div className="pt-1 text-left">
                <Slider
                  label="Compensation de latence"
                  value={store.settings.latencyMs}
                  min={-100}
                  max={400}
                  step={5}
                  onChange={(v) => {
                    store.updateSettings({ latencyMs: v });
                    sessionRef.current?.setLatency(estimatedLatency() + v / 1000);
                  }}
                  format={(v) => `${v > 0 ? "+" : ""}${v} ms`}
                />
                <p className="mt-1 text-xs text-white/50">Augmentez si vos notes sont jugées ratées alors que vous chantez juste.</p>
              </div>
            )}
            <Button variant="ghost" className="w-full" onClick={() => { sessionRef.current?.stop(); useGame.getState().startRun(); }}>Recommencer</Button>
            <Button variant="danger" className="w-full" onClick={quit}>Quitter la chanson</Button>
          </Panel>
        </div>
      )}
    </div>
  );
}

function TopBar({
  title,
  artist,
  duel,
}: {
  title: string;
  artist: string;
  duel: { names: [string, string]; scores: [number, number]; song: Song } | null;
}) {
  const lines = useMemo(() => (duel ? buildLyricLines(duel.song) : []), [duel?.song]);
  const v = useFrameValue(() => ({
    score: Math.round(live.score),
    combo: live.combo,
    mult: live.multiplier,
    t: live.songTime,
    d: live.duration,
  }));
  return (
    <>
      <div className="absolute inset-x-0 top-0 h-1 bg-white/10">
        <div className="h-full bg-gradient-to-r from-fuchsia-500 to-cyan-400" style={{ width: `${Math.max(0, Math.min(100, (v.t / Math.max(1, v.d)) * 100))}%` }} />
      </div>
      <div className="absolute left-8 top-6">
        {duel ? (
          <DuelScoreboard names={duel.names} scores={duel.scores} singer={singerAt(lines, v.t)} />
        ) : (
          <div className="font-mono text-5xl font-black tabular-nums text-glow">{v.score.toLocaleString("fr-FR")}</div>
        )}
        <div className="mt-1 flex items-center gap-3">
          <span className={`rounded-md px-2 py-0.5 text-lg font-black ${v.mult === 4 ? "bg-gold text-black" : v.mult === 2 ? "bg-cyan-300 text-black" : "bg-white/10 text-white/70"}`}>x{v.mult}</span>
          <span className="text-lg font-bold text-white/80">{v.combo > 1 ? `Combo ${v.combo}` : ""}</span>
        </div>
      </div>
      <div className="absolute right-8 top-6 text-right">
        <div className="text-lg font-bold">{title}</div>
        <div className="text-sm text-white/60">{artist}</div>
        <div className="font-mono text-xs text-white/40">{formatTime(Math.max(0, v.t))} / {formatTime(v.d)}</div>
      </div>
    </>
  );
}

/** Conseil du coach vocal, au-dessus des paroles, pendant quelques secondes. */
function CoachBubble({ coach, song }: { coach: VocalCoach; song: Song }) {
  const [hint, setHint] = useState<{ key: number; icon: string; text: string } | null>(null);
  useEffect(() => {
    let raf = 0;
    let cursor = 0;
    let timer = 0;
    const notes = song.notes;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (live.phase !== "playing") return;
      const t = live.songTime;
      while (cursor < notes.length - 1 && notes[cursor].start + notes[cursor].duration <= t) cursor++;
      const n = notes[cursor];
      const note = n && isSingable(n) && t >= n.start && t < n.start + n.duration ? n : null;
      const h = coach.update({ t, note, sung: live.sungMidi, voiced: live.volume > 0 });
      if (h) {
        setHint({ key: t, icon: h.icon, text: h.text });
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setHint(null), 2800);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [coach, song]);
  if (!hint) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[10.5rem] flex justify-center">
      <div key={hint.key} className="coach-in flex items-center gap-2 rounded-full border border-cyan-300/30 bg-black/55 px-4 py-1.5 text-sm font-semibold text-cyan-50 backdrop-blur" data-testid="coach-hint">
        <span className="text-base">{hint.icon}</span>
        {hint.text}
      </div>
    </div>
  );
}

/** Joueur de la ligne en cours (même règle que l'affichage des paroles), -1 avant la première ligne. */
function singerAt(lines: { end: number }[], t: number): number {
  const idx = lines.findIndex((l) => l.end + 0.3 > t);
  return idx < 0 ? -1 : idx % 2;
}

function DuelScoreboard({ names, scores, singer }: { names: [string, string]; scores: [number, number]; singer: number }) {
  return (
    <div className="space-y-1" data-testid="duel-scores">
      {[0, 1].map((k) => (
        <div
          key={k}
          className={`flex items-center gap-3 rounded-xl px-3 py-1 transition ${singer === k ? "bg-white/15" : "opacity-70"}`}
          style={singer === k ? { boxShadow: `0 0 18px ${DUEL_COLORS[k]}88` } : undefined}
        >
          <span className="h-3 w-3 rounded-full" style={{ background: DUEL_COLORS[k] }} />
          <span className="w-28 truncate text-lg font-black">{names[k]}</span>
          <span className="font-mono text-2xl font-black tabular-nums">{scores[k].toLocaleString("fr-FR")}</span>
          {singer === k && <span className="text-sm">🎤</span>}
        </div>
      ))}
    </div>
  );
}

function HypeMeter() {
  const hype = useFrameValue(() => live.hype);
  const pct = Math.round(hype * 100);
  const label = hype > 0.85 ? "EN FEU" : hype > 0.6 ? "Ambiance !" : hype > 0.3 ? "Ça chauffe" : "Public froid";
  return (
    <div className="pointer-events-none absolute left-8 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2">
      <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-white/60">Hype</div>
      <div className="glass relative h-[46vh] w-5 overflow-hidden rounded-full">
        <div
          className="absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-200"
          style={{
            height: `${pct}%`,
            background: "linear-gradient(to top, #ff3b6b, #ff9a1f 45%, #ffd24a 75%, #fff6c4)",
            boxShadow: hype > 0.85 ? "0 0 22px #ffd24a" : undefined,
          }}
        />
      </div>
      <div className="font-mono text-sm font-bold">{pct}%</div>
      <div className="w-24 text-center text-xs text-white/60">{label}</div>
    </div>
  );
}

function Countdown() {
  const t = useFrameValue(() => (live.phase === "countdown" ? live.songTime : 1));
  if (t >= 0) return null;
  const n = Math.ceil(-t);
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div key={n} className="count-pulse text-9xl font-black text-white text-glow">{n}</div>
    </div>
  );
}

/** Mode de secours : simuler la voix au clavier ou automatiquement. */
function DebugPanel({ onClose }: { onClose: () => void }) {
  const settings = useGame((s) => s.settings);
  const update = useGame((s) => s.updateSettings);
  useEffect(() => {
    applyVoiceSettings();
  }, [settings]);
  return (
    <Panel className="absolute bottom-36 right-48 w-80 space-y-3 !p-4 text-sm">
      <div className="flex items-center justify-between">
        <div className="font-bold">Mode sans micro (debug)</div>
        <button className="text-white/50 hover:text-white" onClick={onClose}>✕</button>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.inputMode === "debug"} onChange={(e) => update({ inputMode: e.target.checked ? "debug" : "mic" })} />
        Remplacer le micro par la simulation
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.autoSing} onChange={(e) => update({ autoSing: e.target.checked })} />
        Chant auto (suit la mélodie)
      </label>
      <Slider label="Imprécision du chant auto" value={settings.autoErrorCents} min={0} max={150} step={1} onChange={(v) => update({ autoErrorCents: v })} format={(v) => `±${v} ¢`} />
      <Slider label="Désaccord forcé" value={settings.detuneCents} min={-300} max={300} step={5} onChange={(v) => update({ detuneCents: v })} format={(v) => `${v > 0 ? "+" : ""}${v} ¢`} />
      <p className="text-xs text-white/55">
        Clavier : A W S E D F T G Y H U J (AZERTY : Q Z S E D F T G Y H U J) = Do … Si, ↑/↓ = octave. Une touche tenue prend le dessus sur le micro.
      </p>
    </Panel>
  );
}
