# ORO-STOCKS — Feuille de route

État au 2026-12-26. Livré : lots 1 à 8, version 1.9.0 dans `main`.
P1 1.10.0 implémenté sur branche `oro-stocks-1.10.0-p1`, fusion après CI verte.

| Étape | Contenu | Preuve de fin | Statut |
|---|---|---|---|
| Gate exploitation | Sauvegarde vérifiée, migrations base réelle, secrets hors dépôt, recette Neon/Cloudinary/HTTPS, restauration isolée, dépôt privé | Compteurs et SHA-256 identiques, cases de `docs/GATE-EXPLOITATION.md` cochées avec preuves | À faire |
| 1.10.0 P1 Intégrité | Anti-double-vente en base (un hold vivant par lot), écran anomalies, isolation RLS FORCE/NOBYPASSRLS prouvée, échéancier idempotent décimal exact, clés d'idempotence, statuts fins d'appels PDF SHA-256, relances configurables, audit et sauvegarde prouvés | Concurrence 0 double, isolation 0 fuite, idempotence 0 doublon en CI | En cours |
| 1.11.0 P2 Autonomie | Import reconstructeur Excel avec simulation, export complet anti-lock-in, Ctrl+K, WCAG/RTL, reporting écoulement/recouvrement, trésorerie prévisionnelle, checklist dossier, livraison/SAV, onboarding société | Société fictive migre, vend, appelle, encaisse, livre, exporte sans aide | À faire |
| 1.12.0 P3 Extension | Allocations agences, file de lancement EOI, WhatsApp consenti opt-in, vitrine lots publique, portail enrichi | Aucun double, aucun envoi non consenti, aucune fuite publique | À faire |

## À ne pas faire

Copier du code AGPL/GPL ou à licence floue, coder la VEFA en dur depuis des
articles secondaires, devenir ERP chantier/locatif/syndic/comptabilité
complète, IA/3D/WhatsApp avant P1/P2, Excel transactionnel, écrasement
silencieux, ouvrir de vraies données avant le gate exploitation.
