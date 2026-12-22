# ORO-STOCKS · Accès de l’équipe

## Présenter le produit

Ouvrir le fichier **domaine.html** du ZIP dans un navigateur. Les six espaces présentent des exemples fictifs en lecture seule. La visite fonctionne hors ligne avec ses polices et son logo intégrés. Si la messagerie affiche seulement le premier écran, télécharger le fichier puis l’ouvrir dans un navigateur avec JavaScript activé. Les comptes visibles emploient des adresses d’exemple. La présentation ne donne aucun accès au serveur.

## Travailler à plusieurs

Sur le serveur configuré, le chemin **/domaine.html** donne accès à l’application Next.js. Communiquer à tous la même URL HTTPS, par exemple `https://stock.example.ma/domaine.html` après remplacement par le domaine réel. Garder NEXTAUTH_URL limité à l’origine du site. Ne pas copier le fichier de présentation sur le serveur web à cette adresse.

1. L’administrateur déclare l’adresse de chaque personne et son rôle dans Paramètres → Utilisateurs. Il approuve chaque nouveau navigateur après avoir vérifié l’identité de la personne.
2. Chaque collaborateur ouvre le lien et saisit sa propre adresse. Il choisit la société et le projet concernés. Il retrouve les données accessibles à son rôle.
3. Après validation d’une écriture, le serveur notifie les utilisateurs de la même société lorsque REALTIME_URL est configurée. La fenêtre active recharge aussi les données toutes les 20 secondes, au retour au premier plan et à la reconnexion. L’heure de dernière actualisation apparaît dans le menu. Les formulaires non enregistrés restent locaux.
4. Si les informations paraissent anciennes, contrôler la connexion, la société, les filtres et l’heure affichée, puis utiliser Actualiser. Les opérations déjà confirmées sur le serveur sont la référence.

Les mises à jour du logiciel nécessitent le déploiement d’une nouvelle version sur le serveur unique. Un changement sur GitHub seul ne met pas à jour le site des utilisateurs. Après le déploiement, recharger la page.

## Protéger les données

En exploitation, prévoir une sauvegarde par société chaque jour à 02 h 15 UTC, avec vérification par restauration. Contrôler le résultat tous les matins. Garder une copie sur un second support privé, distinct de la machine, avec la clé conservée séparément. La copie hors site doit être organisée par le responsable du serveur. Voir le [guide de restauration](SAUVEGARDE.md) et les [conditions de démarrage](PRODUCTION.md).
