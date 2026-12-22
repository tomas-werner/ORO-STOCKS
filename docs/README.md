# Documentation ORO-STOCKS

Point d'entrée unique. Les documents spécialisés restent la référence de leur
domaine ; en cas de divergence, ce fichier et le code font foi.

## Lire selon le besoin

- Métier et référentiel : [REFERENTIEL.md](REFERENTIEL.md)
- Livraison, matrice des droits et décisions ouvertes : [LIVRAISON.md](LIVRAISON.md)
- Équipe et accès : [EQUIPE.md](EQUIPE.md)
- Déploiement : [DEPLOIEMENT.md](DEPLOIEMENT.md), [PRODUCTION.md](PRODUCTION.md)
- Exploitation et limites connues : [EXPLOITATION.md](EXPLOITATION.md)
- Sauvegarde et restauration : [SAUVEGARDE.md](SAUVEGARDE.md)
- Recette : [RECETTE.md](RECETTE.md), journal [verification.txt](verification.txt)
- GitHub et licences tierces : [GITHUB.md](GITHUB.md)

## Feuille de route vers la production

Branche `oro-stocks-production`, jamais de poussée directe sur `main`.

- [x] Lot 1 fiabilité : corrections encadrées prix/surface lot, prix/acquéreur
  dossier, montant paiement, avec rôle, motif et trace d'audit avant/après ;
  archivage projet/notaire/vue ; polices dédupliquées ; LICENSE ; cette page.
- [x] Lot 2 vente : options avec expiration automatique, liste d'attente par lot
  avec proposition au candidat suivant, relances notaire préparées et
  journalisées (aucun envoi externe sans fournisseur intégré).
- [ ] Lot 3 VEFA : échéancier paramétrable par jalons, appels de fonds,
  garde-fous permis/garantie, prénotation dès 50 % payé. Aucun pourcentage
  légal en dur : paramètres configurables et alertes.
- [ ] Lot 4 encaissements : chèques en portefeuille, remises en banque, reste à recouvrer.
- [ ] Lot 5 différenciation : suivi TF lot par lot, portail acquéreur,
  documents FR/AR, CIN chiffrée et masquée (loi 09-08).
- [ ] Lot 6 production : pagination serveur, contrôle PDF renforcé, nettoyage
  des orphelins, recette réelle, checklist déploiement, second facteur.

## Règles de correction (lot 1)

- Lot : DAF/JURIDIQUE/ADMIN, lot non disponible réservé DAF/ADMIN.
- Dossier : DAF/ADMIN, prix corrigé jamais inférieur aux paiements ni à
  l'indemnité retenue, dossier résilié exclu.
- Paiement : DAF/COMPTABLE/ADMIN, paiement encaissé réservé DAF/ADMIN,
  TVA recalculée, total jamais supérieur au prix convenu.
- Chaque correction exige un motif et écrit une entrée `CORRECTION` au journal
  d'audit avec valeurs avant/après.
- Archivage : refusé si des dossiers DRAFT/ACTIVE existent ; un projet ou un
  notaire archivé ne reçoit plus de nouveau lot/dossier ; les vues archivées
  disparaissent des listes et sont restaurées en réenregistrant le même nom.

## Règles de vente (lot 2)

- Règles paramétrables par société (Paramètres → Règles de vente, ADMIN/DAF) :
  durée d'option par défaut (7 j), durée maximale (30 j), fenêtre de
  proposition en liste d'attente (3 j), seuil de relance notaire (30 j),
  objet et modèle de relance avec variables {notaire}, {lot}, {projet},
  {acte}, {acquereur}, {envoi}, {jours}. Ce sont des règles commerciales,
  pas des délais légaux.
- Option : une seule option active par lot (index partiel), prix et dépôt
  prévu, expiration automatique à chaque lecture et avant chaque action
  d'option/dossier, prolongation bornée par le maximum et tracée,
  annulation motivée, conversion en dossier reprenant l'acquéreur.
  Un dossier direct est refusé sur un lot sous option ou avec liste
  d'attente en cours.
- Liste d'attente : inscription uniquement si le lot n'est pas librement
  réservable, ordre d'arrivée, un candidat proposé à la fois pendant la
  fenêtre paramétrée ; acceptation = pose d'option, refus/expiration =
  proposition immédiate au suivant. La libération d'un lot (expiration,
  annulation, résiliation validée) déclenche la proposition.
- Relances notaire : préparation en lot des relances dues ou à l'unité,
  texte rendu depuis le modèle, dédoublonnage par acte et cycle
  d'envoi/relance, journal consultable (Paramètres → Relances préparées et
  fiche dossier), abandon motivé. Aucun envoi externe : `sent_at` et
  `provider` restent nuls en base tant qu'un fournisseur n'est pas intégré
  dans un lot ultérieur ; déclarer `NOTIFICATION_PROVIDER` ne déclenche
  aucun envoi.
- Le commercial voit les lots disponibles et ceux sous option ou liste
  d'attente (statut et prix), pour gérer son pipeline ; les lots engagés
  dans un dossier restent masqués ; le comptable ne voit ni
  options ni relances préparées.
- Migration `006_options_waitlist_notifications.sql` : 4 tables
  (business_settings, reservation_options, waitlist_entries,
  prepared_notifications), RLS, audit, index partiels et déclencheurs de
  garde. Les sauvegardes antérieures au lot 2 restent restaurables
  (nouvelles tables comptées à zéro).
