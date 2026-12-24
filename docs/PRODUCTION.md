# ORO STOCKS 1.0.10 · Ouverture du site partagé

Le site partagé demande un navigateur approuvé pour chaque couple adresse et société. Le lanceur Linux de recette et ses comptes fictifs restent séparés. Les quatre migrations existantes sont conservées et vérifiées par empreinte. Les anciens champs d’identité de la base restent en place pour préserver l’historique. Aucune connexion par fournisseur externe n’est proposée.

## 1. Préparer la base depuis un poste privé

Utiliser Node.js 24 et npm. Sur une copie réservée à l’administration, suivre [la préparation PostgreSQL](DEPLOIEMENT.md) avec le fichier privé `.env`. Sauvegarder la base (copie vérifiée, voir SAUVEGARDE.md) puis exécuter `npm run db:migrate`. Pour une base créée avant les lots 1 à 8, les migrations `005` à `011` s'appliquent dans l'ordre en une seule exécution ; ne jamais les lancer sans sauvegarde vérifiée préalable ni sur une base de production sans fenêtre de maintenance. La livraison du code ne touche aucune base de production. Lancer `npm run db:init` uniquement pour une nouvelle société, avec son nom exact et l’adresse du premier administrateur. Ne jamais charger le jeu de démonstration dans la base métier.

Conserver le secret de session dans un gestionnaire de secrets et utiliser la même valeur sur le poste de préparation et le serveur. Le changement de ce secret invalide les autorisations. Sauvegarder séparément les paramètres et les originaux des PDF. Les sauvegardes de la base couvrent les références et les empreintes des documents.

## 2. Installer le serveur Linux

Utiliser une copie distincte du projet sans `.env` ni secrets de migration. Sous le compte de service non privilégié, avec Node.js 24, npm et OpenSSL disponibles dans le PATH, préparer le projet depuis sa racine.

```sh
npm ci
npm run verify
umask 077
cp -n .env.runtime.example .env.runtime
chmod 600 .env.runtime
```

Renseigner les valeurs privées dans `.env.runtime` avant la suite. Les contrôles portent sur les points suivants.

- `NEXTAUTH_URL` contient l’origine HTTPS exacte du site, sans chemin ni barre finale. Remplacer le domaine fictif du modèle.
- `AUTH_SECRET` contient une valeur aléatoire forte, par exemple la sortie de `openssl rand -base64 48`. Ne pas ajouter de variables supplémentaires dans ce fichier.
- `DATABASE_URL` utilise le rôle applicatif sur le point de connexion Neon mutualisé, avec `sslmode=verify-full`. `REALTIME_URL` est facultative. Si elle est renseignée, utiliser la même base, la même branche et le même rôle, en connexion directe.
- Indiquer le compte Cloudinary et les trois références du PDF témoin fictif. Le témoin doit rester accessible en mode raw/authenticated. Les identifiants doivent permettre la lecture des métadonnées via l’API Admin. La version, le type, la taille et l’empreinte sont contrôlés avant le démarrage. Vérifier les références dans [le guide de contrôle](DEPLOIEMENT.md). L’empreinte attendue vient du fichier original.

```sh
npm run check:production
npm run production
```

Le contrôle exige un fichier privé appartenant au compte qui lance le processus. Il refuse les variables de préparation, un rôle administrateur, un accès aux tableaux de préparation, la suppression des lots, une protection par ligne incomplète ou un échec du témoin documentaire. Il compare aussi les 37 politiques de sécurité, les 59 déclencheurs attendus et les définitions de dix-huit index métier avec la version PostgreSQL 17 testée. En cas de changement de version ou de schéma, vérifier ces définitions avant la mise à jour. Le lanceur répète ce contrôle avant chaque démarrage et ouvre uniquement 127.0.0.1 sur le port configuré. Un incident Neon ou Cloudinary peut donc bloquer un redémarrage. Vérifier les deux services avant une maintenance. Les clés de chiffrement CIN (`CIN_ENCRYPTION_KEY`) et TOTP (`TOTP_ENCRYPTION_KEY`), 32 octets base64, sont facultatives au démarrage mais obligatoires avant d'enregistrer une CIN ou d'enrôler un second facteur ; les conserver hors du dépôt et prévoir leur rotation (`CIN_ENCRYPTION_KEY_PREVIOUS`, `TOTP_ENCRYPTION_KEY_PREVIOUS`) comme des secrets de production. Sans clé TOTP, un second facteur déjà activé bloque la connexion de la société concernée jusqu'à restauration de la clé ou réinitialisation par un administrateur. Les paramètres du témoin ne sont pas transmis au processus web.

## 3. Mettre en place HTTPS et le redémarrage

Les modèles de [service Linux](../deploy/oro-stocks.service) et de [mandataire Nginx](../deploy/oro-stocks.nginx.conf.example) sont à adapter. Le modèle suppose un utilisateur et un groupe orostocks, une installation dans /opt/oro-stocks et un répertoire .next/cache existant et accessible en écriture au service. Le fichier privé reste en mode 0600. Utiliser un certificat valide, remplacer le domaine et vérifier que le port Nginx correspond au lanceur. Adapter la limite de requêtes aux postes partageant une même adresse réseau.

