# StageVoice 🎤

Jeu de karaoké 3D pour ordinateur : choisissez un artiste et une chanson, chantez dans votre micro en suivant les paroles, la piste de notes et la barre de justesse. Votre performance pilote en temps réel les lumières, l'aura du personnage, les flammes, les lasers et la taille du public.

**Ce qui le rend unique :**

- 🎼 **Studio de création** : donnez-lui un MP3, il écrit la partition jouable (notes, tempo, tonalité, paroles calées sur la voix), que vous pouvez corriger dans un éditeur piano-roll puis exporter en UltraStar. Un **mode Rap** juge le *flow* (le placement des syllabes) plutôt que la hauteur. Tout est calculé sur votre ordinateur.
- 🧬 **Profil vocal** à la fin de chaque chanson : radar de six qualités, tessiture, type de voix estimé et conseils personnalisés. Pendant la chanson, un **coach vocal** donne de courts conseils en direct, et un **échauffement d'une minute** se cale sur votre tessiture.
- 🎧 **Réécoute** : votre prestation (musique + voix avec un léger effet studio) est enregistrée pendant la partie ; réécoutez-la en suivant la courbe de votre voix, ou téléchargez-la.
- 📸 **Carte de concert** : une image à partager avec une photo de votre scène 3D, votre score, votre rang et votre profil vocal.
- ⏱️ **Test de latence automatique** : quelques clics suffisent pour caler parfaitement la voix sur la musique, même avec un casque Bluetooth.
- 🏟️ **Le public chante avec vous** : quand la salle est chaude, la foule reprend le refrain (chœur synthétique qui suit la mélodie).
- ⚔️ **Duel à deux** au même micro : une ligne de paroles chacun son tour, scores séparés, vainqueur couronné.
- 🎯 **Défi du jour** : chaque jour une chanson et un objectif (précision, combo, notes parfaites ou respirations), à réussir pour faire grimper sa série de jours.
- 🏆 **Progression et trophées** : chaque partie est comparée à la précédente (score et radar), et 16 trophées récompensent la justesse, le souffle, les combos… et la découverte du Studio.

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
| `npm test` | Tests unitaires (comparateur modulo 12, YIN, scoring, parsers, transcription, profil vocal, latence) |
| `npm run test:e2e` | Tests de bout en bout : le jeu piloté dans Chrome avec un micro simulé (voir [Tests](#tests)) |
| `npm run build` | Typecheck + build Vite (`dist/`) + compilation Electron (`dist-electron/`) |
| `npm start` | Lance l'app Electron sur le build de production |
| `npm run dist` | Construit l'exécutable dans `release/` (Windows `.exe` NSIS, macOS `.dmg`, Linux `.AppImage`, selon l'OS courant) |

> Astuce : jouez **au casque**, sinon le micro entend la musique.

## Comment jouer

1. **Jouer** → choisir un des 5 artistes (← → puis Entrée).
2. Choisir une chanson (↑ ↓). La première fois en mode micro, la **calibration** s'ouvre : périphérique, gain, seuil de bruit (bouton « Mesurer le bruit » : restez silencieux 2 s) et **synchronisation** (bouton « Mesurer la latence », voir plus bas).
3. Chantez ! La **piste de notes** en haut de l'écran montre les notes à venir, votre voix y laisse une trace colorée selon la justesse. Un **coach vocal** glisse de temps en temps un conseil au-dessus des paroles (« un poil plus haut », « longue phrase : respire maintenant », « note longue : tiens-la »…), au plus un toutes les 5 secondes ; il se désactive dans les réglages du menu. **Échap** = pause, **F2** = panneau du mode sans micro.
4. À la fin : score, rang, **profil vocal**, courbe de toute la chanson, **réécoute** de votre prestation et **carte de concert** à partager.

**⚔️ Duel à deux** : dans la sélection des chansons, cochez « Duel à deux » et entrez vos noms. Vous chantez une ligne de paroles chacun votre tour au même micro : le nom (et la couleur) de celui qui chante s'affiche au-dessus des paroles, les notes de chacun ont sa couleur et deux tableaux de score avancent en parallèle. L'écran de fin couronne le vainqueur (points, justesse, notes parfaites et ratées de chacun). Un duel ne compte ni pour les records ni pour la progression individuelle.

**🎵 Échauffement vocal** : dans la liste des chansons, « Échauffement vocal » enchaîne en une minute des tenues (do-mi-sol sur « A »), une gamme de cinq notes et un arpège sur vocalises (ma, me, mi, mo, mu), chaque exercice remontant d'un demi-ton. Il est généré à partir de la tessiture mesurée lors de votre dernière chanson au micro (La3 par défaut) et se joue, se note et donne un profil vocal comme une chanson.

**🎯 Défi du jour** : la carte en haut à droite du menu propose une chanson de démo et un objectif qui changent chaque jour (« Précision d'au moins 75 % », « Combo de 14 notes justes d'affilée », « 4 respirations propres entre les phrases »…). « Relever le défi » présélectionne la chanson. Réussi en solo, il fait avancer votre **série** de jours consécutifs (🔥) ; un jour sans défi réussi la remet à zéro. Raté, l'écran de fin montre où vous en étiez (« 68 % sur 70 %, presque ! »). Le chant automatique et les duels ne comptent pas.

### Synchronisation voix / musique (latence)

Entre le moment où la musique est jouée et celui où le jeu « entend » votre voix, il s'écoule quelques dizaines de millisecondes (carte son, casque Bluetooth, analyse). Le bouton **Mesurer la latence** de la calibration joue 8 clics :

- **avec des haut-parleurs**, laissez simplement le micro les entendre ;
- **avec un casque**, tapez dans vos mains (ou dites « ta ») pile sur chaque clic.

Le jeu mesure le retard de chaque clic, écarte les mesures aberrantes et règle la compensation tout seul (curseur toujours ajustable dans la calibration, le menu et la pause).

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
- **Silences** : se taire pendant une pause n'est jamais pénalisé. Une respiration propre (pause silencieuse après avoir chanté la phrase) donne un petit bonus ; du bruit pendant une pause n'enlève rien, et se taire toute la chanson ne rapporte aucune « respiration ».
- **Jauge de hype** (0–100 %) : pilote le remplissage du public (10 % → 100 %), son agitation (sauts, bras levés, téléphones), l'intensité des projecteurs et l'aura.

## Studio : créer une partition depuis un MP3

Menu principal → **✦ Studio** (ou « ✦ Créer depuis un MP3 » dans la sélection des chansons).

1. **Choisissez le morceau** (MP3, WAV, OGG, M4A, FLAC, jusqu'à 12 min). Titre et artiste sont devinés depuis un nom de fichier « Artiste - Titre ».
2. **Facultatif mais recommandé** : ajoutez la **piste voix isolée** (obtenue avec un séparateur de voix, par exemple le logiciel libre Ultimate Vocal Remover) ou cochez « déjà une voix seule » pour un enregistrement a cappella. La partition est alors nettement plus fiable.
3. **Collez les paroles** (une ligne par phrase) ou ouvrez un fichier **`.lrc`** (paroles synchronisées, « [00:12.40] texte », format des paroles défilantes) : elles sont découpées en syllabes et posées automatiquement sur les notes. Avec un `.lrc`, chaque ligne est calée sur son horodatage, ce qui évite qu'une note mal détectée décale toute la suite ; un `.lrc` venant d'une autre version du morceau (intro plus longue ou plus courte, jusqu'à 10 s d'écart) est recalé automatiquement sur la voix. Le « e » muet est chanté sur sa propre note quand la mélodie en a une (« vil-le »), sinon fondu dans la syllabe (« ville »). Sans paroles, les notes reçoivent « ♪ ».
4. **Choisissez le style** : **🎤 Chant** (notes jugées sur la justesse et le rythme) ou **🎙️ Rap** (voir ci-dessous).
5. **Analyser le morceau** : quelques secondes plus tard, l'éditeur s'ouvre.

L'analyse se fait entièrement dans l'application (dans un *Web Worker*, sans bloquer l'interface) ; aucun fichier n'est envoyé sur Internet.

**L'éditeur** affiche la courbe de la voix détectée sous les notes ; les notes peu sûres sont entourées d'orange. Écoutez avec la musique et/ou la voix guide (vitesse 50/75/100 %), puis corrigez :

| Action | Geste |
| --- | --- |
| Sélectionner / ajouter à la sélection | Clic / Maj+clic |
| Déplacer (temps et hauteur), allonger | Glisser la note / ses bords |
| Nouvelle note | Double-clic |
| Demi-ton / octave | ↑ ↓ / Maj+↑ ↓ |
| Décaler dans le temps | ← → (Maj : un pas de grille) |
| Couper, fusionner, effacer | S, M, Suppr |
| Note en or, note libre, nouvelle ligne | G, F, L |
| Lecture, note suivante, modifier la syllabe | Espace, Tab, Entrée |
| Prochaine note douteuse (entourée d'orange), écoutée aussitôt | D (ou le badge « à vérifier ») |
| Annuler / rétablir | Ctrl+Z / Ctrl+Y |
| Défiler, zoomer, monter/descendre | Molette, Ctrl+molette, Alt+molette |

- **🎤 Dictée vocale** : chantez la mélodie par-dessus le morceau (au casque de préférence) ; votre voix s'affiche en rose et, à la fin (Espace ou Échap), le studio écrit vos notes à la place de celles du passage chanté. La solution la plus fiable quand l'analyse automatique peine (morceau très chargé, chœurs).
- **Mode tap** : la lecture tourne, maintenez **Espace** pendant chaque syllabe chantée ; le studio crée la note et prend la hauteur détectée. Idéal pour poser précisément les syllabes d'un passage rapide.
- **Paroles…** : recolle d'autres paroles (texte ou `.lrc`) sur les notes existantes.
- **Exporter** en UltraStar `.txt` (compatible UltraStar Deluxe, Vocaluxe, Performous) ou en JSON StageVoice, **Enregistrer** dans la bibliothèque, ou **Chanter maintenant ★**. Une chanson créée au studio peut être rouverte plus tard (lien « Studio » dans la sélection).

**Fiabilité mesurée** (tests automatiques sur des chansons de synthèse avec voix « chantée », formants, vibrato et consonnes) :

| Situation | Notes retrouvées (F-mesure) | Erreur moyenne d'attaque |
| --- | --- | --- |
| Voix seule | 0,96 à 1,00 | ~16 ms |
| Voix mixée avec batterie, basse et nappes | 0,86 à 0,89 | ~25 ms |
| Tempo | exact à moins de 1,5 % | |

| Paroles posées (mêmes chansons) | Texte seul | Avec un `.lrc` |
| --- | --- | --- |
| Débuts de ligne au bon moment, voix seule ou mixée | 100 % | 100 % |
| Débuts de ligne au bon moment, voix noyée dans la musique | 71 à 88 % | 100 % |
| Syllabes sur la bonne note, voix seule | 88 à 100 % (37 à 66 % avant la gestion du « e » muet) | identique |

**🎙️ Mode Rap** : dans le rap, la hauteur glisse sans cesse et compte peu ; ce qui compte, c'est le placement des syllabes (le *flow*). En mode Rap, le studio découpe la voix en syllabes d'après son énergie (creux entre les voyelles, silences des consonnes) au lieu de chercher des paliers de hauteur, et chaque syllabe devient une note *libre* : en jeu, elle est réussie si vous rappez au bon moment, quelle que soit la hauteur (« FLOW » sur la jauge de justesse, notes cyan en pointillés sur la piste). Sur un rappeur de synthèse (syllabes enchaînées, intonation parlée, consonnes) :

| Rappeur de synthèse | Syllabes bien placées (F-mesure) | Mode Chant sur le même morceau |
| --- | --- | --- |
| Voix seule | 0,99 à 1,00 | 0,72 à 0,85 |
| Voix mixée avec batterie, basse et nappes | 0,90 à 0,98 | 0,72 à 0,86 |

Limites : sur un morceau du commerce mixé, les chœurs, le rap très rapide ou une instrumentation très chargée produisent des erreurs (notes en trop, sauts d'octave ou de quinte). La piste voix isolée, la dictée vocale et quelques minutes d'édition donnent une partition fiable.

**Obtenir la piste voix isolée** :

- sans installation technique : le logiciel libre [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui) (Windows/macOS), modèle « MDX » ou « Demucs », sortie *Vocals* ;
- en Python, avec Demucs (Meta) : `pip install demucs` puis `demucs --two-stems=vocals "Artiste - Titre.mp3"` ; la voix est écrite dans `separated/htdemucs/Artiste - Titre/vocals.wav`.

Donnez ensuite le morceau complet **et** `vocals.wav` au Studio : la mélodie est lue sur la voix seule, la musique du jeu reste le morceau complet.

**Recette pour un morceau de rap du commerce** (un titre que vous possédez) :

1. Le MP3 du morceau et, si possible, sa voix isolée (ci-dessus).
2. Ses paroles synchronisées `.lrc` (beaucoup d'applications de paroles et de lecteurs de musique en proposent ; le texte simple marche aussi, en un peu moins précis).
3. Studio → morceau + voix isolée → style **🎙️ Rap** → « 📄 Ouvrir un fichier .lrc ou .txt » → **Analyser le morceau**.
4. Dans l'éditeur, passez en revue les notes douteuses (touche D), puis **Chanter maintenant ★**.

**Comment ça marche** : spectrogramme (FFT 2048 points, 22 050 Hz), extraction du centre stéréo (là où se trouve la voix), séparation harmonique/percussive (filtres médians), saillance par sommation d'harmoniques, suivi de mélodie par programmation dynamique (Viterbi), détection voix/silence (énergie, dominance, formants 1–4 kHz, seuil d'Otsu), segmentation en notes, correction d'octave, estimation de l'accord et de la tonalité (profils de Krumhansl), tempo par autocorrélation des attaques + suivi de battue, quantification légère, syllabation française et alignement paroles/notes par programmation dynamique.

## Après la chanson : profil vocal, réécoute et carte de concert

- **Profil vocal** : *Justesse* (part du temps à moins de 50 cents de la note), *Stabilité* (dérive sur les notes tenues), *Rythme* (attaques à ±100 ms), *Souffle* (respirations dans les silences), *Endurance* (fin de chanson comparée au début), *Expressivité* (vibrato détecté). S'y ajoutent la tessiture chantée, un type de voix estimé (basse → soprano), le biais de justesse moyen, l'avance ou le retard des attaques et jusqu'à trois conseils concrets.
- **Progression** : à partir de la deuxième partie sur une chanson, le radar montre en pointillés la partie précédente et l'écart sur chaque axe ; le score est comparé lui aussi.
- **Trophées** (menu → 🏆) : 16 trophées, de « Premier concert » à « Rang S » en passant par « Maîtrise du souffle », « Vibrato », « Compositeur » (Studio), « Pile à l'heure » (test de latence) ou « Duel au sommet ». Les trophées de performance ne sont pas attribués quand la voix simulée chante à votre place.
- **Ta prestation** : toute la chanson d'un coup d'œil, notes visées en gris et voix chantée colorée par verdict.
- **Réécoute** (en mode micro) : « ▶ Réécouter ma prestation » rejoue la musique avec votre voix, une tête de lecture parcourt la courbe et un clic sur la courbe saute au passage. « ⬇ Télécharger » enregistre le fichier (`.webm`). L'enregistrement reste en mémoire et disparaît à la partie suivante : rien n'est conservé ni envoyé sans votre action.
- **Carte de concert** : « 📸 Carte de concert » crée une image à partager (1080 × 1350, format des réseaux sociaux) avec une photo de votre scène 3D, le score, le rang, les statistiques, le radar du profil vocal et les trophées gagnés. Elle est dessinée sur votre machine et téléchargée en `.png`.

## Importer vos chansons

Sélection de la chanson → **Importer…** :

- **Partition** : JSON StageVoice (bouton « Télécharger un modèle JSON ») ou **UltraStar `.txt`** (`#TITLE`, `#ARTIST`, `#BPM`, `#GAP`, `#MP3`, `#RELATIVE`, notes `:` `*` `F` `R` `G`, sauts de ligne `-`).
- **Audio** facultatif : `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`… Sans audio, la voix guide joue la mélodie.
- Pas de partition ? Utilisez le **Studio** ci-dessus.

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
                 synth.ts (synthé de démo : pad, basse, batterie, voix guide), player.ts (horloge audio, foule),
                 take.ts (enregistrement de la prestation), latency.ts (test de latence par clics),
                 choir.ts (le public reprend la mélodie)
src/game/        session.ts (boucle 60 Hz), scoring.ts (score, combo, hype, respirations),
                 performance.ts (profil vocal), progress.ts (historique, trophées), daily.ts (défi du jour), warmup.ts (échauffement),
                 coach.ts (coach vocal), duel.ts (duel à deux), store.ts (écrans menu → artist → song → calibration →
                 playing → results, studio), live.ts (état temps réel partagé), artists.ts, persist.ts, devices.ts
src/transcribe/  moteur MP3 → partition : dsp.ts (FFT, médianes, Otsu), spectrum.ts (STFT, centre
                 stéréo, HPSS), melody.ts (saillance, Viterbi, voisement), tempo.ts, notes.ts
                 (segmentation, tonalité, quantification), syllables.ts, align.ts (paroles), lrc.ts,
                 ultrastar.ts (export), pipeline.ts, worker.ts + client.ts (Web Worker)
src/studio/      store.ts (état de l'éditeur, annuler/rétablir), preview.ts (lecture + voix guide),
                 dictation.ts (dictée vocale : voix du micro → notes)
src/scene/       GameCanvas, Stage (mur LED shader), StageLights (faisceaux volumétriques),
                 Artist (5 personnages procéduraux animés), Crowd (InstancedMesh), Aura, CameraRig,
                 StageProps (batterie, amplis, clavier, machines à flammes modélisés en code),
                 Pyro (flammes, confettis), Lasers, DiscoBall (boule à facettes et ses reflets), Effects (bloom)
src/data/        types.ts (schéma), songs.ts (3 chansons de démo), parsers.ts (JSON + UltraStar), lyrics.ts
src/ui/          MainMenu, ArtistSelect, SongSelect (+ import), Calibration, PlayScreen (HUD),
                 NoteHighway (piste de notes), PitchBar (barre de justesse), Lyrics (karaoké),
                 Results (profil vocal, courbe, réécoute), ScoreCard + cardRender (carte de concert),
                 Trophies, studio/ (Studio, PianoRoll)
tests/           tests unitaires Vitest (dont précision de la transcription sur chansons de synthèse)
e2e/             tests de bout en bout Playwright
```

Choix techniques :

- **Horloge = AudioContext** : la position dans la chanson vient de `audioContext.currentTime`, la seule horloge alignée sur le son. La pause suspend le contexte audio.
- **Détection de hauteur** : YIN sur une fenêtre de 2048 échantillons, lue à chaque image (~60 Hz) depuis un `AnalyserNode`. Les traitements du navigateur (annulation d'écho, réduction de bruit, gain auto) sont désactivés car ils déforment la hauteur. Un filtre médian tolérant aux octaves supprime les sauts isolés.
- **État temps réel hors React** : `live.ts` est un objet mutable lu par la scène (`useFrame`) et le HUD, pour ne pas re-rendre l'arbre React à 60 Hz.
- **Zéro fichier externe** : personnages, instruments, textures, musiques et sons de foule sont générés par le code.
- **Transcription dans un Web Worker** : l'analyse d'un morceau (plusieurs millions d'échantillons) tourne hors du fil principal ; le worker est intégré au bundle (compatible `file://` et CSP stricte).
- **Post-traitement** : bloom (UnrealBloomPass) dont l'intensité suit la hype, avec un garde-fou contre les pixels NaN/Inf qui noirciraient l'écran. Réglage « Effets lumineux » dans le menu pour les petites machines.

## Tests

- **Unitaires** (`npm test`, Vitest, 114 tests) : comparateur modulo 12, YIN, scoring, parsers, profil vocal, test de latence et surtout la **précision de la transcription** : des chansons de synthèse (voix avec formants, vibrato et consonnes, mixée ou non avec batterie, basse et nappes) sont transcrites puis comparées note à note à la partition d'origine.
- **De bout en bout** (`npm run test:e2e`, Playwright) : le jeu compilé est piloté dans Chrome avec un **micro simulé** (fichier WAV) : menu et défi du jour, échauffement, partie sans micro avec pause, partie complète au micro jusqu'aux résultats avec réécoute, téléchargement et carte de concert, duel à deux, Studio (audio → partition → export UltraStar vérifié note à note → partie), paroles `.lrc` (dont un `.lrc` décalé recalé automatiquement), mode Rap, dictée vocale et calibration. Chrome ou Edge doit être installé (`PW_CHANNEL=msedge` pour Edge).
- **CI GitHub Actions** : typecheck, tests unitaires, builds, audit des dépendances et tests de bout en bout à chaque pull request.

## Chansons de démo (paroles et mélodies originales)

| Titre | Style | Tempo | Difficulté |
| --- | --- | --- | --- |
| Lumière de Minuit | Pop | 100 BPM | Facile |
| Route de Poussière | Folk | 120 BPM | Moyen |
| Néon Cascade | Électro | 128 BPM | Difficile |

## Sécurité et licence

Voir [SECURITY.md](SECURITY.md) pour les mesures de sécurité et la façon de signaler une vulnérabilité. Code sous licence [MIT](LICENSE).

Les chansons de démo (paroles et mélodies) sont originales. N'ajoutez pas au dépôt de fichiers audio ou de paroles protégés par le droit d'auteur : le `.gitignore` exclut les `.mp3` et `.ogg`.
