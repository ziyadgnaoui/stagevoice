export type ArtistId = "rock" | "pop" | "soul" | "electro" | "folk";

export interface ArtistDef {
  id: ArtistId;
  name: string;
  genre: string;
  tagline: string;
  /** Couleurs signature des projecteurs (primaire, secondaire). */
  light: [string, string];
  /** Couleur de l'aura quand le joueur chante parfaitement. */
  aura: string;
  skin: string;
  hair: string;
  outfit: string;
  accent: string;
}

export const ARTISTS: ArtistDef[] = [
  {
    id: "rock", name: "Riff", genre: "Rock", tagline: "Veste en cuir, guitare dans le dos, zéro compromis.",
    light: ["#ff3b1f", "#ff9a1f"], aura: "#ffb02e", skin: "#e8b48f", hair: "#1a1a1a", outfit: "#1c1c1f", accent: "#c0c0c8",
  },
  {
    id: "pop", name: "Nova", genre: "Pop", tagline: "Paillettes, micro sur pied et sourire XXL.",
    light: ["#ff4fd8", "#33e6ff"], aura: "#ff8af0", skin: "#f2c9a8", hair: "#f7d64a", outfit: "#e06cff", accent: "#7ff6ff",
  },
  {
    id: "soul", name: "Velvet", genre: "Soul / R&B", tagline: "Costume ajusté, voix de velours, aura dorée.",
    light: ["#ffcc33", "#9b4dff"], aura: "#ffd24a", skin: "#8d5a3b", hair: "#120b08", outfit: "#3b1d5e", accent: "#ffd700",
  },
  {
    id: "electro", name: "Pulse", genre: "Électro", tagline: "Visière néon et basses qui font vibrer la salle.",
    light: ["#2f6bff", "#ff2fd1"], aura: "#4ff0ff", skin: "#d9a07c", hair: "#e8e8ff", outfit: "#101228", accent: "#00f0ff",
  },
  {
    id: "folk", name: "Sienna", genre: "Acoustique / Folk", tagline: "Chapeau, écharpe et chaleur d'un feu de camp.",
    light: ["#ffb347", "#ff7a2f"], aura: "#ffc070", skin: "#efc19c", hair: "#7a3e1c", outfit: "#5c6b3a", accent: "#c8402a",
  },
];

export const artistById = (id: ArtistId): ArtistDef => ARTISTS.find((a) => a.id === id) ?? ARTISTS[0];
