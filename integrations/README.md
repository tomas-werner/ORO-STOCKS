# Integrations — contrat de couche

Dossier documentaire ajouté en lot C (2026-12-26), **sans déplacement de
code**. Les intégrations réelles vivent dans `lib/server/` et `scripts/`.

## Intégrations actuelles (1.9.0)

| Intégration | Usage | État |
|---|---|---|
| PostgreSQL / Neon | Source de vérité métier, RLS, LISTEN/NOTIFY | Livré ; recette Neon réelle non démontrée (gate) |
| Cloudinary | Coffre PDF raw/authenticated, SHA-256, liens signés | Livré ; recette réelle non démontrée (gate) |
| Import CSV/XLSX | Lots et référentiel, contrôle en deux temps | Livré |
| Export CSV/XLSX | Stock, finance, comptabilité par période | Livré |
| SSE | Actualisation temps réel par société | Livré |
| Envoi externe (e-mail/SMS/WhatsApp) | Relances, alertes | **Non intégré** : préparé/journalisé seulement |

## Contrat

- Aucun couplage direct entre modules métier via une intégration.
- Secrets d'intégration hors dépôt (voir `docs/GATE-EXPLOITATION.md`).
- Originaux documentaires conservés hors Cloudinary quand possible ;
  empreintes SHA-256 vérifiées au dépôt et à la relecture.
- Limites des offres gratuites surveillées (Neon, Cloudinary) avec seuils
  d'alerte et plan de sortie par export ; objectif 0 DH/mois
  d'infrastructure au démarrage, coût de maintenance en heures assumé.
- Toute nouvelle intégration : licence vérifiée, consentement prouvé pour
  tout envoi, journalisation, et mention au `CHANGELOG.md`.
