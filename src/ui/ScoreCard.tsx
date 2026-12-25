import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Song } from "../data/types";
import { artistById } from "../game/artists";
import { trophyById } from "../game/progress";
import type { GameResult } from "../game/store";
import { Button } from "./common";
import { downloadBlob, safeFileName } from "./download";
import { renderScoreCard, sceneSnapshot } from "./cardRender";

/** Bouton « Carte de concert » des résultats : aperçu de l'image puis téléchargement. */
export function ScoreCardButton({ song, result }: { song: Song; result: GameResult }) {
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setCard(null);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      URL.revokeObjectURL(card.url);
    };
  }, [card]);

  const open = async () => {
    setBusy(true);
    setError("");
    try {
      const blob = await renderScoreCard({
        songTitle: song.title,
        songArtist: song.artist,
        artist: artistById(result.artistId),
        score: result.score,
        rank: result.rank,
        accuracy: result.accuracy,
        maxCombo: result.maxCombo,
        counts: result.counts,
        isBest: result.isBest,
        profile: result.profile,
        trophies: (result.newTrophies ?? []).flatMap((id) => {
          const t = trophyById(id);
          return t ? [{ icon: t.icon, title: t.title }] : [];
        }),
        date: new Date(),
        ...(result.duel ? { duel: result.duel, profile: undefined } : {}),
        ...sceneSnapshot(),
      });
      setCard({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setError(`Carte impossible à créer : ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="ghost" onClick={open} disabled={busy}>
        {busy ? "Création…" : "📸 Carte de concert"}
      </Button>
      {error && <span className="self-center text-sm text-rose-300">{error}</span>}
      {card &&
        createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          role="dialog"
          aria-label="Carte de concert"
          onClick={() => setCard(null)}
        >
          <div className="flex max-h-full flex-col items-center gap-4" onClick={(e) => e.stopPropagation()}>
            <img src={card.url} alt="Carte de concert" className="max-h-[calc(100vh-8rem)] rounded-2xl shadow-[0_0_60px_rgba(255,79,216,0.35)]" />
            <div className="flex gap-3">
              <Button onClick={() => downloadBlob(`StageVoice - ${safeFileName(song.title, "chanson")} - carte.png`, card.blob)}>
                ⬇ Télécharger la carte
              </Button>
              <Button variant="ghost" onClick={() => setCard(null)}>Fermer</Button>
            </div>
            <div className="text-xs text-white/50">Une image à partager : ta scène, ton score et ton profil vocal.</div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
