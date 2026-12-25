import { useEffect, useRef, useState } from "react";
import { parseSongJson, parseUltraStar } from "../data/parsers";
import { DEMO_SONGS } from "../data/songs";
import { songDuration, type Song } from "../data/types";
import { challengeFor, dayKey } from "../game/daily";
import { DUEL_COLORS } from "../game/duel";
import { WARMUP_ID } from "../game/warmup";
import { storeAudio } from "../game/persist";
import { allSongs, useGame } from "../game/store";
import { openSongInStudio } from "./studio/Studio";
import { Button, DIFFICULTY_COLOR, DIFFICULTY_LABEL, Panel, ScreenTitle, formatTime } from "./common";

/** Duel à deux au même micro : une ligne de paroles chacun son tour. */
function DuelSetup({
  enabled,
  names,
  onToggle,
  onNames,
}: {
  enabled: boolean;
  names: [string, string];
  onToggle: (v: boolean) => void;
  onNames: (n: [string, string]) => void;
}) {
  return (
    <div className={`mt-4 rounded-xl border px-3 py-2 ${enabled ? "border-fuchsia-400/50 bg-fuchsia-500/10" : "border-white/10 bg-white/5"}`}>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        ⚔️ Duel à deux <span className="font-normal text-white/55">(une ligne chacun son tour, au même micro)</span>
      </label>
      {enabled && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[0, 1].map((k) => (
            <input
              key={k}
              aria-label={`Nom du joueur ${k + 1}`}
              className="rounded-lg border bg-black/40 px-2 py-1 text-sm outline-none"
              style={{ borderColor: DUEL_COLORS[k] }}
              maxLength={16}
              value={names[k]}
              onChange={(e) => {
                const n: [string, string] = [names[0], names[1]];
                n[k] = e.target.value;
                onNames(n);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function SongSelect() {
  const state = useGame();
  const songs = allSongs(state);
  // L'échauffement se recale sur la dernière tessiture mesurée.
  useEffect(() => useGame.getState().refreshWarmup(), []);
  const { songId, setSong, go, bestScores, settings, startRun, openCalibration, removeSong, updateSettings } = state;
  const [importOpen, setImportOpen] = useState(false);
  const [studioMsg, setStudioMsg] = useState<string | null>(null);
  const selected = songs.find((s) => s.id === songId) ?? songs[0];

  const editInStudio = async (song: Song) => {
    try {
      await openSongInStudio(song, (p) => setStudioMsg(`${p.label}… ${Math.round(p.p * 100)} %`));
      setStudioMsg(null);
      go("studio");
    } catch (e) {
      setStudioMsg((e as Error).message);
    }
  };

  const play = () => {
    if (settings.inputMode === "mic" && !settings.calibrated) openCalibration("song");
    else startRun();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (importOpen || (e.target as HTMLElement | null)?.tagName === "INPUT") return;
      const list = allSongs(useGame.getState());
      const i = list.findIndex((s) => s.id === useGame.getState().songId);
      if (e.key === "ArrowDown") setSong(list[(i + 1) % list.length].id);
      if (e.key === "ArrowUp") setSong(list[(i + list.length - 1) % list.length].id);
      if (e.key === "Escape") go("artist");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [importOpen, setSong, go]);

  return (
    <div className="flex h-full items-stretch justify-end gap-6 p-10">
      <div className="pointer-events-auto flex w-[30rem] flex-col">
        <ScreenTitle kicker="Étape 2 / 2" title="Choisissez la chanson" />
        <div className="flex-1 space-y-2 overflow-y-auto pr-1">
          {songs.map((s) => (
            <SongCard
              key={s.id}
              song={s}
              selected={s.id === selected.id}
              best={bestScores[s.id]?.score}
              onClick={() => setSong(s.id)}
              onDelete={s.builtin ? undefined : () => void removeSong(s.id)}
              onEdit={s.builtin || !s.audioFile ? undefined : () => void editInStudio(s)}
            />
          ))}
        </div>
        <DuelSetup
          enabled={settings.duel}
          names={settings.duelNames}
          onToggle={(duel) => updateSettings({ duel })}
          onNames={(duelNames) => updateSettings({ duelNames })}
        />
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="ghost" onClick={() => go("artist")}>← Artiste</Button>
          <Button variant="ghost" onClick={() => setImportOpen(true)}>Importer…</Button>
          <Button variant="ghost" onClick={() => go("studio")}>✦ Créer depuis un MP3</Button>
          <Button className="flex-1" onClick={play}>Chanter « {selected.title} »</Button>
        </div>
        {settings.inputMode === "debug" && <p className="mt-2 text-xs text-amber-200/80">Mode sans micro actif (clavier / chant auto).</p>}
        {studioMsg && <p className="mt-2 text-xs text-cyan-200/90">{studioMsg}</p>}
      </div>
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function SongCard({
  song, selected, best, onClick, onDelete, onEdit,
}: { song: Song; selected: boolean; best?: number; onClick: () => void; onDelete?: () => void; onEdit?: () => void }) {
  const daily = challengeFor(dayKey());
  const ref = useRef<HTMLDivElement>(null);
  // La chanson choisie (défi du jour, chanson du studio…) reste visible dans la liste.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <div
      ref={ref}
      onClick={onClick}
      className={`glass cursor-pointer rounded-xl px-4 py-3 transition ${selected ? "ring-2 ring-fuchsia-400 shadow-[0_0_24px_rgba(255,79,216,0.35)]" : "opacity-80 hover:opacity-100"}`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-lg font-bold">{song.title}</div>
          <div className="truncate text-sm text-white/60">{song.artist}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {daily.songId === song.id && (
            <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-bold text-amber-200" title={`Objectif du jour : ${daily.text}`}>
              🎯 Défi du jour
            </span>
          )}
          <div className={`text-sm font-semibold ${DIFFICULTY_COLOR[song.difficulty]}`}>{DIFFICULTY_LABEL[song.difficulty]}</div>
        </div>
      </div>
      <div className="mt-1 flex items-center gap-4 text-xs text-white/50">
        <span>{Math.round(song.bpm)} BPM</span>
        <span>{formatTime(songDuration(song))}</span>
        <span>{song.id === WARMUP_ID ? "🎵 Exercices de voix" : song.builtin ? "Synthé intégré" : song.studio ? "✦ Créée au studio" : song.audioFile ? "Audio importé" : "Voix guide seule"}</span>
        <span className="ml-auto text-gold">{best !== undefined ? `Record ${best.toLocaleString("fr-FR")}` : "Pas encore de record"}</span>
        {onEdit && (
          <button
            className="text-cyan-300/80 hover:text-cyan-200"
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
          >
            Studio
          </button>
        )}
        {onDelete && (
          <button
            className="text-red-300/70 hover:text-red-300"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
          >
            Supprimer
          </button>
        )}
      </div>
    </div>
  );
}

const AUDIO_EXT = /\.(mp3|wav|ogg)$/i;

function ImportDialog({ onClose }: { onClose: () => void }) {
  const addSong = useGame((s) => s.addSong);
  const [chart, setChart] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const chartInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);

  const onChart = async (f: File | null) => {
    setChart(f);
    setError(null);
    setHint(null);
    if (f && /\.txt$/i.test(f.name)) {
      try {
        setHint(parseUltraStar(await f.text()).audioHint ?? null);
      } catch {
        /* l'erreur sera affichée à l'import */
      }
    }
  };

  const doImport = async () => {
    if (!chart) return;
    setBusy(true);
    setError(null);
    try {
      const text = await chart.text();
      const song: Song = /\.txt$/i.test(chart.name) ? parseUltraStar(text).song : parseSongJson(text);
      if (song.gap) {
        song.notes = song.notes.map((n) => ({ ...n, start: n.start + song.gap! }));
        delete song.gap;
      }
      song.builtin = false;
      if (audio) {
        const ext = audio.name.match(AUDIO_EXT)?.[1]?.toLowerCase() ?? "mp3";
        song.audioFile = await storeAudio(`${song.id}.${ext}`, await audio.arrayBuffer());
      } else {
        delete song.audioFile;
      }
      await addSong(song);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const demo = DEMO_SONGS[0];
    const template = {
      id: "ma-chanson-01",
      title: "Ma chanson",
      artist: "Moi",
      bpm: demo.bpm,
      difficulty: "easy",
      audioFile: "ma_chanson.mp3",
      notes: demo.notes.slice(0, 12).map(({ start, duration, midi, lyric, type }) => ({ start, duration, midi, lyric, type })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(template, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "stagevoice-modele.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-black/60">
      <Panel className="w-[34rem] space-y-4">
        <ScreenTitle kicker="Bibliothèque" title="Importer une chanson" />
        <p className="text-sm text-white/70">
          Partition : fichier <b>JSON StageVoice</b> ou <b>UltraStar (.txt)</b>. Audio facultatif (.mp3, .wav, .ogg) : sans audio, seule la voix guide joue la mélodie.
        </p>
        <div className="space-y-3">
          <FilePick label="Partition (.json / .txt)" file={chart} onPick={() => chartInput.current?.click()} />
          <FilePick label="Audio (.mp3 / .wav / .ogg)" file={audio} onPick={() => audioInput.current?.click()} />
          {hint && !audio && <p className="text-xs text-amber-200">Le fichier UltraStar attend l'audio « {hint} ».</p>}
          <input ref={chartInput} type="file" accept=".json,.txt" className="hidden" onChange={(e) => void onChart(e.target.files?.[0] ?? null)} />
          <input ref={audioInput} type="file" accept=".mp3,.wav,.ogg,audio/*" className="hidden" onChange={(e) => setAudio(e.target.files?.[0] ?? null)} />
        </div>
        {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">{error}</p>}
        <div className="flex items-center gap-3">
          <button className="text-sm text-cyan-300 underline-offset-2 hover:underline" onClick={downloadTemplate}>
            Télécharger un modèle JSON
          </button>
          <div className="flex-1" />
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button disabled={!chart || busy} onClick={() => void doImport()}>{busy ? "Import…" : "Importer"}</Button>
        </div>
      </Panel>
    </div>
  );
}

function FilePick({ label, file, onPick }: { label: string; file: File | null; onPick: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-xs text-white/50">{label}</div>
        <div className="truncate text-sm">{file ? file.name : "Aucun fichier"}</div>
      </div>
      <Button variant="ghost" className="!px-3 !py-1.5 text-sm" onClick={onPick}>Parcourir</Button>
    </div>
  );
}
