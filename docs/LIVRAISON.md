# ORO STOCKS · Fiche de livraison et de décision

**Version 1.0.10 · 22 décembre 2026 · Recette locale et préparation du site partagé**

Le périmètre couvre le stock immobilier, le suivi des dossiers notariés, les justificatifs et les règlements. Le monogramme doré a été redessiné d’après la référence fournie. L’interface reprend le vert profond, le noir, l’or et l’ivoire. Voir le [guide de l’équipe](EQUIPE.md).

## Organisation retenue pour la recette

Une société regroupe les projets. Chaque projet porte un titre foncier mère. Un lot appartient à un projet et possède un code, un titre individuel, un type, une surface et un prix de base. La grille peut regrouper les lots par bâtiment et étage à partir de colonnes personnalisées facultatives.

Chaque dossier rattache un lot, un acquéreur et un notaire. Il contient les actes successifs et les paiements. Chaque PDF est associé à un acte. Les hypothèques et mainlevées concernent le lot. Un seul dossier ouvert peut bloquer le même lot. Une résiliation validée libère le lot et conserve le dossier précédent.

| Espace | Opérations à montrer |
| --- | --- |
| Cockpit | Choisir le projet, consulter les dossiers en signature, en attente, reçus ou en retard, les soldes, le séquestre et les alertes |
| Stock & Lots | Importer le modèle, ouvrir la fiche lot, filtrer, basculer en grille, choisir les colonnes, enregistrer une vue et exporter |
| Dossiers & Actes | Rechercher par lot, client ou notaire, suivre les dates, enregistrer une relance, déposer les pièces et valider les actes |
| Coffre Notaire | Vérifier les pièces, consulter ou télécharger un PDF autorisé |
| Finance & TVA | Saisir un versement, libérer un séquestre, vérifier solde et TVA, exporter |
| Paramètres | Gérer les projets, notaires, comptes, champs, vérifier les intégrations et consulter le journal |

Le filtre « Retards » recoupe les statuts en signature et en attente. Il ne faut pas additionner ces quatre indicateurs. Une vue consolidée des retards avec les soldes par notaire a été évoquée et reste à confirmer. Les relances peuvent être préparées en lot depuis un modèle paramétrable et journalisées ; elles ne déclenchent aucun envoi externe tant qu’un fournisseur n’est pas intégré.

## Ajouter, consulter, modifier et supprimer

Les accès par rôle sont détaillés dans [Exploitation](EXPLOITATION.md). Cette matrice décrit les actions réellement disponibles dans l’application complète. La visite statique est en lecture seule.

| Objet | Ajouter | Consulter | Modifier | Supprimer ou retirer |
| --- | --- | --- | --- | --- |
| Projet et notaire | Admin | Selon rôle | Fiche par admin | Suppression et archivage absents |
| Appareil | Admin avec code communiqué | Admin | Nom à la création | Révocation par société, historique conservé |
| Utilisateur | Admin | Admin | Nom, rôle et activation par adresse e-mail | Désactivation, historique conservé |
| Lot | Saisie ou import par juridique ou admin | Le commercial voit le disponible | Données personnalisées et hypothèque. Identité, prix de base et surface sans éditeur après création | Aucune suppression |
| Dossier et acquéreur | Brouillon par commercial, juridique ou admin | Selon rôle | Suivi et champs personnalisés. Pas de correction générale du prix ou de l’acquéreur | Résiliation documentée avant clôture, validée par DAF ou admin |
| Acte et PDF | Juridique ou admin | Juridique, DAF, admin | Suivi avant validation. PDF enregistré non remplaçable directement | Pièce conservée |
| Paiement | Comptable ou admin | Finance selon rôle | Déblocage du séquestre | Ni effacement ni correction du montant |
| Colonne personnalisée | Admin | Selon rôle | Libellé et ordre | Archivage réversible |
| Vue personnelle | Utilisateur autorisé | Son propriétaire | Réenregistrer sous le même nom | Suppression non disponible |
| Journal | Automatique | Admin, activité selon profil | Interdit | Interdit |

## Réutilisation du code

Deux adaptations sous licence MIT sont décrites avec leurs versions dans [le comparatif des cinq dépôts](GITHUB.md). PropDesk a servi au regroupement des lots. Tablecn a fourni un utilitaire pour les tailles d’écran. Le reste des tableaux s’appuie sur TanStack Table. Les trois autres dépôts ont servi de références. Les règles notariales, les contrôles d’accès par société, la réservation transactionnelle, le coffre et les traitements de séquestre sont développés dans ORO STOCKS.

## Décisions confirmées et points ouverts

1. Les six espaces sont conservés. Bâtiment et Étage restent facultatifs. La base interne sert de référence pour le rapprochement avec le relevé notarial. La grille de commercialisation validée doit confirmer les titres, surfaces, prix et disponibilités avant import.
2. Les actions actuelles sont conservées suivant la matrice ci-dessus. Les actes validés, paiements et traces restent conservés.
3. Confirmer le calcul des retards à partir de la dernière relance ou de l’envoi à défaut. Décider si le regroupement par notaire fait partie de la livraison.
4. Faire valider les prix et paiements TTC, les taux par opération, le traitement des séquestres et les résiliations avec paiements par la DAF et le juridique. Les remboursements restent à rapprocher séparément.
5. Installation durable retenue. La connexion partagée passe par les navigateurs approuvés par un administrateur. Identifier la société, les projets, les notaires, les adresses autorisées et leurs cinq profils, le domaine et les environnements de recette. Conserver tous les secrets hors du dépôt.

## Étapes jusqu’à la remise

1. Présenter les six espaces avec les 96 lots fictifs. Pour les écritures, exécuter le parcours décrit dans [README](../README.md) sur la base locale persistante de recette.
2. Valider les décisions ci-dessus. Ne modifier que les points confirmés, sans ajouter de module.
3. Effectuer un import témoin puis rapprocher les quantités, titres et montants avec le fichier source. Contrôler les droits de chacun des cinq profils.
4. Contrôler la base Neon dédiée et Cloudinary privé avec `npm run check:services`, puis autoriser le premier navigateur selon [le guide](DEPLOIEMENT.md). Vérifier l’isolement entre deux sociétés, le refus d’une adresse inconnue et l’expiration de l’accès au PDF.
5. Rejouer [la recette](RECETTE.md), y compris la résiliation et l’export Excel. Vérifier la restauration et le serveur HTTPS avant les données réelles. Obtenir l’accord du client sur les résultats avant ouverture.