Valider le service avec `systemd-analyze verify` et la configuration serveur avec `nginx -t` avant activation. Vérifier le domaine, la chaîne de certificats et les cookies dans les navigateurs réellement utilisés. Conserver le port Next.js hors réseau public. Le lancement manuel et le service utilisent le même port, donc arrêter le lancement manuel avant d’activer le service.

### Vérification du site en service

Une fois Next.js et le mandataire actifs, lancer `npm run check:site` depuis la racine du serveur en tant que propriétaire du fichier `.env.runtime`. Le serveur doit résoudre le nom du site et pouvoir joindre son adresse HTTPS. Cette commande effectue uniquement des lectures sans authentification. Elle vérifie la chaîne de certification et le nom de domaine, la page d’accueil ORO STOCKS, les en-têtes HSTS et nosniff, la méthode de connexion par adresse, son URL de retour, le cookie anti-CSRF et le refus HTTP 401 sans mise en cache sur `/api/data`. Une erreur provoque un code de sortie non nul. Contrôler aussi le site depuis le poste d’un utilisateur et réaliser l’essai du PDF après connexion.

## 4. Autoriser les premiers appareils

1. Saisir l’adresse administrateur sur le site. Copier le code de ce navigateur.
2. Sur le poste privé de préparation, exécuter `npm run access:approve` et coller le code dans l’invite. Revenir au site et continuer.
3. Dans **Paramètres → Utilisateurs**, ajouter les collaborateurs et leur rôle. Avant **Autoriser**, vérifier l’identité du demandeur par un canal connu. L’adresse et le code à eux seuls ne prouvent pas qui demande l’accès.
4. Tester la reconnexion, puis la révocation d’un navigateur témoin. En cas de perte du dernier appareil administrateur, reprendre les deux premières étapes sur le nouveau poste et révoquer l’ancien.

## 5. Décider de l’ouverture métier

- Vérifier les cinq rôles sur la société cible, le dépôt et la relecture d’un PDF fictif, son empreinte et le refus d’un accès public.
- Suivre le [guide de sauvegarde par société](SAUVEGARDE.md). Vérifier les sauvegardes périodiques et la restauration dans un environnement isolé. Restaurer les documents et rapprocher leurs empreintes. Ne jamais remplacer la branche principale pendant un exercice.
- Suivre le [contrôle du référentiel](REFERENTIEL.md) avant l’import. Renseigner le TF mère du projet et le statut Disponible pour chaque ligne validée. Charger uniquement les lots dont la disponibilité est explicitement confirmée. Garder les ventes, compromis et titres ambigus en préparation. Comparer les totaux de surface et de prix au référentiel signé.
- Contrôler les soldes, la TVA, les séquestres, les résiliations avec paiements et les exports. L’outil est utilisé sans validation métier externe : ces paramètres sont réglables par la société, sous sa responsabilité, et ne remplacent pas un notaire, un expert-comptable ni un conseil juridique.
- Conserver le dernier paquet et sauvegarder avant toute évolution. En cas d’incident, suspendre les écritures, contrôler la copie restaurée et contrôler le retour avant tout changement de branche.

Les tests sur la boucle locale utilisent un certificat éphémère. Le certificat du site, les comptes client et le réseau cible font l’objet d’une recette distincte.

## 6. Première activation groupée sur Linux

Pour une installation neuve utilisant exactement les chemins et les comptes des modèles, le script [activer-linux.sh](../deploy/activer-linux.sh) regroupe l’activation du serveur et de la sauvegarde. Il nécessite systemd, Python 3, runuser et Node.js 24 disponibles dans les chemins système. Préparer les deux installations de la même version, les comptes de service, le build, le certificat, le mandataire HTTPS et la [configuration de sauvegarde](SAUVEGARDE.md). Vérifier que TENANT_ID correspond à la société à protéger. Pour plusieurs sociétés, prévoir un service de sauvegarde par société. Les deux fichiers privés doivent indiquer la même connexion applicative et le même compte Cloudinary.

Sur le serveur préparé, depuis la copie du code contrôlée par l’administrateur système, exécuter avec les droits d’administration `bash /opt/oro-stocks/deploy/activer-linux.sh`. Utiliser cette commande pour la première activation, avant de démarrer manuellement le serveur. Elle vérifie la configuration, lance une première sauvegarde avec restauration, active la minuterie quotidienne et démarre Next.js. Si le test HTTPS de la page principale et du chemin /domaine.html échoue à plusieurs reprises, le service web est arrêté. Les modèles ne provisionnent ni nom de domaine ni certificat.

Après succès, suivre le [guide de l’équipe](EQUIPE.md) et tester les rôles depuis deux postes avant ouverture. Conserver les données de test hors de la société réelle.
