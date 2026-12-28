# Numismate de poche

Page web unique (`index.html`) qui estime pièces et billets de toutes origines et époques, à partir de photos ou du lien d'une annonce.

1. Claude identifie chaque objet (pays, date, atelier, état, risque de copie).
2. Il recherche sur le web des ventes comparables et donne une fourchette par état, une valeur de reprise et la valeur du métal.
3. La fiche est enregistrée dans l'espace privé de l'utilisateur, corrigeable et exportable en CSV.

## Fonctionnement

La page est conçue pour être publiée comme artifact claude.ai, sans clé API ni serveur. Capacités à déclarer :

```json
{"sample": {"images": true, "webSearch": true}, "db": {}, "user": {}, "downloads": true}
```

Ouverte hors de claude.ai, l'interface s'affiche mais l'estimation est indisponible.

## Limites

- Un lien n'est pas ouvert directement : l'annonce est retrouvée par recherche web. Si elle est introuvable, joindre une capture d'écran.
- Les estimations sont indicatives et n'authentifient rien.
