import { useEffect, useState } from "react";
import { artistById } from "../game/artists";
import { allSongs, useGame } from "../game/store";
import { Button, Panel } from "./common";

const RANK_COLOR: Record<string, string> = { S: "#ffd24a", A: "#4ade80", B: "#38bdf8", C: "#c084fc", D: "#f87171" };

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
    <div className="rounded-xl bg-white/5 px-4 py-2">
      <div className="text-xs uppercase tracking-wider text-white/50">{label}</div>
      <div className="text-2xl font-black" style={color ? { color } : undefined}>{value}</div>
    </div>
  );

  return (
    <div className="flex h-full items-center justify-center">
      <Panel className="w-[40rem] space-y-5">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-300/80">Résultats · {artist.name}</div>
            <div className="text-3xl font-black">{song.title}</div>
            <div className="text-white/60">{song.artist}</div>
          </div>
          <div className="text-8xl font-black leading-none text-glow" style={{ color: RANK_COLOR[r.rank] }}>{r.rank}</div>
        </div>
        <div>
          <div className="font-mono text-6xl font-black tabular-nums">{shown.toLocaleString("fr-FR")}</div>
          {r.isBest ? (
            <div className="mt-1 font-bold text-gold">★ Nouveau record ! {r.previousBest !== null && <span className="font-normal text-white/60">(ancien : {r.previousBest.toLocaleString("fr-FR")})</span>}</div>
          ) : (
            <div className="mt-1 text-white/60">Record : {store.bestScores[r.songId]?.score.toLocaleString("fr-FR")}</div>
          )}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {stat("Précision", `${r.accuracy.toFixed(1)} %`)}
          {stat("Combo max", r.maxCombo)}
          {stat("Hype finale", `${Math.round(r.hype * 100)} %`)}
          {stat("Parfait", r.counts.perfect, "#ffd24a")}
          {stat("Juste", r.counts.good, "#4ade80")}
          {stat("Acceptable", r.counts.ok, "#fde047")}
          {stat("Raté", r.counts.miss, "#f87171")}
          {stat("Respirations propres", r.breaths, "#67e8f9")}
          {stat("Notes", r.totalNotes)}
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => store.go("menu")}>Menu</Button>
          <Button variant="ghost" onClick={() => store.go("song")}>Autre chanson</Button>
          <Button onClick={() => store.startRun()}>Rejouer</Button>
        </div>
      </Panel>
    </div>
  );
}
