# ORO STOCKS

[Structure, opérations et décisions de livraison](docs/LIVRAISON.md)

Gestion multi-société des lots, dossiers notariés et encaissements pour la promotion immobilière au Maroc. La version 1.0.1 est un MVP à installer et à valider sur vos comptes de recette.

**Démarrage local en trois commandes** — installer Node.js 24 et npm, puis ouvrir le dossier contenant ce fichier.

```sh
npm ci
npm test
npm run demo
```

Ouvrir [http://localhost:3000](http://localhost:3000). Sur Linux, lancer la démonstration sous un utilisateur ordinaire. Le premier lancement nécessite le téléchargement des dépendances npm. PostgreSQL 17 démarre automatiquement en local, avec un mot de passe aléatoire et un port libre. Le sélecteur en bas à gauche permet de simuler les cinq métiers. Les comptes Gmail sont fictifs et liés à des identifiants locaux. Les PDF sont générés sur place.

**Attention.** Le mode de démonstration est éphémère. Son arrêt supprime ses données et ses fichiers de test. Utiliser uniquement des informations fictives. Pour des données durables, suivre le [guide de déploiement](docs/DEPLOIEMENT.md).

La visite en lecture seule présente 96 lots, 36 dossiers et 4 programmes fictifs. Lancer `npm run build:preview` pour produire la visite dans `.local/visite`. Le dépôt de PDF, les écritures et les exports Excel sont disponibles dans l’application Next.js.

## Premier essai conseillé

1. Dans **Stock & Lots**, ouvrir la grille puis choisir un appartement disponible. Lancer **Nouveau dossier** avec un acquéreur fictif, un notaire et un prix.
2. En rôle **Commercial**, vérifier que le bien ne peut plus être réservé. En rôle **Juridique**, retrouver le brouillon dans **Dossiers & Actes**.
3. Démarrer le compromis. Ouvrir à nouveau la fiche pour renseigner les dates, la référence et déposer un PDF de test. Le dépôt ne valide pas l’acte.
4. Valider le compromis, puis l’acte de vente. Pour l’expédition, renseigner aussi l’enregistrement, le reçu DGI et la référence ANCFCC. Le dossier passe alors à l’état clôturé.
5. Pour tester une résiliation, choisir un autre dossier en cours. Le service juridique prépare la demande. La DAF ou l’administrateur en valide la pièce et le lot redevient disponible.
6. Dans **Finance & TVA**, saisir un paiement sous séquestre puis le débloquer à la date du crédit bancaire. Contrôler le solde de l’acquéreur et l’onglet Paiements du classeur Excel.
7. Dans **Paramètres**, ajouter une colonne de lot, renseigner sa valeur depuis la fiche, enregistrer une vue, puis exporter le stock. Les colonnes masquées sont exclues de la feuille principale. Un archivage conserve les valeurs historiques.

## Structure

| Emplacement | Contenu |
| --- | --- |
| `app/` et `components/` | Six espaces, menus par rôle, grille, tableaux TanStack, fiches et formulaires |
| `app/api/` | Routes Next.js App Router, OAuth, exports, notifications et documents |
| `lib/server/` | Autorisations, transactions, import, Cloudinary et contrôle d’intégrité |
| `db/schema.ts` | Correspondance Drizzle des tables et colonnes |
| `db/migrations/` | SQL de référence, clés inter-sociétés, sécurité par ligne, triggers, notifications |
| `scripts/` et `tests/` | Initialisation, données fictives et recette automatisée sur PostgreSQL |
| `public/modele-lots.csv` | Modèle CSV pour importer sur un seul projet |
| `.github/workflows/controle.yml` | Vérifications proposées à chaque push ou pull request |
| `licences/` | Mentions des composants adaptés et des polices intégrées |

## Documentation

- [Réutilisation des projets GitHub et versions contrôlées](docs/GITHUB.md)
- [Déploiement sur un serveur Next.js avec Neon, OAuth et Cloudinary](docs/DEPLOIEMENT.md)
- [API, habilitations, règles métier et limites](docs/EXPLOITATION.md)
- [Résultats de recette et essais à réaliser sur les services externes](docs/RECETTE.md)
