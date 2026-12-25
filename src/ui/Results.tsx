import { useEffect, useMemo, useRef, useState } from "react";
import { noteName } from "../audio/pitchMath";
import { takeExtension, useTake } from "../audio/take";
import { isSingable, type Song } from "../data/types";
import { artistById } from "../game/artists";
import { DUEL_COLORS, type DuelResult } from "../game/duel";
import type { VocalProfile } from "../game/performance";
import { useTrophies } from "../game/progress";
import { allSongs, useGame, type GameResult } from "../game/store";
import { Button, Panel } from "./common";
import { downloadBlob, safeFileName } from "./download";
import { ScoreCardButton } from "./ScoreCard";
import { RANK_COLOR } from "./cardRender";

export function Results() {
  const store = useGame();
  const r = store.result;
  const song = allSongs(store).find((s) => s.id === r?.songId);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (!r) return;
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      const p = Math.min(1, (performance.now() - t0) / 1400);
      setShown(Math.round(r.score * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [r]);

  if (!r || !song) return null;
  const artist = artistById(r.artistId);
  const stat = (label: string, value: string | number, color?: string) => (
    <div className="rounded-xl bg-white/5 px-3 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-white/50">{label}</div>
      <div className="text-xl font-black" style={color ? { color } : undefined}>{value}</div>
    </div>
  );

  return (
    <div className="flex h-full items-center justify-center p-6">
      <Panel className="max-h-full w-[min(78rem,100%)] space-y-4 overflow-y-auto !p-5">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="flex items-start justify-between">
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-300/80">Résultats · {artist.name}</div>
                <div className="truncate text-3xl font-black">{song.title}</div>
                <div className="truncate text-white/60">{song.artist}</div>
              </div>
              <div className="text-8xl font-black leading-none text-glow" style={{ color: RANK_COLOR[r.rank] }}>{r.rank}</div>
            </div>
            <div>
              <div className="font-mono text-5xl font-black tabular-nums">{shown.toLocaleString("fr-FR")}</div>
              {r.duel ? (
                <div className="mt-1 text-white/60">Score d'équipe du duel (hors records)</div>
              ) : r.isBest ? (
                <div className="mt-1 font-bold text-gold">
                  ★ Nouveau record ! {r.previousBest !== null && <span className="font-normal text-white/60">(ancien : {r.previousBest.toLocaleString("fr-FR")})</span>}
                </div>
              ) : store.bestScores[r.songId] ? (
                <div className="mt-1 text-white/60">Record : {store.bestScores[r.songId].score.toLocaleString("fr-FR")}</div>
              ) : (
                <div className="mt-1 text-white/60">Pas encore de record sur cette chanson</div>
              )}
              {r.previousAttempt && <ProgressLine previous={r.previousAttempt.score} now={r.score} />}
              {r.dailyStreak !== undefined && (
                <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-amber-400/15 px-3 py-1 text-sm font-bold text-amber-200">
                  🎯 Défi du jour réussi ! Série : {r.dailyStreak} jour{r.dailyStreak > 1 ? "s" : ""} 🔥
                </div>
              )}
              {r.dailyNear && (
                <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm text-amber-100/90" title={r.dailyNear.text}>
                  🎯 Défi du jour : {r.dailyNear.got}
                  {r.dailyNear.unit} sur {r.dailyNear.need}
                  {r.dailyNear.unit}
                  {r.dailyNear.got >= r.dailyNear.need * 0.85 ? ", presque ! Rejoue" : ", rejoue pour le réussir"}
                </div>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {stat("Précision", `${r.accuracy.toFixed(1)} %`)}
              {stat("Combo max", r.maxCombo)}
              {stat("Hype finale", `${Math.round(r.hype * 100)} %`)}
              {stat("Parfait", r.counts.perfect, "#ffd24a")}
              {stat("Juste", r.counts.good, "#4ade80")}
              {stat("Acceptable", r.counts.ok, "#fde047")}
              {stat("Raté", r.counts.miss, "#f87171")}
              {stat("Respirations", r.breaths, "#67e8f9")}
              {stat("Notes", r.totalNotes)}
            </div>
          </div>
          {r.duel ? <DuelPanel duel={r.duel} /> : r.profile && <ProfilePanel profile={r.profile} previous={r.previousAttempt?.axes} />}
        </div>
        {r.trace && r.trace.length > 10 && <PerformanceGraph song={song} result={r} />}
        <div className="flex flex-wrap justify-end gap-3">
          <div className="mr-auto flex gap-3">
            <ScoreCardButton song={song} result={r} />
          </div>
          <Button variant="ghost" onClick={() => store.go("menu")}>Menu</Button>
          <Button variant="ghost" onClick={() => store.go("song")}>Autre chanson</Button>
          <Button onClick={() => store.startRun()}>Rejouer</Button>
        </div>
      </Panel>
    </div>
  );
}

function DuelPanel({ duel }: { duel: DuelResult }) {
  const w = duel.winner;
  const winner = w === 0 || w === 1 ? duel.players[w] : null;
  const gap = Math.abs(duel.players[0].score - duel.players[1].score);
  return (
    <div className="rounded-2xl bg-white/[0.04] p-4" data-testid="duel-result">
      <div className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-300/80">Duel</div>
      <div className="mt-1 text-3xl font-black">{winner ? `👑 ${winner.name} gagne le duel !` : "Égalité parfaite !"}</div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {duel.players.map((p, k) => (
          <div
            key={p.name + k}
            className="rounded-xl p-3"
            style={{ background: `${DUEL_COLORS[k]}1f`, boxShadow: winner === p ? `0 0 0 2px ${DUEL_COLORS[k]}` : undefined }}
          >
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: DUEL_COLORS[k] }} />
              <span className="truncate text-lg font-black">{p.name}</span>
              {winner === p && <span>👑</span>}
            </div>
            <div className="mt-1 font-mono text-3xl font-black tabular-nums">{p.score.toLocaleString("fr-FR")}</div>
            <div className="mt-2 grid grid-cols-3 gap-1 text-center text-xs">
              <div>
                <div className="text-white/50">Justesse</div>
                <div className="text-base font-black">{Math.round(p.accuracy)} %</div>
              </div>
              <div>
                <div className="text-white/50">Parfait</div>
                <div className="text-base font-black text-gold">{p.perfect}</div>
              </div>
              <div>
                <div className="text-white/50">Raté</div>
                <div className="text-base font-black text-rose-300">{p.miss}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 text-sm text-white/55">
        {w < 0 ? "Impossible de vous départager : une revanche s'impose !" : `Écart : ${gap.toLocaleString("fr-FR")} points. Revanche ? Inversez vos noms pour échanger les lignes.`}
      </div>
    </div>
  );
}

/** Comparaison avec la partie précédente sur la même chanson. */
function ProgressLine({ previous, now }: { previous: number; now: number }) {
  const d = now - previous;
  return (
    <div className="mt-0.5 text-sm text-white/55">
      Partie précédente : {previous.toLocaleString("fr-FR")}{" "}
      <span className={d >= 0 ? "font-bold text-emerald-300" : "font-bold text-rose-300"}>
        {d >= 0 ? "▲ +" : "▼ "}
        {d.toLocaleString("fr-FR")}
      </span>
    </div>
  );
}

function ProfilePanel({ profile, previous }: { profile: VocalProfile; previous?: number[] }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] p-4">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <div className="text-xs font-bold uppercase tracking-[0.3em] text-cyan-300/80">Profil vocal</div>
        {profile.voiceType && (
          <div className="rounded-full bg-cyan-400/15 px-3 py-0.5 text-sm font-semibold text-cyan-100">
            Voix : {profile.voiceType} <span className="font-normal text-cyan-100/60">(estimation)</span>
          </div>
        )}
        {profile.range && (
          <div className="text-sm text-white/70">
            Tessiture chantée : <b>{noteName(profile.range[0], true)}</b> → <b>{noteName(profile.range[1], true)}</b>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <div className="shrink-0">
          <Radar axes={profile.axes} previous={previous?.length === profile.axes.length ? previous : undefined} />
          {previous?.length === profile.axes.length && <div className="-mt-1 text-center text-[11px] text-white/45">pointillés = ta partie précédente</div>}
        </div>
        <div className="min-w-[14rem] flex-1 space-y-2 text-sm">
          {profile.strength && (
            <div className="text-emerald-200">
              Point fort : <b>{profile.strength}</b>
              {profile.vibratoRate && <span className="text-white/60"> · vibrato détecté (~{profile.vibratoRate} Hz)</span>}
            </div>
          )}
          <div className="flex gap-4 text-xs text-white/55">
            <span>Justesse moyenne : {profile.biasCents > 0 ? "+" : ""}{profile.biasCents} ¢</span>
            <span>Attaques : {profile.timingMs > 0 ? "+" : ""}{profile.timingMs} ms</span>
          </div>
          <ul className="space-y-1.5">
            {profile.tips.map((t) => (
              <li key={t} className="rounded-lg bg-black/25 px-3 py-2 text-white/85">💡 {t}</li>
            ))}
            {!profile.tips.length && <li className="rounded-lg bg-black/25 px-3 py-2 text-white/85">🌟 Rien à redire : continue comme ça !</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Diagramme radar SVG (0..100 par axe). */
function Radar({ axes, previous }: { axes: VocalProfile["axes"]; previous?: number[] }) {
  const W = 290;
  const H = 230;
  const cx = W / 2;
  const c = H / 2;
  const R = 78;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i / axes.length) * Math.PI * 2;
    return [cx + Math.cos(a) * R * (v / 100), c + Math.sin(a) * R * (v / 100)];
  };
  const poly = axes.map((ax, i) => pt(i, Math.max(4, ax.value)).join(",")).join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="shrink-0">
      <defs>
        <linearGradient id="radarFill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f472d0" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      {[25, 50, 75, 100].map((v) => (
        <polygon key={v} points={axes.map((_, i) => pt(i, v).join(",")).join(" ")} fill="none" stroke="rgba(255,255,255,0.12)" />
      ))}
      {axes.map((_, i) => {
        const [x, y] = pt(i, 100);
        return <line key={i} x1={cx} y1={c} x2={x} y2={y} stroke="rgba(255,255,255,0.1)" />;
      })}
      <polygon points={poly} fill="url(#radarFill)" stroke="#fbcfe8" strokeWidth={1.5} />
      {previous && (
        <polygon
          points={previous.map((v, i) => pt(i, Math.max(4, v)).join(",")).join(" ")}
          fill="none"
          stroke="rgba(255,255,255,0.6)"
          strokeWidth={1.2}
          strokeDasharray="4 3"
        />
      )}
      {axes.map((ax, i) => {
        const [x, y] = pt(i, 122);
        const anchor = x < cx - 8 ? "end" : x > cx + 8 ? "start" : "middle";
        return (
          <g key={ax.key}>
            <text x={x} y={y - 4} textAnchor={anchor} fontSize="11" fill="rgba(255,255,255,0.75)">{ax.label}</text>
            <text x={x} y={y + 9} textAnchor={anchor} fontSize="11" fontWeight="800" fill="#ffffff">
              {ax.value}
              {previous && Math.round(ax.value - previous[i]) !== 0 && (
                <tspan fill={ax.value > previous[i] ? "#6ee7b7" : "#fda4af"} fontWeight="700">
                  {" "}
                  {ax.value > previous[i] ? "+" : ""}
                  {Math.round(ax.value - previous[i])}
                </tspan>
              )}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Plage de temps affichée par le graphique (de la première à la dernière note). */
function graphRange(song: Song): [number, number] {
  const notes = song.notes.filter(isSingable);
  if (!notes.length) return [0, 1];
  const last = notes[notes.length - 1];
  return [notes[0].start - 0.5, last.start + last.duration + 0.5];
}

/**
 * Réécoute de la prise enregistrée pendant la partie, synchronisée avec le
 * graphique : une tête de lecture le parcourt et un clic sur la courbe saute au passage.
 */
function useReplay(song: Song) {
  const take = useTake((s) => s.take);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState<number | null>(null);

  useEffect(() => {
    if (!take) return;
    const a = new Audio(take.url);
    a.preload = "auto";
    audio.current = a;
    let raf = 0;
    const tick = () => {
      setPos(a.currentTime + take.offset);
      raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPlaying(true);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    const onStop = () => {
      setPlaying(false);
      cancelAnimationFrame(raf);
    };
    const onEnd = () => {
      onStop();
      setPos(null);
    };
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onStop);
    a.addEventListener("ended", onEnd);
    return () => {
      cancelAnimationFrame(raf);
      a.pause();
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onStop);
      a.removeEventListener("ended", onEnd);
      audio.current = null;
      setPlaying(false);
      setPos(null);
    };
  }, [take]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      // Démarre au début du chant plutôt que pendant le décompte.
      if (pos === null && take) a.currentTime = Math.max(0, graphRange(song)[0] - take.offset - 1);
      void a.play();
      useTrophies.getState().unlock("sound-engineer");
    } else a.pause();
  };

  const seek = (songTime: number) => {
    const a = audio.current;
    if (!a || !take) return;
    a.currentTime = Math.max(0, songTime - take.offset - 0.4);
    void a.play();
  };

  const download = () => {
    if (!take) return;
    downloadBlob(`StageVoice - ${safeFileName(song.title, "prestation")}.${takeExtension(take.mime)}`, take.url);
  };

  return { take, playing, pos, toggle, seek, download };
}

/** Toute la chanson d'un coup d'œil : notes visées et voix chantée (ramenée à l'octave de la note). */
function PerformanceGraph({ song, result }: { song: Song; result: GameResult }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [t0, t1] = useMemo(() => graphRange(song), [song]);
  const replay = useReplay(song);
  const micMode = useGame((s) => s.settings.inputMode === "mic");
  const pending = useTake((s) => s.pending);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);
    const notes = song.notes.filter(isSingable);
    if (!notes.length) return;
    const mids = notes.map((n) => n.midi);
    const lo = Math.min(...mids) - 3;
    const hi = Math.max(...mids) + 3;
    const x = (t: number) => ((t - t0) / (t1 - t0)) * W;
    const y = (m: number) => H - 6 - ((m - lo) / (hi - lo)) * (H - 12);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    for (const n of notes) ctx.fillRect(x(n.start), y(n.midi) - 3, Math.max(1.5, x(n.start + n.duration) - x(n.start)), 6);
    let k = 0;
    let prev: { x: number; y: number; t: number } | null = null;
    for (const p of result.trace ?? []) {
      while (k < notes.length - 1 && notes[k].start + notes[k].duration < p.t) k++;
      const n = notes[k];
      if (!Number.isFinite(p.sung) || p.t < t0 || p.t > t1) {
        prev = null;
        continue;
      }
      const inNote = p.t >= n.start && p.t < n.start + n.duration;
      const m = p.sung + 12 * Math.round((n.midi - p.sung) / 12);
      const cents = Math.abs((m - n.midi) * 100);
      ctx.strokeStyle = !inNote ? "rgba(165,243,252,0.35)" : cents <= 25 ? "#ffd24a" : cents <= 50 ? "#4ade80" : cents <= 85 ? "#fde047" : "#f87171";
      const pt = { x: x(p.t), y: y(m), t: p.t };
      if (prev && p.t - prev.t < 0.25 && Math.abs(pt.y - prev.y) < 30) {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      } else {
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(pt.x - 1.5, pt.y - 1.5, 3, 3);
      }
      prev = pt;
    }
  }, [song, result, t0, t1]);

  const head = replay.pos !== null && replay.pos >= t0 && replay.pos <= t1 ? ((replay.pos - t0) / (t1 - t0)) * 100 : null;
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!replay.take) return;
    const r = e.currentTarget.getBoundingClientRect();
    replay.seek(t0 + ((e.clientX - r.left) / r.width) * (t1 - t0));
  };
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-white/50">
        <div className="flex items-center gap-3">
          <span className="font-bold uppercase tracking-[0.25em] text-white/60">Ta prestation</span>
          {replay.take ? (
            <>
              <button
                onClick={replay.toggle}
                className="rounded-full bg-gradient-to-r from-pink-500 to-cyan-400 px-3 py-1 text-xs font-bold text-white shadow-[0_0_14px_rgba(236,72,153,0.45)] transition hover:brightness-110"
              >
                {replay.playing ? "⏸ Pause" : "▶ Réécouter ma prestation"}
              </button>
              <button onClick={replay.download} className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white/80 hover:bg-white/10" title="Enregistrer la prise (musique + ta voix) sur l'ordinateur">
                ⬇ Télécharger
              </button>
              <span className="hidden text-white/40 xl:inline">clique sur la courbe pour réécouter un passage</span>
            </>
          ) : (
            <span className="text-white/35">{pending ? "Préparation de la réécoute…" : micMode ? "Réécoute indisponible sur cet appareil." : "Chante au micro pour pouvoir réécouter ta prestation ici."}</span>
          )}
        </div>
        <span>
          <span className="text-gold">■</span> parfait <span className="text-emerald-400">■</span> juste <span className="text-yellow-300">■</span> acceptable{" "}
          <span className="text-red-400">■</span> faux · barres grises = notes visées
        </span>
      </div>
      <div className={`relative ${replay.take ? "cursor-pointer" : ""}`} onClick={onClick}>
        <canvas ref={ref} className="block h-28 w-full rounded-xl bg-black/30" />
        {head !== null && (
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_10px_#fff]" style={{ left: `${head}%` }} />
        )}
      </div>
    </div>
  );
}
