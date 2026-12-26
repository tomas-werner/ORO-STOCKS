# ORO-STOCKS — Décisions

Journal daté. Une décision remplacée est marquée, jamais effacée.

| Date | Décision | Motif / effet |
|---|---|---|
| 2026-12-22 | Monolithe Next.js/TypeScript + PostgreSQL, pas de réécriture | Existant fonctionnel, couches dans l'esprit du standard |
| 2026-12-22 | Accès par adresse + navigateur approuvé, sans fournisseur externe | Liste privée, révocation par société |
| 2026-12-23 | Objectif produit : rendre l'utilisateur plus autonome | Onboarding, aide FR/AR, modèles (lot 7) |
| 2026-12-23 | Outil sans validation métier externe | Paramètres par société sous sa responsabilité ; mentions notaire/expert-comptable/conseil juridique |
| 2026-12-23 | Aucun pourcentage VEFA/TVA/séquestre codé en dur | Paramètres contractuels de la société, alertes jamais blocages juridiques |
| 2026-12-23 | Relances et alertes internes uniquement, aucun envoi externe | `sent_at`/`provider` nuls tant qu'aucun fournisseur n'est intégré |
| 2026-12-24 | 1.8.0 puis lot 8 1.9.0 fusionnés dans `main` sur autorisation du propriétaire | TOTP, résiliation, séquestre, alertes, exports comptables, orphelins |
| 2026-12-24 | Sauvegarde vérifiée obligatoire avant `db:migrate` ; aucune base de production touchée par la livraison du code | Gate exploitation |
| 2026-12-26 | Priorité P1 1.10.0 : intégrité, isolation, idempotence avant autonomie (P2) et extension commerciale (P3) | Audit du 2026-12-26 contre le standard des repos |
| 2026-12-26 | Documents maîtres à la racine, documents spécialisés conservés dans `docs/` | Lot C documentation, sans déplacement de code |
| 2026-12-26 | Dossiers `design/`, `contracts/`, `integrations/` = contrats documentaires, pas de déplacement de code | Rendre les couches explicites sans refactor risqué |

## Décisions ouvertes

- Dépôt GitHub privé avant données réelles (recommandé, non encore appliqué
  au 2026-12-26 : repo public constaté par l'audit).
- Exercice comptable : présent ou écart assumé définitif.
- Passkeys/WebAuthn en remplacement cible du TOTP.
- Fournisseur d'envoi externe (relances, WhatsApp consenti) : P3 seulement.
