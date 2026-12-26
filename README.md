# ORO-STOCKS

[Structure, opérations et décisions de livraison](docs/LIVRAISON.md)

Gestion multi-société des lots, dossiers notariés et encaissements pour la promotion immobilière au Maroc. La version **1.9.0 (lot 8) est fusionnée dans `main`** (comme la 1.8.0 avant elle) : centre d'alertes interne unifié sans envoi externe, exports comptables par période CSV/XLSX et nettoyage des orphelins encadré, après le TOTP branché, l'annulation encadrée d'une résiliation et le séquestre tracé de la 1.8.0, le tout paramétrable par société. La branche `oro-stocks-1.10.0-p1` porte la 1.10.0 P1 (idempotence, concurrence, anomalies, Ctrl+K, thème sombre), à fusionner après CI verte. Avant toute donnée réelle : clore le [gate exploitation](docs/GATE-EXPLOITATION.md). Avant toute migration sur une base existante : sauvegarde vérifiée, puis `npm run db:migrate` (voir docs/SAUVEGARDE.md et docs/PRODUCTION.md).

Documents maîtres : [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md), [REQUIREMENTS.md](REQUIREMENTS.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DATA_MODEL.md](DATA_MODEL.md), [DECISIONS.md](DECISIONS.md), [ROADMAP.md](ROADMAP.md), [BACKLOG.md](BACKLOG.md), [CHANGELOG.md](CHANGELOG.md), [TEST_REPORT.md](TEST_REPORT.md), [DEPLOYMENT.md](DEPLOYMENT.md), [USER_GUIDE.md](USER_GUIDE.md).

Consulter le [guide de l’équipe](docs/EQUIPE.md). La présentation autonome est générée dans `.local/visite/domaine.html` avec `npm run build:preview`. Le site partagé expose le chemin `/domaine.html` après déploiement. La recette Linux durable sauvegarde automatiquement au démarrage puis toutes les 24 heures.

## Référentiel des lots

Télécharger le [modèle Excel vierge](public/ORO_STOCKS_Referentiel.xlsx) et suivre le [guide de préparation et de contrôle hors ligne](docs/REFERENTIEL.md).

## Site partagé

Suivre le [guide de production Linux](docs/PRODUCTION.md). La commande `npm run check:production` vérifie la configuration privée, les droits PostgreSQL et la lecture du témoin Cloudinary. La commande `npm run production` renouvelle ces vérifications avant de lancer le serveur derrière HTTPS. Une fois le site démarré, lancer `npm run check:site` pour contrôler son domaine depuis le serveur.

Consulter le [guide de sauvegarde et de reprise](docs/SAUVEGARDE.md) pour créer une copie chiffrée par société, programmer le service Linux et tester la récupération hors ligne.

## Installation locale durable

Sous Linux, utiliser un compte ordinaire avec Node.js 24 et npm. Depuis le répertoire du projet, exécuter la commande suivante.

```sh
bash demarrer-linux.sh
```

