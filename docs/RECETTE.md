# Recette technique du 22 décembre 2026

**Résultat local** — 52 tests réussis, aucune erreur et aucun test ignoré sur l’exécution de référence. Node.js 24.24.0, PostgreSQL 17.12 éphémère, Next.js 16.5.3 et TypeScript 5.9.3 sous Linux. Les tests sont rejouables via `npm run verify`. Ils réinitialisent exclusivement des bases temporaires. Le [journal de contrôle](verification.txt) contient les résultats et les routes compilées.

| Scénario | Résultat observé |
| --- | --- |
| Installation et compilation | `npm ci` sur copie propre, typage et compilation de production terminés |
| Migrations | Quatre migrations appliquées. Seconde exécution sans perte |
| Mode local persistant | Un projet ajouté est retrouvé après arrêt et redémarrage, sans doublon du stock initial. Une pièce est relue et son empreinte vérifiée. |
| Reprise locale | Restauration physique de la base temporaire à l’arrêt. Comparaison des données et contrôle SHA-256 des fichiers fictifs conservés séparément. La restauration distante reste à tester. |
| Contrôles de migration | Refus de deux bases ou points de connexion Neon incompatibles et d’un rôle disposant de CREATEROLE. URLs Neon simulées. |
| Concurrence | Huit ouvertures du même lot. Un seul dossier et un acquéreur conservés |
| Appareils | Refus avant approbation, rejet d’un code périmé, contrôle de la société et de la liste privée, déconnexion, reconnexion, révocation, puis refus après désactivation et réactivation |
| Application compilée | Essai HTTPS local avec certificat vérifié, validation du premier administrateur par le terminal, cinq rôles, refus du titre en double et de la disponibilité non confirmée |
| Comptes | Une seule méthode de connexion par adresse. Comptes inconnus et désactivés refusés |
| Cloisonnement | Compte multi-société, requêtes inter-sociétés et notifications testés |
| Actes | Ordre, validation unique, réception, références d’expédition, clôture, résiliation et réouverture du lot |
| Retards | Seuil paramétrable (30 jours par défaut), dépassement, relance et arrêt du décompte à réception |
| Options et liste d’attente | Option bloquante, expiration automatique, proposition au candidat suivant, acceptation/refus, conversion en dossier (tests/reservations.test.ts) |
| Relances préparées | Préparation en lot des relances dues, dédoublonnage par cycle, journal, abandon motivé, aucun envoi externe |
| PDF | Ticket de dépôt Cloudinary généré hors réseau, contrôle local de contenu, refus d’un fichier différent et d’un lien périmé |
| Comptabilité | Séquestre, déblocage, double déblocage refusé, TVA et contrôle du prix |
| Fichiers | Import CSV et XLSX, annulation d’un import en doublon, colonnes typées et archivées, export Excel relu et comparé |
| Contrôle d’import | Le premier envoi laisse le stock inchangé. Les changements de projet ou de prix, les titres en double, le statut vendu et la confirmation manquante sont refusés. |
| TF mère | Lignes d’un autre projet, statut vendu et modèle incomplet refusés. Contrôle du TF mère sur toutes les lignes CSV et XLSX puis confirmation et relecture des lots. |
| Accès au site | Contrôle d’un serveur HTTPS local avec certificat temporaire, origine de retour, méthode unique, cookie anti-CSRF, HSTS et refus de lecture anonyme. |
| Reprise chiffrée | Restauration de 18 tables, 745 lignes et 53 PDF fictifs. Extraction hors ligne vérifiée sans identifiants de services. Refus des pièces absentes ou altérées, de la mauvaise clé et d’une autre société. |
| Contrôle PostgreSQL | Démarrage refusé si le déclencheur des actes est désactivé, si l’accès aux lots est élargi ou si l’index anti-double vente omet les brouillons. |
| Modèle de référence | Trois lots fictifs importés sur PostgreSQL temporaire, 146,82 m² et 1 450 000,00 DH. Zéros des titres préservés, SHA-256 journalisé et second import refusé. |
| Contrôle du fichier | Rejet des identifiants Excel numériques, des lignes masquées, des dates et des formules. Un changement du fichier après le premier contrôle invalide la confirmation HTTPS. |
| PDF distant simulé | Métadonnées, confirmation, lecture signée et journalisation. Rejet des écarts de type, version, taille et empreinte. Le test depuis le serveur réel reste à effectuer. |
| Accès partagé | Chemin /domaine.html vérifié sous HTTPS en local. Deux utilisateurs distincts voient le même projet après enregistrement et le signal reste limité à la société. |
| Sauvegarde automatique | Une copie chiffrée créée au démarrage local a été restaurée dans un second processus. La minuterie de production est livrée séparément. |
| Volume, essai complémentaire | Contrôle de 2 000 lots fictifs, confirmation, export XLSX et relecture de 1 900 001 000 DH. Le fichier de 2 001 lots est rejeté. |
| Services | Rôle propriétaire rejeté sur PostgreSQL temporaire. Réponses Cloudinary simulées pour tester l’empreinte et le refus de livraison anonyme. |
| Production | Contrôles de séparation des secrets, adresses PostgreSQL, HTTPS, préparation isolée et refus du droit de suppression |
| Journal | Tentatives de suppression et de vidage rejetées |
| TF, portail, documents, 09-08 | Éclatement et quote-part exacte plafonnée à 100 %, journal foncier, CIN chiffrée/masquée/révélée selon les rôles, consentement portail puis avancement/échéances/documents/SAV, lien révoqué et expiré refusés, document bilingue figé SHA-256 partagé puis annulé, export masqué et anonymisation refusée si dossier actif (tests/lot5.test.ts) |
| Navigateur | Six onglets consultés. Filtre de projet de 96 à 24 lots, 5 dossiers en retard. Ajout d’un lot temporaire, brouillon commercial, retrait du disponible et lecture par le service juridique |

Le contrôle `npm audit` sur le fichier de verrouillage n’a remonté aucune alerte après correction des dépendances transitoires d’ExcelJS. Ce résultat ne remplace pas un audit de sécurité de l’application.

## Vérifications avant le premier dossier réel

- [ ] Appliquer les migrations sur une base Neon de recette, vérifier les privilèges du rôle d’exécution et reproduire le test de concurrence et d’isolement sur deux sociétés.
- [ ] Tester sur le site HTTPS cible un administrateur, un utilisateur autorisé, un navigateur inconnu, la désactivation en cours de session et la récupération après perte du dernier navigateur.
- [ ] Charger un PDF sans données personnelles vers Cloudinary, vérifier le refus de lecture publique, la remise signée, l’intégrité et l’expiration du lien applicatif.
- [ ] Tester le serveur cible, HTTPS, la transmission SSE, le déploiement retenu, les sauvegardes et une restauration isolée. Valider l’image Docker si elle est retenue pour le serveur.
- [ ] Régler, sous la responsabilité de la société, les paramètres de résiliation et de remboursement, les taux et l’exigibilité de TVA, les profils d’accès et la conservation des pièces. L’outil est utilisé sans validation métier externe ; ses paramètres ne remplacent pas un notaire, un expert-comptable ni un conseil juridique.
- [ ] Exécuter un essai métier complet par rôle avec les fichiers Excel de recette puis rapprocher les totaux avec la comptabilité.

Les tests automatisés utilisent des données fictives et un serveur temporaire. La validation du compte documentaire de destination est indépendante de ces tests.
