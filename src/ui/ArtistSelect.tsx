import { useEffect } from "react";
import { ARTISTS, artistById } from "../game/artists";
import { useGame } from "../game/store";
import { Button, Panel, ScreenTitle } from "./common";

export function ArtistSelect() {
  const artistId = useGame((s) => s.artistId);
  const setArtist = useGame((s) => s.setArtist);
  const go = useGame((s) => s.go);
  const def = artistById(artistId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const i = ARTISTS.findIndex((a) => a.id === useGame.getState().artistId);
      if (e.key === "ArrowRight") setArtist(ARTISTS[(i + 1) % ARTISTS.length].id);
      if (e.key === "ArrowLeft") setArtist(ARTISTS[(i + ARTISTS.length - 1) % ARTISTS.length].id);
      if (e.key === "Enter") go("song");
      if (e.key === "Escape") go("menu");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setArtist, go]);

  return (
    <div className="flex h-full flex-col justify-between p-10">
      <div className="pointer-events-auto max-w-sm">
        <ScreenTitle kicker="Étape 1 / 2" title="Choisissez votre artiste" />
        <Panel>
          <div className="text-sm font-bold uppercase tracking-widest" style={{ color: def.light[0] }}>
            {def.genre}
          </div>
          <div className="text-4xl font-black">{def.name}</div>
          <p className="mt-2 text-white/75">{def.tagline}</p>
          <div className="mt-4 flex gap-2">
            {def.light.map((c) => (
              <span key={c} className="h-4 w-10 rounded-full" style={{ background: c, boxShadow: `0 0 14px ${c}` }} />
            ))}
          </div>
        </Panel>
      </div>
      <div className="pointer-events-auto flex items-end justify-between gap-6">
        <div className="flex gap-3">
          {ARTISTS.map((a) => (
            <button
              key={a.id}
              onClick={() => setArtist(a.id)}
              className={`glass w-36 rounded-xl px-4 py-3 text-left transition ${a.id === artistId ? "scale-105 ring-2" : "opacity-70 hover:opacity-100"}`}
              style={a.id === artistId ? { boxShadow: `0 0 24px ${a.light[0]}80`, borderColor: a.light[0] } : undefined}
            >
              <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: a.light[0] }}>
                {a.genre}
              </div>
              <div className="text-lg font-bold">{a.name}</div>
            </button>
          ))}
        </div>
        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => go("menu")}>Retour</Button>
          <Button onClick={() => go("song")}>Choisir la chanson →</Button>
        </div>
      </div>
    </div>
  );
}
