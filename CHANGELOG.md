# Journal des versions

## 0.2.0 (25 décembre 2026)

### Nouveautés

- **Studio de création** : un MP3 (ou WAV, OGG, M4A, FLAC) devient une partition jouable. Analyse locale dans un Web Worker (mélodie, voisement, notes, tempo, tonalité, accord), paroles découpées en syllabes et calées sur les notes, éditeur piano-roll complet (déplacer, couper, fusionner, notes en or/libres, annuler/rétablir, voix guide, vitesse réduite, mode tap), export UltraStar `.txt` et JSON, « Chanter maintenant ». Les notes douteuses sont signalées en orange et se passent en revue une à une (badge « à vérifier » ou touche D).
- **Profil vocal** en fin de partie : radar (justesse, stabilité, rythme, souffle, endurance, expressivité), tessiture, type de voix estimé, biais de justesse, décalage des attaques, conseils personnalisés, courbe de toute la chanson.
- **Réécoute de la prestation** : musique + voix enregistrées pendant la partie (latence compensée, effet studio), tête de lecture sur la courbe, saut à un passage d'un clic, téléchargement.
- **Carte de concert** : une image à partager (photo de la scène 3D, score, rang, profil vocal, trophées), en un clic depuis les résultats.
- **Test de latence automatique** dans la calibration (clics joués et réécoutés par le micro, ou tapés dans les mains au casque).
- **Mode Rap** dans le Studio : la voix est découpée en syllabes d'après son énergie, et chaque syllabe est jugée sur le rythme (le *flow*) plutôt que sur la hauteur. 90 à 100 % des syllabes bien placées sur un rappeur de synthèse, contre 72 à 86 % en mode Chant. En jeu, « FLOW » remplace la note cible et les syllabes rap ont leur propre style sur la piste.
- **Paroles synchronisées `.lrc`** dans le Studio : chaque ligne est calée sur son horodatage (titre et artiste repris du fichier), et un `.lrc` d'une autre version du morceau est recalé automatiquement (jusqu'à ±10 s). Sur une voix noyée dans la musique, les débuts de ligne passent de 71–88 % à 100 % au bon moment.
- **« e » muet chanté ou non** : « vil-le » sur deux notes quand la mélodie les a, « ville » sinon. Syllabes sur la bonne note avec une voix seule : 88 à 100 % (contre 37 à 66 %).
- **Dictée vocale** dans le Studio : chanter par-dessus le morceau pour écrire les notes d'un passage.
- **Coach vocal en direct** : de courts conseils pendant la chanson (plus haut ou plus bas d'après la justesse moyenne des dernières secondes, respirer avant une longue phrase, tenir une note longue, chanter quand la voix manque, encouragement après une série parfaite), au plus un toutes les 5 secondes. Désactivable dans les réglages.
- **Duel à deux** au même micro : les joueurs chantent une ligne chacun leur tour (nom et couleur au-dessus des paroles, notes colorées par joueur, deux tableaux de score), puis l'écran de fin et la carte de concert désignent le vainqueur. Un duel ne compte ni pour les records ni pour la progression.
- **Échauffement vocal** d'une minute, généré d'après la tessiture mesurée à la dernière chanson : tenues, gamme de cinq notes et arpège sur vocalises, chaque exercice remontant d'un demi-ton.
- **Défi du jour** : une chanson de démo et un objectif tirés du calendrier (précision, combo, notes parfaites ou respirations, ajustés à la difficulté), une carte dans le menu pour le relever, une annonce dans les résultats (ou, si c'est raté, où vous en étiez) et une série de jours consécutifs.
- **Le public chante avec vous** : chœur de foule synthétique sur les refrains quand la hype est haute.
- **Progression et trophées** : comparaison avec la partie précédente (score, radar en pointillés, écart par axe), 16 trophées avec annonce à l'écran et vitrine dans le menu.
- Carte « Nouveau » dans le menu, réglages repliables, interface adaptée aux écrans 1280×720.
- **Nouvelle scène** : piste de notes défilante avec trace de la voix, bloom réglable, batterie, amplis, clavier et machines à flammes modélisés en code, flammes, confettis et lasers sur les refrains et les combos, et une boule à facettes (environ 400 miroirs) dont les reflets balaient le plateau et la salle, plus vite et plus fort quand la hype monte.

### Améliorations

- Formats audio acceptés à l'import : mp3, wav, ogg, m4a, aac, flac, webm, opus.
- Compensation de latence jusqu'à +400 ms (casques Bluetooth).
- Le décalage `#GAP` des fichiers UltraStar cale aussi les animations sur le tempo.
- Noms de fichiers exportés sûrs sur tous les systèmes.
- Une partie à 0 point n'est plus annoncée comme « nouveau record ».
- Une pause ne compte comme respiration (bonus, profil vocal, trophée « Maîtrise du souffle ») qu'après une phrase réellement chantée : se taire toute la chanson ne rapporte plus rien.

### Qualité

- 114 tests unitaires (dont la précision de la transcription et des paroles sur des chansons de synthèse) et 11 scénarios de bout en bout Playwright avec micro simulé, exécutés par la CI.

## 0.1.0 (19 décembre 2026)

Première version : 5 artistes procéduraux, 3 chansons de démo originales, détection de hauteur YIN, score modulo 12, public instancié, aura, import JSON/UltraStar, mode sans micro, application Electron.
