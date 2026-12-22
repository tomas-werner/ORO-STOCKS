# Préparer les lots disponibles

Utiliser le [classeur Excel vierge](../public/ORO_STOCKS_Referentiel.xlsx) ou le [modèle CSV](../public/modele-lots-valide.csv). Travailler sur une copie privée hors du dépôt. Le fichier public doit rester vide. Une grille complète contenant plusieurs statuts doit être rapprochée séparément avant de produire le fichier d’import.

## Renseigner le classeur

Dans **Projet et guide**, indiquer la société détentrice, le projet, la ville, le TF mère, la date de validation de l’état du stock et la base des prix en DH (HT ou TTC). Ces informations servent au rapprochement humain. Le logiciel lit uniquement la première feuille. Il conserve le prix fourni sans conversion fiscale. Confirmer avec la direction financière que la base est celle retenue pour le projet.

Dans **Lots disponibles**, conserver la ligne des en-têtes et saisir une ligne par lot dès la ligne 2. Un seul projet et un seul TF mère par fichier. Les exemples ci-dessous sont fictifs.

| Champ | Exemple | Règle |
|---|---|---|
| Lot | A-001 | Code unique dans le projet, en texte |
| TF individuel | 001245/03 | Titre propre au lot, unique dans la société, en texte |
| Type | Appartement | Appartement, Commerce ou Parking |
| Surface (m²) | 78,50 | Positive, deux décimales au maximum |
| Prix de base | 750000,00 | Prix total positif du lot en DH, deux décimales au maximum |
| Disponibilité | Disponible | Uniquement si la remise en vente est autorisée |
| TF mère | 000810/03 | Identique au titre du projet, en texte |

Exclure les réservations, compromis, ventes, blocages et cas à vérifier. Une date de vente vide ne prouve aucune disponibilité. Pour une résiliation, confirmer la réintégration avant tout ajout. Conserver les lignes exclues dans un état privé distinct. Le bâtiment et l’étage restent facultatifs et se gèrent dans les colonnes personnalisées après import. Éviter les renseignements personnels et bancaires. Limites de 2 000 lots et 5 Mo. Coller les valeurs seules, sans masquer les lignes ni les colonnes.

## Contrôler sans importer

Une fois les dépendances installées, exécuter sur le poste de préparation la commande suivante avec le chemin du fichier privé et le TF mère attendu.

```sh
npm run stock:check -- "/chemin/prive/lots.xlsx" "000810/03"
```

La commande vérifie la structure, les sept champs, les titres et les doublons internes. Sans le dernier argument, elle compare les TF mère du fichier entre eux uniquement. Le contrôle affiche le nombre de lots par type, les totaux de surface et de prix ainsi que le SHA-256 du fichier. Il ne consulte ni la base ni le registre foncier. Une erreur entraîne une sortie non nulle. Garder les résultats sur un poste privé.

## Confirmer dans l’application

Dans **Stock & Lots**, sélectionner le projet puis contrôler le fichier. Comparer les totaux et l’empreinte au document validé. Le serveur recherche aussi les titres et codes déjà en base. Toute modification du fichier, même un nouvel enregistrement du classeur, peut changer l’empreinte et imposer un nouveau contrôle. Confirmer les lots disponibles dans les dix minutes. L’écriture des lots et la trace d’import sont atomiques. L’administrateur retrouve le projet, le nombre de lots, la surface, le montant et l’empreinte dans le journal. Archiver le fichier original séparément. L’empreinte permet de comparer deux fichiers, sans attester la validation par la société.
