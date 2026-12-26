# ORO-STOCKS — Architecture

État au 2026-12-26, version 1.9.0. Monolithe modulaire TypeScript/Next.js
(écart assumé vs stack de référence FastAPI : pas de réécriture gratuite).

## Stack

| Brique | Choix |
|---|---|
| Application | Next.js 16.5.3 (App Router), React 19.3.1, TypeScript 5.9.3, Node ≥ 22.16 (24 en recette) |
| Base | PostgreSQL 17 (Neon en production cible), Drizzle ORM 0.45, `pg` |
| Auth | NextAuth 4, accès par adresse + navigateur approuvé, TOTP optionnel par société |
| Documents | Cloudinary (raw/authenticated), PDF contrôlés, SHA-256 |
| Fichiers | ExcelJS, PapaParse, JSZip ; Zod pour la validation |
| Temps réel | SSE + LISTEN/NOTIFY si `REALTIME_URL`, sinon actualisation périodique |
| CI | GitHub Actions `.github/workflows/controle.yml` : `npm run verify` + `npm audit` |

## Couches (réel, pas cible)

| Couche | Emplacement | État |
|---|---|---|
| Présentation | `app/`, `components/` | 6 espaces par rôle, portail acquéreur |
| API | `app/api/` (12 routes) | Pas d'OpenAPI versionné (écart connu) |
| Services/domaine | `lib/`, `lib/server/` | `actions.ts` multi-responsabilités (écart connu) |
| Persistance | `db/schema.ts`, `db/migrations/` (001–012) | RLS, FK composites, triggers, index partiels |
| Intégrations | Cloudinary, exports CSV/XLSX, import | Voir `integrations/README.md` |
| Design | Tokens partiels dans le code | Voir `design/README.md` (catalogue absent) |
| Contrats | Schémas Zod + types partagés | Voir `contracts/README.md` (OpenAPI absent) |
| Tests | `tests/` (21 fichiers) | Voir `TEST_REPORT.md` |
| Exploitation | `scripts/`, `deploy/` | Voir `DEPLOYMENT.md`, `docs/GATE-EXPLOITATION.md` |

## Principes

- Règles métier et habilitations côté serveur ; le frontend affiche, le
  backend décide.
- Montants en `numeric(15,2)`, jamais FLOAT ; paramètres métier réglables
  par société (`business_settings`), loi jamais codée en dur.
- Transactions atomiques ; contraintes base d'abord (unicités par société,
  index partiels anti-double).
- Secrets hors dépôt (variables d'environnement serveur uniquement).
- Aucun envoi externe intégré : alertes et relances sont internes/préparées.

## Écarts connus vs standard

Pas de dossiers `design/contracts/backend/integrations` historiques (contrats
de dossier ajoutés en lot C, sans déplacement de code), pas d'OpenAPI, pas
d'exercice comptable, idempotence et verrouillage optimiste non démontrés
(P1 en cours), WCAG/RTL/EN non démontrés.
