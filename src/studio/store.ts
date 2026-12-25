import { create } from "zustand";
import type { NoteType } from "../data/types";
import type { LyricNote } from "../transcribe/align";

/** Note éditable du studio (identifiant stable pour la sélection). */
export interface StudioNote extends LyricNote {
  id: number;
}

export interface StudioMeta {
  title: string;
  artist: string;
  bpm: number;
  beatOffset: number;
  keyName: string;
  tuningCents: number;
}

export interface StudioSource {
  name: string;
  ext: string;
  bytes: ArrayBuffer;
  /** URL d'objet (blob:) pour la lecture dans l'éditeur. */
  url: string;
}

export interface StudioContour {
  fps: number;
  midi: Float32Array;
  raw: Float32Array;
}

let nextId = 1;
export const withIds = (notes: LyricNote[]): StudioNote[] => notes.map((n) => ({ ...n, id: nextId++ }));
const sortNotes = (notes: StudioNote[]) => [...notes].sort((a, b) => a.start - b.start);
const HISTORY = 100;

interface StudioStore {
  source: StudioSource | null;
  meta: StudioMeta;
  contour: StudioContour | null;
  duration: number;
  notes: StudioNote[];
  selected: number[];
  past: StudioNote[][];
  future: StudioNote[][];
  lyrics: string;
  /** Chanson de la bibliothèque en cours de modification (sinon nouvelle chanson). */
  editingSongId: string | null;
  /** Message affiché à l'ouverture de l'éditeur (ex. paroles .lrc recalées). */
  intro: string | null;
  snap: boolean;
  dirty: boolean;

  open(p: { source: StudioSource; meta: StudioMeta; contour: StudioContour | null; duration: number; notes: LyricNote[]; lyrics: string; editingSongId?: string | null; intro?: string | null }): void;
  close(): void;
  setMeta(p: Partial<StudioMeta>): void;
  setLyrics(text: string): void;
  setSnap(v: boolean): void;
  /** Remplace les notes en enregistrant l'état précédent (annulable). */
  commit(notes: StudioNote[], selected?: number[]): void;
  /** Mémorise l'état avant un glisser-déposer ; `live` modifie ensuite sans historique. */
  beginEdit(): void;
  live(notes: StudioNote[]): void;
  select(ids: number[]): void;
  undo(): void;
  redo(): void;
  // Opérations sur la sélection
  removeSelected(): void;
  transpose(semitones: number): void;
  nudge(seconds: number): void;
  setType(type: NoteType): void;
  toggleNewLine(): void;
  splitAt(time: number | null): void;
  mergeNext(): void;
  addNote(start: number, midi: number, duration: number): void;
  updateNote(id: number, patch: Partial<StudioNote>): void;
}

const EMPTY_META: StudioMeta = { title: "", artist: "", bpm: 120, beatOffset: 0, keyName: "", tuningCents: 0 };

