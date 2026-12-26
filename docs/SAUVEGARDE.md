# ORO STOCKS · Sauvegarder et vérifier une société

Le serveur de sauvegarde lit les 49 tables métier de la société désignée avec le rôle applicatif dans une transaction PostgreSQL en lecture seule. Elle conserve les vues de chaque utilisateur, les autorisations des appareils, le journal et les PDF liés aux actes. Elle exclut les autres sociétés, les fichiers de préparation, les objets Cloudinary sans acte, les secrets serveur et les rôles PostgreSQL. Les copies antérieures au lot 2 (14 tables) et au lot 3 (25 tables) et au lot 4 (27 tables), au lot 5 (34 tables) et aux lots P1/P2/1.13 (41 tables) restent restaurables : les tables ajoutées ensuite comptent alors pour zéro ligne. Prévoir une configuration et une copie par société. Conserver séparément les originaux, la préparation, les secrets, la clé de sauvegarde et le code de la version utilisée.

Chaque copie est complète. Le programme charge une table à la fois en mémoire puis télécharge chaque PDF et vérifie son SHA-256. Les fichiers et le manifeste sont chiffrés avec AES-256-GCM. Les noms de fichiers révèlent les noms des tables et les identifiants techniques des actes. Garder le dossier privé. La lecture Cloudinary consomme du trafic. Mesurer sa consommation et l’espace disque avant de programmer la tâche. Aucune ancienne copie n’est supprimée automatiquement.

## 1. Préparer une machine de confiance

Utiliser un compte Linux non privilégié dédié, ici `orobackup`, et une installation séparée dans `/opt/oro-stocks-backup` avec Node.js 24 et `npm ci` complet. Exclure les fichiers .env de l’application et de migration. Exécuter `npm run verify` pour tester le PostgreSQL embarqué. Réserver un volume protégé pour les copies et suffisamment d’espace temporaire pour les restaurations. Préparer les répertoires ci-dessous en tant qu’administrateur sur une installation neuve.

```sh
install -d -o orobackup -g orobackup -m 0700 /etc/oro-backup /var/lib/oro-backup
```

Sous le compte orobackup, depuis la racine du projet, créer la clé une seule fois. La perte de cette clé empêche la récupération des copies. Conserver un double dans un coffre distinct, hors de la machine.

```sh
umask 077
(set -C && openssl rand -hex 32 > /etc/oro-backup/backup.key)
cp -n deploy/backup.env.example /etc/oro-backup/backup.env
chmod 600 /etc/oro-backup/backup.env /etc/oro-backup/backup.key
```

Renseigner le [modèle privé](../deploy/backup.env.example) copié hors du dépôt. Utiliser l’UUID exact de la société dans `TENANT_ID`, la connexion Neon mutualisée du rôle applicatif avec `sslmode=verify-full` et les paramètres Cloudinary. Pour identifier la société sur le poste d’administration, ouvrir une session PostgreSQL avec le rôle applicatif, en remplaçant l’adresse dans la requête suivante. Confirmer le nom affiché avant de retenir l’UUID.

```sql
BEGIN READ ONLY;
SELECT set_config('app.email','admin@example.org',true);
SELECT tenant_id FROM users WHERE email='admin@example.org' AND is_active AND role='ADMIN';
-- Reprendre un UUID retourné ci-dessus.
SELECT set_config('app.tenant','UUID_DE_LA_SOCIETE',true);
SELECT id,name FROM tenants;
ROLLBACK;
```

## 2. Créer et contrôler

```sh
npm run backup:create -- /etc/oro-backup/backup.env
```

La commande crée un nouveau dossier, restaure dans une base locale éphémère, compare les lignes y compris la TVA recalculée, rapproche les pièces et vérifie les empreintes des fichiers relus. Elle écrit le marqueur VERIFIE uniquement après réussite. Les contrôles de reprise n’utilisent jamais ce marqueur comme preuve et refont les vérifications. En cas d’échec, conserver la dernière bonne copie. Un dossier incomplet peut rester sur disque. Examiner les droits, la configuration, les quotas, le stockage et les journaux avant de réessayer.

## 3. Programmer sur Linux

Les modèles [service](../deploy/oro-backup.service) et [minuterie](../deploy/oro-backup.timer) proposent un passage quotidien à 02 h 15 UTC, avec rattrapage au redémarrage. Adapter les chemins et vérifier le montage du volume. Pour une première installation, depuis la racine du projet avec les droits système, tester le service puis activer la minuterie seulement après succès.

