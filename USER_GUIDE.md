# ORO-STOCKS — Guide utilisateur

État au 2026-12-26, version 1.9.0. Guide d'équipe détaillé :
`docs/EQUIPE.md`. Aide contextuelle FR/AR dans chaque espace de
l'application et dans le portail acquéreur.

## Les six espaces

| Espace | Pour quoi |
|---|---|
| Cockpit | Alertes unifiées, dossiers en signature/attente/retard, soldes, séquestre, onboarding première société |
| Stock & Lots | Grille et fiches lots, import contrôlé, options, liste d'attente, vues et exports |
| Dossiers & Actes | Dossiers, actes notariés, échéanciers VEFA, appels de fonds, documents FR/AR, portail acquéreur |
| Coffre Notaire | Pièces PDF vérifiées (SHA-256), consultation autorisée |
| Finance & TVA | Paiements, séquestres, chèques et remises, reste à recouvrer, exports |
| Paramètres | Sociétés, utilisateurs et rôles, règles de vente, VEFA, TF, loi 09-08, alertes, exports comptables, connexions |

## Parcours type

1. Importer les lots depuis le modèle contrôlé (deux temps : contrôler,
   puis confirmer) après validation de la grille de commercialisation.
2. Poser une option ou ouvrir un dossier (acquéreur, notaire, prix) ; le lot
   engagé ne peut plus être réservé.
3. Suivre les actes : compromis, acte de vente, expédition ; déposer les PDF.
4. Émettre les appels de fonds selon le profil VEFA de la société ; saisir
   paiements et chèques ; débloquer le séquestre au crédit bancaire.
5. Partager le portail acquéreur (lien personnel, révocable) et les documents.
6. Traiter les alertes du Cockpit ; exporter la comptabilité par période.

## Règles à connaître

- Paramètres VEFA, TVA, séquestres, délais : réglables par la société sous
  sa responsabilité. L'outil ne remplace ni un notaire, ni un
  expert-comptable, ni un conseil juridique.
- Aucun envoi externe : relances et alertes sont préparées/affichées dans
  l'outil, jamais envoyées automatiquement.
- CIN masquée partout ; révélation réservée et motivée.
- Mode local sans mot de passe : recette avec données fictives uniquement,
  jamais exposé sur le réseau.