export const useStudio = create<StudioStore>((set, get) => {
  const pushHistory = () => {
    const { notes, past } = get();
    set({ past: [...past.slice(-HISTORY + 1), notes], future: [], dirty: true });
  };
  const mapSelected = (fn: (n: StudioNote) => StudioNote) => {
    const sel = new Set(get().selected);
    if (!sel.size) return;
    pushHistory();
    set({ notes: sortNotes(get().notes.map((n) => (sel.has(n.id) ? fn(n) : n))) });
  };
  return {
    source: null,
    meta: EMPTY_META,
    contour: null,
    duration: 0,
    notes: [],
    selected: [],
    past: [],
    future: [],
    lyrics: "",
    editingSongId: null,
    intro: null,
    snap: true,
    dirty: false,

    open: (p) => {
      const prev = get().source;
      if (prev && prev.url !== p.source.url) URL.revokeObjectURL(prev.url);
      set({
        source: p.source,
        meta: p.meta,
        contour: p.contour,
        duration: p.duration,
        notes: sortNotes(withIds(p.notes)),
        selected: [],
        past: [],
        future: [],
        lyrics: p.lyrics,
        editingSongId: p.editingSongId ?? null,
        intro: p.intro ?? null,
        dirty: !p.editingSongId,
      });
    },
    close: () => {
      const prev = get().source;
      if (prev) URL.revokeObjectURL(prev.url);
      set({ source: null, notes: [], selected: [], past: [], future: [], contour: null, editingSongId: null, dirty: false });
    },
    setMeta: (p) => set({ meta: { ...get().meta, ...p }, dirty: true }),
    setLyrics: (lyrics) => set({ lyrics }),
    setSnap: (snap) => set({ snap }),
    commit: (notes, selected) => {
      pushHistory();
      set({ notes: sortNotes(notes), ...(selected ? { selected } : {}) });
    },
    beginEdit: () => pushHistory(),
    live: (notes) => set({ notes: sortNotes(notes) }),
    select: (selected) => set({ selected }),
    undo: () => {
      const { past, notes, future } = get();
      if (!past.length) return;
      set({ notes: past[past.length - 1], past: past.slice(0, -1), future: [notes, ...future] });
    },
    redo: () => {
      const { past, notes, future } = get();
      if (!future.length) return;
      set({ notes: future[0], future: future.slice(1), past: [...past, notes] });
    },
    removeSelected: () => {
      const sel = new Set(get().selected);
      if (!sel.size) return;
      pushHistory();
      set({ notes: get().notes.filter((n) => !sel.has(n.id)), selected: [] });
    },
    transpose: (d) => mapSelected((n) => ({ ...n, midi: Math.max(24, Math.min(96, n.midi + d)), pitch: n.pitch + d })),
    nudge: (dt) => mapSelected((n) => ({ ...n, start: Math.max(0, n.start + dt), end: Math.max(0, n.start + dt) + (n.end - n.start) })),
    setType: (type) => {
      const sel = get().notes.filter((n) => get().selected.includes(n.id));
      const all = sel.length > 0 && sel.every((n) => (n.type ?? "normal") === type);
      mapSelected((n) => ({ ...n, type: all ? "normal" : type }));
    },
    toggleNewLine: () => mapSelected((n) => ({ ...n, newLine: !n.newLine })),
    splitAt: (time) => {
      const { notes, selected } = get();
      const target = notes.find((n) => selected.includes(n.id) && (time === null || (time > n.start + 0.03 && time < n.end - 0.03)));
      if (!target) return;
      const at = time ?? (target.start + target.end) / 2;
      pushHistory();
      const a: StudioNote = { ...target, end: at };
      const b: StudioNote = { ...target, id: nextId++, start: at, lyric: "~", split: true, newLine: false };
      set({ notes: sortNotes(notes.flatMap((n) => (n.id === target.id ? [a, b] : [n]))), selected: [b.id] });
    },
    mergeNext: () => {
      const { notes, selected } = get();
      const i = notes.findIndex((n) => selected.includes(n.id));
      if (i < 0 || i + 1 >= notes.length) return;
      pushHistory();
      const a = notes[i];
      const b = notes[i + 1];
      const lyric = b.lyric === "~" || b.lyric === "♪" ? a.lyric : a.lyric + b.lyric.replace(/^~/, "");
      const merged: StudioNote = { ...a, end: Math.max(a.end, b.end), lyric };
      set({ notes: notes.filter((n) => n.id !== b.id).map((n) => (n.id === a.id ? merged : n)), selected: [a.id] });
    },
    addNote: (start, midi, duration) => {
      pushHistory();
      const n: StudioNote = { id: nextId++, start, end: start + duration, midi, pitch: midi, conf: 1, lyric: "♪" };
      set({ notes: sortNotes([...get().notes, n]), selected: [n.id] });
    },
    updateNote: (id, patch) => {
      pushHistory();
      set({ notes: sortNotes(get().notes.map((n) => (n.id === id ? { ...n, ...patch } : n))) });
    },
  };
});

/** Note sous l'instant `t` (notes triées), ou null. */
export function noteAt(notes: StudioNote[], t: number): StudioNote | null {
  let lo = 0;
  let hi = notes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const n = notes[mid];
    if (t < n.start) hi = mid - 1;
    else if (t >= n.end) lo = mid + 1;
    else return n;
  }
  return null;
}
