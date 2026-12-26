# ORO-STOCKS — Journal des versions

Format inspiré de Keep a Changelog. Dates : livraison dans `main` quand
connue, sinon lot. Le détail fonctionnel par lot est dans `docs/README.md`.

## [1.14.0] — P3 extension commerciale + correctifs audit (2026-12-26)

- Quatre drapeaux société fermés par défaut (migration 016) : allocations
  agences, file EOI, vitrine publique, brouillons WhatsApp. Activation
  explicite par société, sous sa responsabilité, sans validation externe.
- Allocations agences non bloquantes (expiration dérivée, aucune exclusivité,
  aucun effet sur le lot), attribution unique par dossier à taux/base figés,
  commission acquise seulement sur encaissé débloqué (`payments.is_released`,
  jamais chèque portefeuille ni séquestre non débloqué), règlements
  append-only plafonnés à l'acquis (garde base + idempotence).
- File EOI campagne horodatée (rang, séquence), anti-doublon par empreinte de
  contact, sans acompte, sans droit, sans réservation.
- Vitrine opt-in société (slug) + lot, prix opt-in séparé, projection liste
  blanche sans TF/client/UUID, 404 uniforme (`/vitrine/[slug]`,
  `/api/vitrine/[slug]`).
- Brouillons WhatsApp réservés au consentement finalité WHATSAPP : aucun
  envoi, aucun lien wa.me, `provider`/`sent_at` structurellement nuls.
- Correctifs audit : purge récursive des secrets imbriqués à l'export
  (access_id, fingerprint, google_sub…), fraîcheur du PV à la terminaison et
  `recordPv` interdit sur checklist terminée, bornes `listDelivery`,
  idempotence création SAV et import confirmé + en-tête client
  `Idempotency-Key`.
- UI minimale fonctionnelle : onglet Commercial (préférences), dialogues P3,
  section fiche lot/dossier. RLS FORCE, FK composites, row_version, audit,
  grants `scripts/database.ts` complétés.
- Correctif schéma/sauvegarde : `scripts/guards.ts`, `scripts/checks.ts` et
  la sauvegarde/restauration couvrent désormais les 49 tables (013 à 016
  incluses, politiques et déclencheurs vérifiés, règlements append-only sans
  droit UPDATE) ; grants fiscal/passkeys complétés dans
  `scripts/database.ts`. Les tables 013-015 étaient absentes de ces listes
  depuis 1.10-1.13 (sauvegarde incomplète, contrôle aveugle).
- Aucune base de production, aucun secret, aucune vraie donnée, VEFA jamais
  en dur ; ne remplace pas un notaire, un expert-comptable ni un conseil
  juridique.

## [1.13.0] — Accessibilité, i18n, exercice souple (2026-12-26)

- Socle i18n FR/EN/AR typé : shell traduit, sélecteur de langue, direction RTL, portail acquéreur EN ajouté, formats Intl MAD/date.
- WCAG : lien d'évitement, aria-current, navigation étiquetée, contrastes focus/avertissement corrigés, cibles 40 px, prefers-reduced-motion, erreur toast en alerte sans disparition automatique. AA complet non certifié sans lecteur d'écran.
- Performance : Workspace, Dialogs, Preferences et palette en chargement différé ; encaissé par dossier agrégé en SQL.
- Exercice souple migration 015 : création sans chevauchement, clôture référence totaux + SHA-256, réouverture motivée, export comptable par exercice, aucun blocage d'écriture.
- Passkeys en cible : tables identifiants/défis, drapeau fermé par défaut, TOTP conservé, activation après recette HTTPS réelle.
- Montée actions GitHub Node 24 préparée dans docs/GITHUB.md, workflows non touchés faute de permission Workflows.
- Aucune base de production, aucun secret, aucune vraie donnée.

## [1.12.0] — Branchements autonomie (2026-12-26)

