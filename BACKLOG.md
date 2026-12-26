# ORO-STOCKS — Backlog

État au 2026-12-26, issu de l'audit contre le standard des repos.
Priorité : P1 avant P2 avant P3. Rien ci-dessous n'est livré sauf mention.

## P1 — 1.10.0 intégrité, isolation, échéanciers (implémenté sur branche, CI à confirmer)

- [ ] Anti-double-vente en base : un seul hold vivant par lot.
- [ ] Écran anomalies.
- [ ] Isolation multi-sociétés RLS FORCE + rôle runtime NOBYPASSRLS, tests
      0 fuite API/SQL/exports/portail/cache.
- [ ] Moteur d'échéancier pur, idempotent, décimal exact, retard dérivé.
- [ ] Clés d'idempotence généralisées (import, échéancier, appels).
- [ ] Statuts fins d'appels de fonds, PDF SHA-256.
- [ ] Relances configurables, journal des promesses.
- [ ] Audit et sauvegarde prouvés (restauration isolée, compteurs identiques).

## Gate exploitation (avant données réelles)

- [ ] Cases de `docs/GATE-EXPLOITATION.md` : sauvegarde, migrations réelles,
      secrets, recette Neon/Cloudinary/HTTPS, restauration, dépôt privé.

## P2 — 1.11.0 autonomie quotidienne

- [ ] Import reconstructeur Excel : simulation et rapport d'erreurs.
- [ ] Export complet anti-lock-in.
- [ ] Vues par rôle, shell Ctrl+K, WCAG 2.2 AA, RTL applicatif, EN.
- [ ] Reporting écoulement/recouvrement en tableaux structurés.
- [ ] Trésorerie prévisionnelle, hypothèses affichées.
- [ ] Checklist dossier de vente paramétrable.
- [ ] Livraison/SAV léger, PV SHA-256.
- [ ] Onboarding société autonome de bout en bout.

## P3 — 1.12.0 extension commerciale

- [ ] Allocations agences avec expiration, commission sur encaissé.
- [ ] File de lancement EOI horodatée.
- [ ] WhatsApp consenti opt-in prouvé, templates Meta, coût assumé.
- [ ] Vitrine lots publique (champs publiés seulement).
- [ ] Portail acquéreur enrichi, publication sélective.

## Dette / écarts connus

- [ ] `lib/server/actions.ts` multi-responsabilités à découper par domaine.
- [ ] OpenAPI versionné + diff CI.
- [ ] Design system : catalogue, tokens complets, thème sombre.
- [ ] Passkeys/WebAuthn ; tests BOLA/BFLA nommés ; ASVS L2 à démontrer.
- [ ] Sauvegarde hors-site 3-2-1-1-0 et rétention définie.
- [ ] `any` réapparus (Portal.tsx, tests) à résorber.