Ouvrir [http://localhost:3000](http://localhost:3000). Le premier démarrage installe les dépendances. Les démarrages suivants retrouvent la base et les PDF du même compte système. Le lancement manuel équivalent est `npm ci` puis `npm run local`. Arrêter le serveur avec Ctrl+C et attendre sa fermeture avant un nouveau démarrage.

**Connexion locale** — saisir `orostocks.demo.admin@gmail.com` sans mot de passe. Dans **Paramètres → Utilisateurs → Ajouter**, indiquer le nom, l’adresse, le rôle et le statut du compte. Pour essayer un autre profil, se déconnecter et saisir son adresse. Les comptes d’essai utilisent les noms `admin`, `daf`, `juridique`, `comptable` et `commercial` dans le format `orostocks.demo.nom@gmail.com`.

Ce mode sans vérification d’identité est réservé à la recette locale avec données fictives. Toute personne ayant accès au poste et connaissant une adresse active peut emprunter son rôle. Ne pas exposer ce serveur sur le réseau ni y saisir de dossiers réels. La simulation par sélecteur de rôle reste réservée à `npm run demo`.

**Site partagé** — l’administrateur autorise chaque nouveau navigateur dans sa société. Les accès suivants se font par adresse seule sur ce navigateur. La connexion utilise uniquement la liste privée et les navigateurs approuvés. Consulter le [guide du premier accès](docs/DEPLOIEMENT.md) pour le premier administrateur, la validation et la révocation.

Sauvegarder le dossier complet `~/.oro-stocks/recette-v1` après arrêt du serveur, sur un support privé protégé. Il contient PostgreSQL 17, ses identifiants locaux et les PDF. Pour restaurer sur une plateforme identique, arrêter le serveur, déplacer le dossier existant en lieu sûr puis remettre la copie à son emplacement d’origine avec les droits du propriétaire. Ne jamais archiver ce dossier dans Git. Une seule instance par compte et par répertoire de données.

Pour une session jetable distincte, utiliser `npm run demo`. Pour l’exploitation avec les comptes réels, suivre le [guide de déploiement](docs/DEPLOIEMENT.md).

La visite en lecture seule présente 96 lots, 36 dossiers et 4 programmes fictifs. Lancer `npm run build:preview` pour produire la visite dans `.local/visite`. Le dépôt de PDF, les écritures et les exports Excel sont disponibles dans l’application Next.js.

## Contrôler le stock avant import

Dans **Stock & Lots**, choisir le projet et télécharger le modèle proposé. Le [modèle du site partagé](public/modele-lots-valide.csv) comporte sept colonnes et ne contient aucune donnée fictive. Le [modèle local](public/modele-lots.csv) comporte des exemples. Le bouton **Contrôler le fichier** affiche la référence du projet, le TF mère, le nombre de lots et les totaux de surface et de prix. Vérifier ces chiffres et la disponibilité de chaque lot sur un état approuvé avant de cocher la confirmation. Seul **Confirmer l’import** ajoute les lots. Un lot dont le statut est incertain reste hors du fichier.

Les [règles d’import](docs/EXPLOITATION.md) précisent les formats acceptés. La commande de [contrôle des services](docs/DEPLOIEMENT.md) vérifie Neon et Cloudinary.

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
| `app/api/` | Routes Next.js App Router, accès par adresse, exports, notifications et documents |
| `lib/server/` | Autorisations, transactions, import, Cloudinary et contrôle d’intégrité |
| `db/schema.ts` | Correspondance Drizzle des tables et colonnes |
| `db/migrations/` | SQL de référence, clés inter-sociétés, sécurité par ligne, triggers, notifications |
| `scripts/` et `tests/` | Initialisation, données fictives et recette automatisée sur PostgreSQL |
| `public/modele-lots-valide.csv` | Modèle de production pour un projet et un seul TF mère |
| `public/modele-lots.csv` | Exemples fictifs réservés à la recette locale |
| `.github/workflows/controle.yml` | Vérifications proposées à chaque push ou pull request |
| `.github/workflows/gitleaks.yml` | Scan secrets Gitleaks à chaque push ou pull request |
| `design/`, `contracts/`, `integrations/` | Contrats de couche documentaires, sans déplacement de code |
| `licences/` | Mentions des composants adaptés et des polices intégrées |

## Documentation

- [Gate exploitation avant données réelles](docs/GATE-EXPLOITATION.md)
- [Point d'entrée documentation spécialisée](docs/README.md)
- [Réutilisation des projets GitHub et versions contrôlées](docs/GITHUB.md)
- [Déploiement sur un serveur Next.js avec Neon, validation des appareils et Cloudinary](docs/DEPLOIEMENT.md)
- [API, habilitations, règles métier et limites](docs/EXPLOITATION.md)
- [Résultats de recette et essais à réaliser sur les services externes](docs/RECETTE.md)