- Simulation d'import branchée avant contrôle signé : erreurs et doublons ligne par ligne, zéro écriture.
- Export complet anti-lock-in branché en ZIP société, DAF/ADMIN, journalisé, secrets retirés, livraison/SAV inclus.
- Actions et UI dossier checklist/livraison/SAV branchées : création, points, transitions row_version, PV SHA-256, paramètres société.
- Aucune base de production, aucun secret, aucune vraie donnée.

## [1.11.0] — P2 autonomie (branche, 2026-12-26)

- Simulation d'import reconstructeur ligne par ligne zéro écriture, export complet anti-lock-in manifeste + CSV secrets retirés (branchement route/UI restant).
- Reporting écoulement/recouvrement/trésorerie prévisionnelle hypothèses affichées, affiché au Cockpit finance.
- Checklist dossier/livraison et SAV léger migration 014, PV SHA-256, paramètres société (branchement actions/UI dossier restant).
- Aucune base de production, aucun secret, aucune vraie donnée.

## [1.10.0] — P1 intégrité, idempotence, structure (branche, 2026-12-26)

- Idempotence génération d'échéancier et émission d'appel (clé + empreinte, 0 doublon, 409 si contenu différent), row_version optimiste, vue anomalies stock branchée au centre d'alertes, audit avant/après, statuts fins dérivés, relances d'appels configurables sans envoi externe, migration 013.
- Ctrl+K recherche globale, bouton recherche visible, tokens design étendus, thème sombre, « nd » explicite dans les tableaux et fiches.
- Documents maîtres, gate exploitation préparé, contrats de couches design/contracts/integrations, workflow Gitleaks.
- Aucune base de production touchée, aucun secret, VEFA jamais en dur.

## [Non livré] — 1.10.0 P1 (branche `oro-stocks-1.10.0-p1`)

En cours au 2026-12-26 : intégrité, isolation, idempotence (voir
`ROADMAP.md`). Lot C documentation : documents maîtres, gate exploitation,
dossiers de contrat `design/`, `contracts/`, `integrations/`, scan secrets
documenté. Aucune fonctionnalité P1 n'est annoncée livrée ici.

## [1.9.0] — Lot 8, fusionné dans `main` le 2026-12-24

- Centre d'alertes interne unifié (appels de fonds, chèques impayés, options
  expirantes, relances préparées, TF en retard, VEFA/recouvrement),
  acquittement journalisé, aucun envoi externe.
- Exports comptables par période CSV/XLSX (ventes, encaissements, TVA,
  séquestres), mention « ne remplace pas un expert-comptable ».
- Nettoyage des orphelins encadré (admin, motif, confirmation, audit,
  jamais automatique).
- Migration 012 (paramètres société alertes/exports/orphelins).

## [1.8.0] — Fusionné dans `main` le 2026-12-24

- TOTP branché à la connexion : enrôlement interface, secret chiffré,
  anti-rejeu, repli administrateur.
- Annulation encadrée d'une résiliation (rôle, motif, audit, paramètres).
- Déblocage tracé du séquestre après résiliation.
- Migration 011.

## Lots 1 à 7 (avant 1.8.0)

- Lot 7 Autonomie : onboarding première société, aide FR/AR, modèles
  documents/profils VEFA/vues par rôle.
- Lot 6 Production : pagination serveur bornée, PDF sans contenu actif,
  rapport d'orphelins lecture seule, TOTP préparé.
- Lot 5 : suivi TF, portail acquéreur FR/AR, documents FR/AR, CIN chiffrée.
- Lot 4 : chèques/effets, remises en banque, impayés, reste à recouvrer.
- Lot 3 : VEFA paramétrable, appels de fonds, prénotation.
- Lot 2 : options, liste d'attente, relances notaire préparées.
- Lot 1 : corrections encadrées avec audit, archivages.
- Socle initial (étiquette historique `v1.0.10`) : stock, dossiers notariés,
  coffre PDF, finance/TVA, accès par navigateur approuvé.
