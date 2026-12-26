# ORO-STOCKS — Exigences

État au 2026-12-26, version 1.9.0 livrée, P1 1.10.0 en cours.
Statuts : **Livré** = présent dans le code 1.9.0 ; **En cours** = branche P1 ;
**À faire** = backlog/roadmap, non commencé ou non prouvé.

## Fonctionnelles

| # | Exigence | Statut |
|---|---|---|
| F1 | Multi-société : lots, projets (TF mère), dossiers notariés, actes, paiements, séquestres | Livré |
| F2 | Six espaces par rôle : Cockpit, Stock & Lots, Dossiers & Actes, Coffre Notaire, Finance & TVA, Paramètres | Livré |
| F3 | Options, liste d'attente, relances notaire préparées et journalisées, sans envoi externe | Livré |
| F4 | VEFA : profils d'échéancier paramétrables (total 100 %), appels de fonds, prénotation, alertes permis/garantie | Livré |
| F5 | Chèques/effets, remises en banque, impayés, reste à recouvrer ventilé | Livré |
| F6 | Suivi TF lot par lot, quote-parts exactes, journal foncier append-only | Livré |
| F7 | Portail acquéreur FR/AR par jeton (empreinte SHA-256 seule stockée), demandes SAV | Livré |
| F8 | Documents générés FR/AR/bilingues figés avec SHA-256 | Livré |
| F9 | CIN chiffrée AES-256-GCM, masquée, révélation motivée journalisée (loi 09-08) | Livré |
| F10 | Centre d'alertes interne unifié, acquittement journalisé, aucun envoi externe | Livré (1.9.0) |
| F11 | Exports comptables par période CSV/XLSX (ventes, encaissements, TVA, séquestres) | Livré (1.9.0) |
| F12 | Import lots CSV/XLSX contrôlé en deux temps, modèles fournis | Livré |
| F13 | Idempotence généralisée (import, échéancier, appels) : relance = 0 doublon prouvé | En cours (P1) |
| F14 | Écran anomalies, statuts fins d'appels de fonds, relances configurables | En cours (P1) |
| F15 | Recherche globale Ctrl+K, EN, RTL applicatif complet | À faire (P2) |
| F16 | Allocations agences, vitrine publique, WhatsApp consenti | À faire (P3) |

## Non fonctionnelles

| # | Exigence | Statut |
|---|---|---|
| N1 | Règles métier et habilitations côté serveur, refus par défaut | Livré (ABAC partiel) |
| N2 | Isolation multi-société RLS + FK composites ; preuve 0 fuite API/SQL/exports/portail | Partiel, preuve En cours (P1) |
| N3 | Montants `numeric` exacts, jamais FLOAT en comptabilité | Livré |
| N4 | Anti-double-vente transactionnel ; un seul hold vivant par lot en base | Partiel, base En cours (P1) |
| N5 | Audit trail auteur/date, avant/après sur corrections | Livré (partiel : DELETE non audité) |
| N6 | Sauvegarde chiffrée par société + restauration ; hors-site 3-2-1-1-0 | Partiel (local), hors-site À faire |
| N7 | Secrets hors dépôt, scan secrets avant push, dépôt privé avant données réelles | Procédure dans docs/GATE-EXPLOITATION.md ; repo encore public au 2026-12-26 |
| N8 | TOTP second facteur ; passkeys en cible | TOTP Livré, passkeys À faire |
| N9 | WCAG 2.2 AA, responsive, Core Web Vitals | Non démontré |
| N10 | Objectif 0 DH/mois d'infrastructure au démarrage (Neon/Cloudinary gratuits, limites connues) | Cible, seuils à surveiller |

## Hors périmètre

ERP chantier, locatif, syndic, comptabilité complète, Excel comme base
transactionnelle, loi codée en dur depuis des articles secondaires.
