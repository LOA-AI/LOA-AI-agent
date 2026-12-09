# LiveScore LOA

Application web (installable sur mobile) pour suivre les sports **en direct**, par sport et par compétition.

## Fonctionnalités

- **Sports** : Football, Basket (NBA/WNBA), Foot US (NFL/NCAA), Hockey (NHL), Baseball (MLB), Tennis (ATP/WTA).
- **Football** : Ligue 1, Ligue 2, Ligue des champions, Europa League, Conference League, Premier League, LaLiga, Serie A, Bundesliga, Coupe de France, Liga Portugal, Eredivisie, MLS.
  - Buteurs et minute directement sur la carte du match (penalty, csc), cartons rouges
  - Fiche match : **buteurs + passeurs décisifs**, cartons jaunes/rouges, remplacements, mi-temps, VAR
  - Statistiques (possession, tirs, tirs cadrés, corners, fautes…)
  - Compositions d'équipe (titulaires, remplaçants, schéma tactique)
- **Autres sports** : score par période, actions décisives (buts NHL, touchdowns…), meilleurs joueurs.
- Filtre **« En direct seulement »**, navigation par jour (résultats d'hier, programme de demain).
- Nombre de matchs en direct affiché sur chaque sport.

## Mise à jour « uniquement quand je me connecte »

- Les scores sont chargés **à l'ouverture** de l'application.
- Tant que l'app est **à l'écran** et qu'un match est en cours, elle se met à jour toutes les 30 secondes.
- Dès que l'app passe en arrière-plan ou est fermée, **plus aucune requête** : pas de notifications, pas de service worker, aucune tâche de fond.
- Au retour sur l'app, les scores sont actualisés immédiatement. Bouton ⟳ pour forcer.

## Lancer l'application

Aucune installation ni clé d'API nécessaire (source : API publique ESPN).

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Ou publier le dossier avec GitHub Pages (Settings → Pages → branche), puis sur le téléphone :
« Ajouter à l'écran d'accueil » pour l'utiliser comme une application.

## Fichiers

- `index.html` : structure de la page
- `style.css` : thème sombre, mobile d'abord
- `app.js` : chargement des données, rafraîchissement, affichage
- `manifest.json`, `icon.svg` : installation sur l'écran d'accueil
