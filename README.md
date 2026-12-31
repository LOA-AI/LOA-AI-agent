# Pronos Live

Application web qui affiche en temps réel les matchs et cotes FDJ (Parions Sport) et calcule un pronostic pour chaque issue : résultat, nombre de buts, score exact, mi-temps, buteurs, etc.

## Démarrer

Node.js 20.12 ou plus récent, aucune dépendance à installer.

```
npm run demo    # données fictives, sans clé
```

## Version gratuite : saisir ses cotes

La page `/saisie/` calcule les mêmes pronostics à partir de cotes recopiées à la main (résultat, buts, buteurs). Elle n'a besoin ni de clé ni de données externes, et enregistre les matchs dans le navigateur.

## Version automatique (payante)

1. Prendre un abonnement sur https://odds-api.io/pricing (65 $/mois pour 2 bookmakers au 31/12/2026).
2. Sélectionner les bookmakers `FDJ` et `Unibet` dans le compte.
3. Copier `.env.example` en `.env` et y mettre la clé.
4. `npm start`, puis ouvrir http://localhost:3000

## D'où viennent les données

- Parions Sport en ligne est devenu Unibet en mars 2026 et le site point de vente refuse les accès automatisés. L'application passe donc par Odds-API.io, fournisseur indépendant de FDJ.
- FDJ y couvre 10 sports, sans cotes buteurs. Les buteurs viennent d'un second bookmaker (`SCORER_BOOKMAKER`), indiqué à l'écran.
- Actualisation : direct toutes les 30 s, matchs à moins de 2 h toutes les 2 min, à moins de 24 h toutes les 10 min, au-delà toutes les heures.

## Comment les pronostics sont calculés

- La marge du bookmaker est retirée des cotes pour obtenir des probabilités.
- Au football, un modèle de Poisson (correction Dixon-Coles) retrouve les buts attendus à partir des cotes, en tenant compte du score en direct, puis en déduit les autres issues.
- Les probabilités des buteurs sont des estimations : marge supposée de 12 %, plafonnée par les buts attendus.

Les pronostics reflètent l'avis du marché. Ils ne donnent pas d'avantage sur le bookmaker et ne garantissent aucun gain.

## Tests

`npm test`
