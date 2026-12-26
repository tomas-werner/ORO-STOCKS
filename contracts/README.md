# Contracts — contrat de couche

Dossier documentaire ajouté en lot C (2026-12-26), **sans déplacement de
code**. Les contrats réels vivent aujourd'hui dans les schémas Zod, les
types partagés (`lib/shared.ts`, `lib/model.ts`) et les routes `app/api/`.

## Contrat

- Toute entrée API est validée côté serveur (Zod) ; le client n'est jamais
  cru pour les habilitations ni pour les montants.
- Habilitations vérifiées côté serveur à chaque opération, refus par
  défaut, isolation par société (`tenant_id`) sur chaque lecture/écriture.
- Montants en décimal exact (`numeric`), avec unité et date ; jamais FLOAT.
- Erreurs explicites et actionnables ; jamais « pas de données » sur un
  échec.
- Idempotence : clés dédiées `(société, opération, clé)` en cible P1 ;
  absentes à ce jour, relance 0 doublon non prouvée.
- OpenAPI versionné + diff CI : absent à ce jour (écart connu, BACKLOG).
  En attendant, tout changement de route ou de schéma se documente dans
  `docs/EXPLOITATION.md` et `CHANGELOG.md` dans le même lot.
