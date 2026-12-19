# StageVoice 🎤

Jeu de karaoké 3D pour ordinateur : choisissez un artiste et une chanson, chantez dans votre micro en suivant les paroles et la barre de justesse. Votre performance pilote en temps réel les lumières, l'aura du personnage et la taille du public.

**Stack** : Electron · Vite · React 19 · TypeScript · Three.js (@react-three/fiber + drei) · Tailwind CSS v4 · Web Audio API (détection de hauteur YIN) · zustand.

## Lancer le jeu

Prérequis : **Node.js 20+** (testé avec Node 22 et 26). Sous Windows, si PowerShell bloque `npm`, utilisez `npm.cmd` (ex. `npm.cmd install`).

```bash
npm install          # installe les dépendances
npm run dev          # lance Vite + la fenêtre Electron (rechargement à chaud)
```

Au premier lancement, Electron télécharge son binaire automatiquement.

Autres commandes :

| Commande | Rôle |
| --- | --- |
| `npm run web` | Version navigateur seule sur http://localhost:5173 (Chrome/Edge conseillés) |
| `npm run typecheck` | Vérification des types (`tsc --noEmit`, renderer + Electron) |
| `npm test` | Tests unitaires (comparateur modulo 12, YIN, scoring, parsers, chansons) |
| `npm run build` | Typecheck + build Vite (`dist/`) + compilation Electron (`dist-electron/`) |
| `npm start` | Lance l'app Electron sur le build de production |
| `npm run dist` | Construit l'exécutable dans `release/` (Windows `.exe` NSIS, macOS `.dmg`, Linux `.AppImage`, selon l'OS courant) |

> Astuce : jouez **au casque**, sinon le micro entend la musique.

## Comment jouer

1. **Jouer** → choisir un des 5 artistes (← → puis Entrée).
2. Choisir une chanson (↑ ↓). La première fois en mode micro, la **calibration** s'ouvre : périphérique, gain, seuil de bruit (bouton « Mesurer le bruit » : restez silencieux 2 s).
3. Chantez ! **Échap** = pause, **F2** = panneau du mode sans micro.

### Mode sans micro (debug)

Dans le menu principal, choisissez « Sans micro (debug) », ou ouvrez le panneau avec **F2** en jeu :

- **Clavier piano** : `A W S E D F T G Y H U J` = Do … Si (en AZERTY : `Q Z S E D F T G Y H U J`), `↑ ↓` = octave. Une touche tenue prend le dessus sur le micro.
- **Chant auto** : la voix simulée suit la mélodie avec une imprécision réglable (en cents).
- **Désaccord forcé** : décale la voix simulée pour tester les seuils (ex. +110 ¢ = tout faux).

## Règles de score

- Comparaison **modulo 12** : Do3, Do4 et Do5 sont tous justes pour une cible Do4. L'écart est mesuré en cents sur le cercle des 12 demi-tons.
- Paliers : **Parfait** ≤ 25 ¢ (100 %), **Juste** ≤ 50 ¢ (70 %), **Acceptable** ≤ 85 ¢ (30 %), **Faux** > 85 ¢ (0 %, la hype baisse).
- Chaque note vaut une part de 10 000 points proportionnelle à sa durée. Le verdict d'une note = qualité moyenne pendant le chant × part de la note effectivement chantée (85 % suffisent).
- **Tolérance de rythme et latence** : une voix jusqu'à 60 ms en avance ou 150 ms en retard compte pour la bonne note, et le retard du micro et de la sortie audio est compensé automatiquement. Si des notes chantées justes sont comptées ratées (casque Bluetooth…), augmentez « Compensation de latence » dans le menu ou dans la pause.
- **Combo** : +1 par note Parfaite ou Juste, conservé sur Acceptable, remis à 0 sur Faux. Multiplicateur **x2** dès 8 notes, **x4** dès 16. Notes dorées : points doublés.
- **Précision** (0–100 %) = points de base sans bonus → rang S (≥ 90), A (≥ 75), B (≥ 60), C (≥ 40), D.
- **Silences** : se taire pendant une pause n'est jamais pénalisé. Une respiration propre (silencieuse) donne un petit bonus ; du bruit pendant une pause n'enlève rien.
- **Jauge de hype** (0–100 %) : pilote le remplissage du public (10 % → 100 %), son agitation (sauts, bras levés, téléphones), l'intensité des projecteurs et l'aura.

## Importer vos chansons

Sélection de la chanson → **Importer…** :

