# Sécurité

## Signaler une vulnérabilité

Merci de **ne pas ouvrir d'issue publique**. Utilisez l'onglet **Security → Report a vulnerability** du dépôt (signalement privé GitHub). Décrivez le problème, la version concernée et les étapes pour le reproduire.

## Mesures en place

**Application Electron**
- `contextIsolation`, `sandbox` activés et `nodeIntegration` désactivé : la page du jeu n'a aucun accès direct à Node.js.
- Le preload n'expose qu'une API minimale (scores, bibliothèque, fichiers audio). Chaque appel IPC vérifie que l'expéditeur est bien la page du jeu, puis valide le type et la taille des données (JSON ≤ 20 Mo, audio ≤ 200 Mo, formats mp3/wav/ogg).
- Les noms de fichiers audio sont assainis : aucune traversée de dossier possible hors du dossier de données.
- Seule la permission micro est accordée (pas de caméra ni d'autres permissions). Navigation, `<webview>` et ouverture de fenêtres sont bloquées. Les liens externes `https://` s'ouvrent dans le navigateur système.
- Content-Security-Policy stricte au build : `script-src 'self'`, aucune ressource distante.
- Fusibles Electron (`@electron/fuses`) : `RunAsNode`, `NODE_OPTIONS` et `--inspect` désactivés, intégrité de l'archive ASAR vérifiée, chargement depuis l'ASAR uniquement.

**Dépendances et dépôt**
- Le jeu n'utilise aucun service en ligne, aucune clé d'API et ne collecte aucune donnée. L'audio du micro est analysé en mémoire et n'est jamais enregistré.
- `package-lock.json` versionné et `npm ci` en CI. Dependabot met à jour les dépendances et les actions GitHub chaque semaine.
- La CI tourne avec des droits en lecture seule. Les actions sont épinglées par empreinte de commit.
- `npm overrides` force des versions corrigées de `tar`, `minimatch` et `semver` dans la chaîne d'outils de packaging.

## Risques connus acceptés

- `npm audit` signale encore `glob` < 15 (sévérité modérée) dans `electron-builder` et ses dépendances. Il s'agit d'un outil utilisé uniquement au moment de construire l'exécutable, sur des fichiers du projet : il n'est pas livré dans le jeu. Il sera mis à jour quand `electron-builder` le permettra.
- Les fichiers audio importés sont décodés par le moteur Chromium d'Electron. Gardez Electron à jour (Dependabot) pour bénéficier des correctifs de sécurité.
