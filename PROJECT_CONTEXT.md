# ORO-STOCKS — Contexte projet

> État au 2026-12-26. Version livrée : **1.9.0** (lot 8, fusionnée dans
> `main`). Branche en cours : `oro-stocks-1.10.0-p1` (P1 intégrité/isolation,
> non livrée). Sans preuve = non démontré.

## Produit

Gestion multi-société des lots, dossiers notariés et encaissements pour la
promotion immobilière au Maroc. Objectif produit : rendre l'utilisateur plus
autonome. Outil **sans validation métier externe imposée** : paramètres
réglables par chaque société sous sa responsabilité ; VEFA, TVA et séquestres
ne remplacent ni un notaire, ni un expert-comptable, ni un conseil juridique.

## Périmètre livré (lots 1 à 8, détail dans docs/README.md)

| Lot | Contenu |
|---|---|
| 1 Fiabilité | Corrections encadrées avec motif et audit avant/après, archivages |
| 2 Vente | Options à expiration, liste d'attente, relances notaire préparées (aucun envoi externe) |
| 3 VEFA | Échéanciers paramétrables, appels de fonds, garde-fous permis/garantie en alertes, prénotation |
| 4 Encaissements | Chèques/effets, remises en banque, impayés, reste à recouvrer |
| 5 Différenciation | Suivi TF lot par lot, portail acquéreur FR/AR, documents FR/AR, CIN chiffrée (loi 09-08) |
| 6 Production | Pagination serveur bornée, PDF sans contenu actif, rapport d'orphelins lecture seule |
| 7 Autonomie | Onboarding première société, aide FR/AR, modèles documents/profils VEFA/vues par rôle |
| 1.8.0 | TOTP branché à la connexion, annulation encadrée d'une résiliation, séquestre tracé |
| 8 (1.9.0) | Centre d'alertes interne sans envoi externe, exports comptables CSV/XLSX par période, nettoyage d'orphelins encadré |

## Non fait / non démontré (au 2026-12-26)

- Gate exploitation avant données réelles : voir `docs/GATE-EXPLOITATION.md`
  (sauvegarde vérifiée, migrations sur base réelle, secrets hors dépôt,
  recette Neon/Cloudinary/HTTPS, restauration isolée — aucun de ces points
  n'est démontré sur l'environnement réel).
- P1 1.10.0 en cours : idempotence généralisée, isolation prouvée 0 fuite,
  anti-double-vente en base — non livrés à ce jour.
- EN absent, RTL applicatif absent (AR portail seulement), Ctrl+K absent,
  exercice comptable absent, passkeys absentes, aucun envoi externe
  (e-mail/SMS/WhatsApp) intégré.

## Documents maîtres

`REQUIREMENTS.md`, `ARCHITECTURE.md`, `DATA_MODEL.md`, `DECISIONS.md`,
`ROADMAP.md`, `BACKLOG.md`, `CHANGELOG.md`, `TEST_REPORT.md`,
`DEPLOYMENT.md`, `USER_GUIDE.md`, `README.md`. Documents spécialisés :
`docs/` (point d'entrée `docs/README.md`).