- **Partition** : JSON StageVoice (bouton « Télécharger un modèle JSON ») ou **UltraStar `.txt`** (`#TITLE`, `#ARTIST`, `#BPM`, `#GAP`, `#MP3`, `#RELATIVE`, notes `:` `*` `F` `R` `G`, sauts de ligne `-`).
- **Audio** facultatif : `.mp3`, `.wav`, `.ogg`. Sans audio, la voix guide joue la mélodie.

Format JSON :

```json
{
  "id": "demo-pop-01",
  "title": "Lumière de Minuit",
  "artist": "Synth Demo",
  "bpm": 110,
  "audioFile": "optional_path.mp3",
  "difficulty": "easy",
  "gap": 0,
  "notes": [
    { "start": 1.0, "duration": 0.6, "midi": 60, "lyric": "Ce", "type": "normal" },
    { "start": 1.6, "duration": 0.4, "midi": 62, "lyric": "soir", "type": "normal" },
    { "start": 2.0, "duration": 1.0, "midi": -1, "lyric": "", "type": "rest" }
  ]
}
```

`type` : `normal`, `golden` (points doublés), `freestyle` (seule la voix compte, pas la hauteur), `rest`. Une syllabe qui commence par `~` se colle à la précédente (`"Lu"`, `"~miè"`, `"~re"` → « Lumière »). `"newLine": true` force un retour à la ligne des paroles. `gap` (s) décale toutes les notes.

Dans l'app de bureau, les chansons importées, leur audio et les meilleurs scores sont enregistrés en JSON dans le dossier de données de l'app (`%APPDATA%/StageVoice/stagevoice-data` sous Windows, `~/Library/Application Support/StageVoice/stagevoice-data` sous macOS, `~/.config/StageVoice/stagevoice-data` sous Linux). En version navigateur, ils vont dans le `localStorage` et l'audio importé n'est gardé que pendant la session.

## Architecture

```
electron/        main.ts (fenêtre, permission micro, IPC fichiers JSON/audio), preload.ts
src/audio/       context.ts, mic.ts (getUserMedia + noise gate + médiane), yin.ts (YIN),
                 pitchMath.ts (MIDI, cents modulo 12, paliers), debugVoice.ts (clavier / auto),
                 synth.ts (synthé de démo : pad, basse, batterie, voix guide), player.ts (horloge audio, foule)
src/game/        session.ts (boucle 60 Hz), scoring.ts (score, combo, hype, respirations),
                 store.ts (écrans menu → artist → song → calibration → playing → results),
                 live.ts (état temps réel partagé), artists.ts, persist.ts, devices.ts
src/scene/       GameCanvas, Stage (mur LED shader), StageLights (faisceaux volumétriques),
                 Artist (5 personnages procéduraux animés), Crowd (InstancedMesh), Aura, CameraRig
src/data/        types.ts (schéma), songs.ts (3 chansons de démo), parsers.ts (JSON + UltraStar), lyrics.ts
src/ui/          MainMenu, ArtistSelect, SongSelect (+ import), Calibration, PlayScreen (HUD),
                 PitchBar (barre verticale de justesse), Lyrics (karaoké), Results
tests/           tests Vitest
```

Choix techniques :

- **Horloge = AudioContext** : la position dans la chanson vient de `audioContext.currentTime`, la seule horloge alignée sur le son. La pause suspend le contexte audio.
- **Détection de hauteur** : YIN sur une fenêtre de 2048 échantillons, lue à chaque image (~60 Hz) depuis un `AnalyserNode`. Les traitements du navigateur (annulation d'écho, réduction de bruit, gain auto) sont désactivés car ils déforment la hauteur. Un filtre médian tolérant aux octaves supprime les sauts isolés.
- **État temps réel hors React** : `live.ts` est un objet mutable lu par la scène (`useFrame`) et le HUD, pour ne pas re-rendre l'arbre React à 60 Hz.
- **Zéro fichier externe** : personnages, textures, musiques et sons de foule sont générés par le code.

## Chansons de démo (paroles et mélodies originales)

| Titre | Style | Tempo | Difficulté |
| --- | --- | --- | --- |
| Lumière de Minuit | Pop | 100 BPM | Facile |
| Route de Poussière | Folk | 120 BPM | Moyen |
| Néon Cascade | Électro | 128 BPM | Difficile |

## Sécurité et licence

Voir [SECURITY.md](SECURITY.md) pour les mesures de sécurité et la façon de signaler une vulnérabilité. Code sous licence [MIT](LICENSE).

Les chansons de démo (paroles et mélodies) sont originales. N'ajoutez pas au dépôt de fichiers audio ou de paroles protégés par le droit d'auteur : le `.gitignore` exclut les `.mp3` et `.ogg`.
