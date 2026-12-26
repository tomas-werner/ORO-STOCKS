# ORO-STOCKS — Modèle de données

État au 2026-12-26, version 1.9.0. Source de vérité : `db/schema.ts`
(correspondance Drizzle) et `db/migrations/001` à `012` (contraintes
inter-sociétés, RLS, triggers, index partiels). 34 tables.

## Conventions

- Toute table métier porte `tenant_id` (société) ; unicités toujours
  `(tenant_id, …)`.
- Montants `numeric(15,2)`, surfaces `numeric(10,2)`, taux/percentages
  `numeric(5,2)` ; jamais FLOAT.
- Identifiants UUID ; horodatages `timestamptz` ; journaux append-only
  (audit, foncier, consentements).
- CIN et secrets TOTP chiffrés AES-256-GCM (IV + tag + identifiant de clé),
  jamais en clair.

## Tables par domaine

| Domaine | Tables |
|---|---|
| Société & accès | `tenants`, `users` (dont colonnes TOTP chiffrées), `access_devices` |
| Stock | `projects` (TF mère), `units` (lots), `custom_field_definitions`, `saved_views` |
| Vente | `clients` (CIN chiffrée), `notaries`, `deals`, `notary_acts`, `encumbrances` |
| Finance | `payments` (TVA générée en base), `bank_remittances`, `cheques` |
| Réservation | `business_settings`, `reservation_options`, `waitlist_entries`, `prepared_notifications` |
| VEFA | `vefa_profiles`, `vefa_profile_lines`, `project_compliance`, `construction_milestones`, `deal_installments`, `fund_calls`, `prenotations` |
| Foncier & portail | `unit_titles`, `title_events`, `document_templates`, `generated_documents`, `portal_access` (jeton haché SHA-256), `portal_requests`, `privacy_consents` |
| Audit | `audit_logs` |

## Migrations

| # | Fichier | Apport |
|---|---|---|
| 001–004 | core, rules, realtime, devices | Socle, règles, notifications, appareils approuvés |
| 005 | corrections_archives | Corrections encadrées, archivages |
| 006 | options_waitlist_notifications | Options, liste d'attente, relances préparées |
| 007 | vefa_schedules_calls | VEFA, échéanciers, appels de fonds |
| 008 | cheques_remittances_recovery | Chèques, remises, recouvrement |
| 009 | titles_portal_documents_privacy | TF, portail, documents, loi 09-08 (34 tables) |
| 010 | production | Index de pagination par société |
| 011 | totp_resiliation_escrow | TOTP, annulation de résiliation, séquestre tracé (1.8.0) |
| 012 | alertes_compta_orphelins | Paramètres alertes/exports/orphelins (1.9.0) |

Avant toute migration sur une base existante : sauvegarde vérifiée, puis
`npm run db:migrate` (voir `docs/GATE-EXPLOITATION.md`). Les sauvegardes
antérieures restent restaurables, nouvelles tables comptées à zéro.

## Non démontré / à faire

Exercice comptable absent ; clés d'idempotence dédiées absentes (P1) ;
version optimiste absente ; hash-chain d'audit absente.
