# ORO-STOCKS — Modèle de données

État au 2026-12-26, version 1.14.0. Source de vérité : `db/schema.ts`
(correspondance Drizzle) et `db/migrations/001` à `016` (contraintes
inter-sociétés, RLS, triggers, index partiels). 49 tables.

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
| Idempotence & livraison | `idempotency_keys`, `delivery_checklists`, `delivery_checklist_items`, `sav_cases` |
| Exercice & passkeys | `fiscal_years`, `passkey_credentials`, `passkey_challenges` (drapeau fermé) |
| Commercial P3 | `agencies`, `agency_allocations`, `deal_agency_attributions`, `agency_commission_settlements` (append-only), `launch_campaigns`, `eoi_entries`, `showcase_units`, `whatsapp_drafts` (aucun envoi) |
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
| 013 | p1_idempotence_concurrence_anomalies | Idempotence, row_version, anomalies (1.10.0) |
| 014 | delivery_sav | Checklist dossier, livraison/SAV, PV SHA-256 (1.11/1.12.0) |
| 015 | fiscal_passkeys | Exercice souple, socle passkeys fermé (1.13.0) |
| 016 | p3_commercial | Drapeaux P3 fermés, agences/commissions, EOI, vitrine, brouillons WhatsApp (1.14.0) |

Avant toute migration sur une base existante : sauvegarde vérifiée, puis
`npm run db:migrate` (voir `docs/GATE-EXPLOITATION.md`). Les sauvegardes
antérieures restent restaurables, nouvelles tables comptées à zéro.

## Non démontré / à faire

Hash-chain d'audit absente ; passkeys non activées (recette HTTPS réelle) ;
envoi WhatsApp réel hors périmètre (brouillons seulement).