```sh
systemd-analyze verify deploy/oro-backup.service deploy/oro-backup.timer
install -m 0644 deploy/oro-backup.service deploy/oro-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start oro-backup.service && systemctl enable --now oro-backup.timer
systemctl list-timers oro-backup.timer
journalctl -u oro-backup.service -n 25
```

Surveiller les échecs et l’âge de la dernière copie. Conserver une copie vérifiée sur un support séparé. Définir la durée de conservation avec le responsable métier. Aucun service n’est activé par le téléchargement du projet.

## 4. Tester ou récupérer hors ligne

Sur un poste privé, utiliser la même version et les dépendances déjà installées. Un fichier privé contenant uniquement TENANT_ID et KEY_FILE suffit. Utiliser des chemins absolus, des fichiers en mode 0600 et des répertoires en mode 0700 appartenant au compte courant, hors du code. Remplacer le nom du dossier de copie dans l’exemple.

```sh
COPIE=/var/lib/oro-backup/oro-DOSSIER_A_VERIFIER
npm run backup:verify -- /etc/oro-backup/backup.env "$COPIE"
```

Pour récupérer les données lisibles après contrôle, préparer un espace de reprise privé sur un volume chiffré, distinct du dossier de sauvegarde.

```sh
npm run backup:recover -- /etc/oro-backup/backup.env "$COPIE" /mnt/reprise-privee
```

La commande crée un sous-dossier neuf avec 14 fichiers JSON, les PDF nommés par UUID d’acte et un manifeste de correspondance. Ces fichiers sont **en clair**. Interdire leur publication. En cas d’arrêt brutal, protéger aussi les répertoires temporaires ou partiels. Le programme ne remplace aucune base distante et ne republie aucun PDF.

En cas d’incident, suspendre les écritures et préserver la source. Pour une reprise complète, restaurer d’abord dans une branche isolée depuis un [instantané Neon](https://neon.com/docs/guides/backup-restore) si disponible. Rapprocher les changements ultérieurs et les PDF avec la copie récupérée. Si seule la copie logique subsiste, la réintégration sur une nouvelle base et la remise en place des objets Cloudinary restent des opérations d’administration. Revoir les droits et révoquer les appareils obsolètes avant de basculer le trafic. Obtenir la validation des soldes, des ventes et des actes.

## Recette locale durable

Le lanceur Linux effectue automatiquement une copie chiffrée des données fictives au démarrage puis toutes les 24 heures après la fin de la précédente, tant que le processus reste ouvert. Une erreur au démarrage empêche l’ouverture. Une erreur ultérieure est signalée au terminal et suivie d’une nouvelle tentative une heure plus tard. Chaque copie fait l’objet d’une restauration isolée et d’un contrôle des PDF. Les copies sont dans ~/.oro-stocks/sauvegardes et les paramètres de récupération dans ~/.oro-stocks/cles. Conserver une copie séparée de ces clés. La vérification hors ligne utilise la commande backup:verify avec le fichier .env correspondant à la société et le dossier de copie. Surveiller l’espace disponible. Cette copie locale est indépendante de la sauvegarde du serveur partagé et de la préparation privée du référentiel.

## Avant toute migration (005 à 011)

Avant `npm run db:migrate` sur une base existante, dans cet ordre :
1. Créer une sauvegarde par société (`npm run backup:create`) et la
   vérifier (`npm run backup:verify`), restauration isolée comprise.
2. Conserver hors dépôt les secrets du serveur (`AUTH_SECRET`,
   `CIN_ENCRYPTION_KEY`, `TOTP_ENCRYPTION_KEY` et leurs rotations) : la
   sauvegarde ne les contient pas, et sans eux CIN et TOTP chiffrés sont
   illisibles.
3. Lancer `npm run db:migrate` pendant une fenêtre de maintenance ; les
   migrations 005 à 011 s'appliquent dans l'ordre, une seule fois chacune
   (empreintes dans `ps_migrations`).
4. Contrôler connexion, journal d'audit et un dossier témoin avant de
   rouvrir les écritures.

La livraison du code 1.8.0 ne touche aucune base de production : la
migration 011 ne s'applique qu'à l'exécution explicite de `db:migrate`
par l'exploitant, après sauvegarde vérifiée.
