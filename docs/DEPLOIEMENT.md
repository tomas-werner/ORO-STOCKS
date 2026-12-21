# Installation durable

## 1. Préparer PostgreSQL

Créer une base dédiée dans un projet Neon de recette. Choisir un rôle propriétaire pour les migrations et un rôle applicatif distinct. Par exemple, créer le rôle applicatif avec SQL en étant connecté comme propriétaire, et lui attribuer un mot de passe aléatoire via un gestionnaire de secrets ou la commande interactive de psql.

```sql
CREATE ROLE oro_stocks_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT CONNECT ON DATABASE oro_stocks TO oro_stocks_runtime;
```

Les URL directe et mutualisée doivent indiquer le même nom de base et viser la même branche Neon. Le script contrôle les noms de domaine Neon usuels et refuse les rôles propriétaires ou dotés de droits de création de rôles, de bases ou de réplication. Adapter le nom de la base. Dans psql, la commande `\password oro_stocks_runtime` demande le mot de passe sans l’écrire dans le script. Ne pas attribuer au rôle applicatif de droits propriétaires ou d’appartenance à un rôle administrateur.

Copier `.env.example` vers `.env` sur le poste de préparation. Remplir les champs avec les valeurs de recette. Les quatre URL doivent viser le bon environnement.

| Variable | Utilisation |
| --- | --- |
| `DIRECT_URL` | URL directe du propriétaire pour les scripts de migration et de création de société uniquement |
| `DATABASE_URL` | URL avec hôte `-pooler` du rôle applicatif pour les transactions |
| `REALTIME_URL` | URL directe du même rôle applicatif pour les notifications PostgreSQL. Facultative |
| `NEXTAUTH_URL` | Origine publique exacte du serveur Next.js, par exemple `https://stock.example.ma`, sans chemin |

Utiliser les paramètres TLS recommandés par le fournisseur. Les deux connexions applicatives ne doivent pas avoir le droit de contourner la sécurité par ligne. Le script de migration vérifie le rôle de `DATABASE_URL` et lui accorde les droits nécessaires.

```sh
npm ci
npm run db:migrate
npm run db:init
```

Renseigner `ADMIN_EMAIL` avec le compte Gmail de l’administrateur réel autorisé et `COMPANY_NAME` avec la raison sociale avant `db:init`. Ce script crée une nouvelle société et son administrateur. Chaque société a son propre enregistrement de compte. Pour une deuxième société, modifier les deux valeurs et relancer uniquement `db:init`. Les migrations peuvent être rejouées et leur empreinte est vérifiée. Sauvegarder la base avant toute évolution de schéma.

Le chargement `npm run db:seed` est volontairement réservé à une base jetable vide nommée `oro_stocks_demo`. Le mode `npm run demo` l’effectue déjà dans une instance jetable. Ne pas utiliser les comptes de démonstration pour l’exploitation.

## Contrôler les services sans OAuth

Après les migrations et avant la création du premier compte, exécuter `npm run check:services` depuis la racine du projet. Les valeurs sont lues depuis le fichier privé `.env` ou l’environnement. Aucun identifiant Google ni accès propriétaire ne sont nécessaires.

- Le contrôle PostgreSQL utilise `DATABASE_URL` en lecture seule. Il vérifie le rôle, les droits sur les 13 tables, la sécurité par ligne, les restrictions de modification du journal et la présence de l’index unique partiel.
- Pour Cloudinary, renseigner les trois variables `CLOUDINARY_*` et les paramètres d’un PDF fictif déjà déposé en raw/authenticated. Utiliser pour `CHECK_PDF_ID` le public_id complet sous `immo/` avec son extension, pour `CHECK_PDF_VERSION` le numéro de version sans préfixe et pour `CHECK_PDF_SHA256` les 64 caractères hexadécimaux produits par `sha256sum temoin.pdf`. Le contrôle compare le PDF signé à cette empreinte et exige un refus HTTP 401, 403 ou 404 sur les deux URL sans signature.
- Les contrôles sont indépendants. Une configuration incomplète ou un échec produit un code de sortie non nul. Aucun fichier n’est créé sur le compte. Retirer les trois variables `CHECK_PDF_*` du processus web. L’essai du parcours de dépôt et de l’expiration du lien applicatif reste à faire avec un utilisateur authentifié.

## 2. Activer les connexions réelles

1. Dans Google Cloud, créer un client OAuth de type application web et configurer l’écran de consentement. Enregistrer exactement `https://stock.example.ma/api/auth/callback/google` avec le domaine retenu. Pour le serveur de développement utiliser `http://localhost:3000/api/auth/callback/google`. Compléter `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET`. En mode test, inscrire les comptes de test côté Google.
2. Générer localement un secret avec `openssl rand -base64 48` puis l’affecter à `AUTH_SECRET`. Utiliser le même secret sur toutes les instances. Seules les adresses Gmail vérifiées et actives sont acceptées. L’identifiant Google est associé à l’adresse au premier accès.
3. Dans un environnement Cloudinary réservé à la recette, autoriser la prise en charge des PDF et la remise authentifiée des ressources raw. Remplir `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` et `CLOUDINARY_API_SECRET`. Contrôler les restrictions de distribution de PDF du compte. Aucun préréglage d’envoi public n’est nécessaire.

## 3. Compiler et démarrer

```sh
npm run verify
npm start
```

Le serveur doit être déployé sur un environnement Node.js acceptant PostgreSQL sur TCP et HTTPS sortant. Garder `DIRECT_URL`, `COMPANY_NAME` et `ADMIN_EMAIL` sur le poste de préparation. Ne transmettre au processus web que les variables applicatives. Ne jamais rendre publiques les variables sensibles avec un préfixe `NEXT_PUBLIC_`.

Le fichier Dockerfile propose un déploiement alternatif avec Node.js 24. Après initialisation de la base, préparer un fichier privé de variables d’exécution en excluant les identifiants de migration, puis utiliser par exemple les commandes suivantes.

```sh
docker build -t oro_stocks:1.0 .
docker run --rm --env-file .env.runtime -p 127.0.0.1:3000:3000 oro_stocks:1.0
```

L’image Docker reste à tester sur l’hôte cible. Le serveur HTTPS doit transférer les en-têtes d’origine, autoriser les corps de requête nécessaires et désactiver la mise en tampon pour `/api/events`. Le flux de notification expire après 50 secondes puis se reconnecte. Prévoir une connexion directe supplémentaire par processus si cette fonction est activée. La lecture de secours est effectuée toutes les 20 secondes en onglet actif.

## 4. Recette et retour arrière

Tester sur un projet isolé avec les scénarios de [recette](RECETTE.md). Vérifier que les fichiers et l’historique sont récupérables, sauvegarder les réglages, tester une restauration puis déployer les migrations avant la nouvelle version. En cas d’échec, revenir à la version précédente du code et isoler la base modifiée. Si la migration n’est pas compatible avec l’ancien code, restaurer sur une branche dédiée et valider avant de rediriger le trafic.

## Références techniques

- [Neon et les connexions mutualisées](https://neon.com/docs/connect/connection-pooling)
- [Sécurité par ligne dans PostgreSQL](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Fournisseur Google de NextAuth](https://next-auth.js.org/providers/google)
- [Envoi de ressources vers Cloudinary](https://cloudinary.com/documentation/upload_images)
- [Contrôle de la diffusion des fichiers](https://cloudinary.com/documentation/control_access_to_media)
