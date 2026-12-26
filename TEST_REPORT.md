# ORO-STOCKS — Rapport de tests

État au 2026-12-26. Ce fichier rapporte ce qui est prouvé et par quoi ;
sans preuve = non démontré. Détail historique : `docs/RECETTE.md` et
`docs/verification.txt` (journal arrêté à 1.8.0, à régénérer).

## Suite automatisée

- `tests/` : 21 fichiers (workflow, db, devices, import-check, corrections,
  reservations, vefa, cheques, lot5, lot6, lot8, lot8-alertes-compta,
  autonomy, production, integrations, durability, local, seed, archive,
  checks, events).
- Audit du 2026-12-26 : 50 tests + 61 sous-tests comptés ; journal 107/107
  en 1.8.0. Le compteur exact 1.9.0/P1 doit être relevé à la prochaine
  exécution complète, pas recopié.
- Commandes : `npm test`, `npm run verify` (typecheck + tests + build +
  check:access + check:preview). CI GitHub Actions `controle.yml` sur push
  et pull request, plus `npm audit --omit=dev --audit-level=high`.
- Tests sur PostgreSQL éphémère et données fictives uniquement.

## Prouvé par les tests (extraits)

Concurrence anti-double-vente (8 ouvertures, 1 succès), cloisonnement
inter-sociétés sur les requêtes testées, options/liste d'attente, VEFA et
appels de fonds, chèques/remises/impayés, TF et quote-parts, portail et
consentements, CIN chiffrée/masquée, TOTP, résiliation et séquestre,
alertes et exports comptables, import contrôlé en deux temps, sauvegarde
chiffrée et restauration locale, refus PDF à contenu actif.

## Non démontré (recette réelle ouverte)

- [ ] Migrations et privilèges du rôle runtime sur Neon réel.
- [ ] Site HTTPS cible : rôles, navigateur inconnu, désactivation en session.
- [ ] Cloudinary réel : refus public, remise signée, expiration.
- [ ] Restauration isolée distante, compteurs identiques.
- [ ] Paramètres société réglés et essai métier complet par rôle.
- [ ] Isolation 0 fuite exhaustive API/SQL/exports/portail/cache (P1).
- [ ] Idempotence 0 doublon prouvée (P1).
- [ ] WCAG 2.2 AA, RTL applicatif, Core Web Vitals.

Voir `docs/GATE-EXPLOITATION.md` pour la procédure de clôture.
