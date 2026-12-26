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
- Gate avant données réelles : [GATE-EXPLOITATION.md](GATE-EXPLOITATION.md)
- Documents maîtres à la racine : `../PROJECT_CONTEXT.md`,
  `../REQUIREMENTS.md`, `../ARCHITECTURE.md`, `../DATA_MODEL.md`,
  `../DECISIONS.md`, `../ROADMAP.md`, `../BACKLOG.md`, `../CHANGELOG.md`,
  `../TEST_REPORT.md`, `../DEPLOYMENT.md`, `../USER_GUIDE.md`

## Feuille de route vers la production

Versions 1.8.0 et 1.9.0 (lot 8) fusionnées dans `main` sur décision du
propriétaire (étiquette `v1.0.10` sur l'ancien `main`). Branche
`oro-stocks-1.10.0-p1` en cours pour la 1.10.0, non livrée. Gate
exploitation à clore avant données réelles : voir GATE-EXPLOITATION.md.

- [x] Lot 1 fiabilité : corrections encadrées prix/surface lot, prix/acquéreur
      dossier, montant paiement, avec rôle, motif et trace d'audit avant/après ;
      archivage projet/notaire/vue ; polices dédupliquées ; LICENSE ; cette page.
- [x] Lot 2 vente : options avec expiration automatique, liste d'attente par lot
      avec proposition au candidat suivant, relances notaire préparées et
      journalisées (aucun envoi externe sans fournisseur intégré).
- [x] Lot 3 VEFA : échéancier paramétrable par jalons chantier, appels de
      fonds, garde-fous permis de construire / garantie d'achèvement en alertes,
      prénotation dès le seuil payé paramétré (50 % par défaut). Aucun
      pourcentage légal en dur : paramètres configurables par société/programme.
- [x] Lot 4 encaissements : chèques et effets en portefeuille avec échéances,
      remises en banque (bordereaux), encaissement créant le paiement, impayés
      et reste à recouvrer ventilé.
- [x] Lot 5 différenciation : suivi TF lot par lot, portail acquéreur,
      documents FR/AR, CIN chiffrée et masquée (loi 09-08).
- [x] Lot 6 production : pagination serveur bornée avec métadonnées,
      contrôle PDF renforcé refusant le contenu actif, rapport d'orphelins
      en lecture seule, second facteur TOTP optionnel préparé, checklist
      recette et déploiement. La recette distante réelle et l'ouverture
      métier restent des décisions d'exploitation, pas du code.
- [x] Version 1.8.0 : TOTP branché à la connexion (enrôlement interface,
      secret chiffré, anti-rejeu, repli administrateur), annulation
      encadrée d'une résiliation (rôle, motif, audit, paramètres) et
      déblocage tracé du séquestre après résiliation, sans validation
      métier externe.
- [x] Lot 7 autonomie : objectif produit « rendre l'utilisateur plus
      autonome ». Onboarding guidé première société reprenable, aide
      contextuelle FR/AR dans chaque espace et le portail, erreurs d'import
      expliquées en langage simple, modèles de démarrage documents
      FR/AR/bilingues, profils VEFA exemples paramétrables et vues par
      défaut par rôle (Paramètres → Autonomie & modèles).

- [x] Lot 8 (1.9.0) : centre d'alertes interne unifié (échéances appels
      de fonds, chèques impayés, options expirantes, relances notaire
      préparées, TF en retard, VEFA/recouvrement), actions directes,
      acquittement journalisé, aucun envoi externe ; exports comptables
      par période CSV/XLSX (ventes, encaissements, TVA, séquestres) avec
      mention « ne remplace pas un expert-comptable » ; nettoyage des
      orphelins encadré depuis le rapport (admin, motif, confirmation
      SUPPRIMER, re-vérification des références, audit, jamais
      automatique). Paramètres société : `alert_horizon_days`,
      `option_alert_days`, `accounting_export_label`,
      `orphan_cleanup_enabled` (migration 012). Preview statique
      étiquetée par version quand PostgreSQL embarqué est refusé
      (`npm run build:preview-static`).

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

## VEFA (lot 3)

- Profils d'échéancier paramétrables par société ou par programme
  (Paramètres → VEFA & jalons, ADMIN/DAF/JURIDIQUE) : lignes libellé,
  pourcentage, déclencheur (signature, jalon chantier, livraison, manuel),
  clé de jalon ; total obligatoirement 100 %, un seul profil actif par
  périmètre, le profil programme prime sur le profil société. Seuils
  modifiables : prénotation (% payé, 50 % par défaut), alertes permis et
  garantie avant expiration (jours), délai de paiement des appels de fonds.
  Aucun pourcentage n'est pré-rempli ni présenté comme légal : ce sont vos
  paramètres contractuels, à valider par votre notaire ; l'application ne
  remplace pas un notaire.
- Échéancier par dossier généré depuis le profil résolu, montants au
  centime (dernière ligne absorbe l'arrondi, somme = prix convenu).
  Régénération possible tant qu'aucun appel n'est émis ; les générations
  remplacées sont annulées, jamais supprimées. Imputation des paiements
  enregistrés dans l'ordre des échéances (FIFO) pour le reste à appeler.
- Jalons chantier par programme (clé, libellé, date prévue) : le constat
  « atteint » (DAF/JURIDIQUE, note de constat) émet les appels de fonds des
  échéances de ce jalon pour les dossiers en cours. Appel manuel possible
  par échéance (DAF/COMPTABLE). Référence séquentielle AF-AAAA-NNNN,
  montant = reste non couvert, échéance = émission + délai paramétré.
  Journal interne uniquement, aucun envoi externe ; annulation motivée
  tracée, l'échéance repasse en prévu.
- Garde-fous permis de construire et garantie d'achèvement par programme
  (numéros, émetteur, montant, dates) : manquant, expiré ou proche de
  l'expiration = alertes au cockpit, en fiche et dans l'onglet VEFA,
  visibles aussi du commercial pour les alertes programme. Alertes
  uniquement, jamais de blocage de vente sur un fondement juridique non
  vérifié.
- Prénotation : alerte dès que paiements enregistrés / prix convenu atteint
  le seuil paramétré ; suivi à demander / demandée / inscrite / sans objet
  avec dates et référence (DAF/JURIDIQUE). Autres alertes : appel en
  retard, jalon atteint non appelé, échéancier absent ou ne totalisant
  plus le prix convenu après correction.
- Migration `007_vefa_schedules_calls.sql` : 7 tables (vefa_profiles,
  vefa_profile_lines, project_compliance, construction_milestones,
  deal_installments, fund_calls, prenotations), RLS, audit, index partiels
  et déclencheurs de garde (activation à 100 %, lignes figées si profil
  actif, échéances et appels immuables hors transitions prévues). Les
  sauvegardes antérieures au lot 3 restent restaurables (nouvelles tables
  comptées à zéro).

## Encaissements (lot 4)

- Chèques et effets en portefeuille par dossier (DAF/COMPTABLE) : numéro,
  banque tirée, tireur éventuel, montant TTC au centime, taux de TVA à
  l'encaissement, dates de réception et d'échéance (future acceptée),
  échéance VEFA couverte facultative. Même numéro sur la même banque :
  un seul instrument vivant par société (index partiel). Plafond en base :
  paiements + instruments vivants (portefeuille, remis, impayés) ne
  dépassent jamais le prix convenu ; la correction de prix et la saisie
  d'un paiement direct respectent le même plafond.
- Un instrument en portefeuille, remis ou impayé couvre le reste à
  recouvrer et les échéances VEFA (imputation paiements puis instruments,
  pas de double appel de fonds) sans compter dans le % payé, la
  prénotation ni la TVA. Seul l'encaissement confirmé crée le paiement
  (encaissé société, référence « Chèque n° · banque », TVA au taux saisi
  à la réception) dans la même transaction.
- Remises en banque : bordereau RB-AAAA-NNNN, banque de dépôt, sélection
  de chèques en portefeuille ou impayés (re-remise), total figé au
  centime. Sort bancaire chèque par chèque : encaissé ou impayé motivé ;
  la remise passe « réglée » quand tout est tranché. Annulation de remise
  possible avant tout sort bancaire (retour portefeuille/impayé) ;
  annulation motivée d'un chèque en portefeuille ou impayé, numéro alors
  réutilisable. Journal interne uniquement, aucun envoi externe.
- Reste à recouvrer par dossier et société : reste, portefeuille, remis,
  impayés, couvert, reste net non couvert, dont échu (impayés, instruments
  échus non remis, appels échus non couverts). Visible en fiche dossier,
  grille Finance (colonnes), cockpit, Paramètres → Chèques & recouvrement
  et export Excel finance (feuilles Chèques & effets, Remises en banque,
  Reste à recouvrer). Réservé ADMIN/DAF/COMPTABLE.
- Alertes paramétrables par société (Paramètres → Règles de vente,
  ADMIN/DAF) : échéance de chèque proche (7 j par défaut), chèque échu
  toujours en portefeuille, remise sans sort bancaire (10 j), impayé,
  reste net échu depuis plus de 30 j. Réglages de départ modifiables,
  pas des délais légaux.
- Migration `008_cheques_remittances_recovery.sql` : 2 tables
  (bank_remittances, cheques), 3 délais dans business_settings, RLS,
  audit, index partiel anti-doublon et déclencheurs de garde (transitions
  d'instrument et de remise, identité figée, plafond prix). Les
  sauvegardes antérieures au lot 4 restent restaurables (nouvelles tables
  comptées à zéro) ; 27 tables à ce stade, 34 après le lot 5.

## TF, portail, documents FR/AR et loi 09-08 (lot 5)

- Suivi TF lot par lot (fiche lot/dossier, Paramètres → Suivi TF &
  mainlevées, écriture JURIDIQUE/ADMIN) : TF mère du programme, quote-part
  exacte en fraction (ex. 125/10000, somme du programme jamais au-delà de
  100 % en comparaison rationnelle), étapes TF mère seul → éclatement
  demandé → TF individuel créé (synchronisé sur le lot) → transféré,
  réquisition ANCFCC, conservation, journal foncier append-only
  (éclatement, délivrance, transfert, hypothèque, mainlevée
  demandée/reçue, prénotation). Alertes paramétrables par société
  (`title_alert_days`, 30 j par défaut) : lot vendu/clôturé sans TF
  individuel, éclatement ou mainlevée en attente, quote-parts au-delà de
  100 % ou incomplètes. Suivi interne : il ne remplace ni le titre ni la
  vérification auprès de la conservation et du notaire.
- Portail acquéreur mobile FR/AR (RTL) à `/portail/<jeton>` : lien
  personnel par dossier créé par DAF/JURIDIQUE depuis la fiche, affiché une
  seule fois, seule l'empreinte SHA-256 est stockée, durée paramétrable
  par société (`portal_access_days`, 90 j par défaut) ou par accès,
  révocation immédiate, un seul accès actif par dossier (renouveler
  révoque l'ancien). L'acquéreur accepte d'abord la notice loi 09-08
  (version paramétrable `privacy_notice_version`) ; il voit ensuite
  avancement chantier et photos de jalons (URL HTTPS saisie au constat),
  échéancier, appels de fonds, paiements, chèques, actes, TF et
  quote-part, documents partagés, et dépose des demandes SAV/document/
  question auxquelles l'équipe répond dans l'outil. Montants exacts au
  centime. Aucun envoi externe, aucun compte équipe pour l'acquéreur ;
  compteur et dernier accès journalisés (au plus une écriture par heure).
- Documents générés FR/AR depuis les modèles du promoteur (Paramètres →
  Documents FR/AR, DAF/JURIDIQUE) ou les modèles intégrés : appel de
  fonds, reçu de paiement, relevé de solde, confirmation de réservation,
  document libre ; langue FR, AR (RTL) ou bilingue. Variables validées
  ({societe}, {acquereur}, {lot}, {projet}, {ville}, {prix}, {paye},
  {sequestre}, {solde}, {montant}, {echeance}, {date}, {reference},
  {tf_mere}, {tf_individuel}, {quote_part}, {notaire}), montants exacts
  au centime, référence DOC-AAAA-NNNN, texte figé à l'émission avec
  empreinte SHA-256, partage portail réversible, annulation motivée qui
  retire du portail. Génération DAF/COMPTABLE/JURIDIQUE depuis la fiche
  dossier ; aucun envoi externe.
- Loi 09-08 : CIN chiffrée au repos en AES-256-GCM (IV par acquéreur, AAD
  société+acquéreur), clé uniquement par variable d'environnement serveur
  `CIN_ENCRYPTION_KEY` (32 octets base64, `openssl rand -base64 32`),
  jamais commitée ni envoyée au navigateur ; sans clé, la saisie est
  refusée. Rotation : nouvelle clé + nouvel `CIN_ENCRYPTION_KEY_ID`,
  ancienne clé dans `CIN_ENCRYPTION_KEY_PREVIOUS` le temps de re-chiffrer.
  Affichage masqué partout (2 derniers caractères), révélation réservée
  ADMIN/DAF/JURIDIQUE avec motif obligatoire et journal d'accès sans la
  valeur (COMPTABLE et COMMERCIAL : masqué seul, le commercial ne voit pas
  les acquéreurs). Consentements horodatés append-only par finalité
  (gestion de la vente, portail, partage de documents, informations
  commerciales), source équipe ou portail, version de notice. Export JSON
  des données de l'acquéreur (CIN masquée uniquement) journalisé ;
  anonymisation ADMIN confirmée, refusée si un dossier est en cours,
  effaçant nom, coordonnées et CIN, révoquant le portail et retirant les
  consentements. Paramètres → Loi 09-08 : CIN masquées, consentements et
  journal d'accès. Textes et durées sont des réglages de départ à valider
  par votre conseil, pas un avis juridique.
- Migration `009_titles_portal_documents_privacy.sql` : 7 tables
  (unit_titles, title_events, document_templates, generated_documents,
  portal_access, portal_requests, privacy_consents), e-mail et CIN
  chiffrée sur clients, photo de jalon, 3 réglages société, RLS (dont
  politique de recherche du jeton portail par empreinte exacte), audit,
  index partiels et déclencheurs de garde (transitions TF, journaux
  append-only, document figé, accès et demandes portail). Reprise des
  lots existants : une ligne de suivi TF par lot. Les sauvegardes
  antérieures au lot 5 restent restaurables (nouvelles tables comptées à
  zéro) ; 34 tables au total.


## Production (lot 6)

- Snapshot borné : limites explicites par collection et métadonnées
  `pagination` indiquant limite, lignes retournées et troncature éventuelle.
  Index de pagination par société dans la migration
  `010_production.sql`.
- PDF du coffre : signature, taille, fin de fichier et empreinte SHA-256
  déjà contrôlés ; le contenu actif évident (JavaScript, Launch,
  EmbeddedFile, RichMedia, OpenAction) est désormais refusé au dépôt et
  à la relecture. Ce contrôle ne remplace pas un antivirus de production.
- Orphelins : `npm run orphans:report` rapproche, en lecture seule, les
  références d'actes en base et les fichiers Cloudinary authentifiés.
  Aucune suppression automatique ; toute suppression reste explicite et
  journalisée après rapprochement.
- Second facteur : TOTP RFC 6238 vérifié dans `lib/production.ts`,
  colonnes chiffrées optionnelles sur `users`, aucun secret en clair.
  Enrôlement et vérification à la connexion livrés en 1.8.0 (voir
  « Sécurité et résiliation »).
- Avant ouverture réelle : recette Neon et Cloudinary réels, HTTPS cible,
  restauration distante isolée, secrets hors
  dépôt, sauvegarde vérifiée. Voir PRODUCTION.md et RECETTE.md.

## Autonomie (lot 7)

- Onboarding première société sur le Cockpit : société, programme, import
  des lots, première vente, équipe. Chaque étape se coche toute seule
  quand la donnée existe ; l'utilisateur peut quitter, reprendre, ou
  masquer le panneau.
- Import assisté : modèle Excel/CSV téléchargeable depuis l'onboarding et
  le dialogue d'import, erreurs traduites en langage simple avec le geste
  pour corriger, détail technique conservé en dessous.
- Aide contextuelle FR/AR : bouton aide dans l'en-tête de chaque espace
  (Cockpit, Stock & Lots, Dossiers & Actes, Coffre Notaire, Finance & TVA,
  Paramètres) et du portail acquéreur. But, trois gestes, un exemple.
- Modèles prêts à l'emploi : 15 documents intégrés FR/AR/bilingues, deux
  profils VEFA exemples paramétrables par la société (ne remplacent pas un notaire, un expert-comptable ni un conseil juridique ; la société est responsable de ses paramètres VEFA, TVA et séquestres),
  vues par défaut par rôle, présentés dans Paramètres → Autonomie &
  modèles.

## Sécurité et résiliation (1.8.0)

- Second facteur TOTP branché à la connexion : enrôlement dans
  Paramètres → Utilisateurs → « Mon second facteur » (secret affiché une
  seule fois, lien `otpauth://`, confirmation par code à 6 chiffres),
  vérification à chaque connexion si activé pour la société, anti-rejeu
  du même code, secret chiffré AES-256-GCM (`TOTP_ENCRYPTION_KEY`, hors
  dépôt, jamais réaffiché). Désactivation par l'utilisateur avec code et
  motif ; repli téléphone perdu : réinitialisation par un administrateur
  de la société, motif et audit, puis ré-enrôlement. Sans clé configurée,
  l'enrôlement est refusé et un TOTP déjà activé bloque la connexion de
  cette société (fermé par défaut) jusqu'à restauration de la clé ou
  réinitialisation admin. L'activation vaut par société.
- Annulation d'une résiliation encadrée : abandon d'une résiliation non
  validée par JURIDIQUE/DAF/ADMIN ; annulation d'une résiliation validée
  réservée DAF/ADMIN, motif obligatoire, fenêtre réglée par la société
  (`resiliation_undo_days`, 30 jours par défaut, 0 = interdite), lot non
  réengagé uniquement. Dossier, lot et acte en cours sont restaurés,
  l'acte annulé garde sa validation dans l'historique (`undone_at`), tout
  est tracé au journal d'audit. Gardes SQL équivalentes (migration 011).
- Séquestre après résiliation : déblocage tracé (date, motif, auteur,
  audit) par COMPTABLE/DAF/ADMIN si la société l'autorise
  (`escrow_release_after_cancel`, motif obligatoire par défaut via
  `escrow_release_reason_required`). Saisie et correction restent
  interdites sur un dossier résilié. Mention affichée dans l'interface :
  ce déblocage ne vaut ni restitution ni quittance et ne remplace pas un
  notaire, un expert-comptable ni un conseil juridique ; la société est
  responsable de ses paramètres, sans validation métier externe.
- Migration 011 : sauvegarde vérifiée obligatoire avant `db:migrate`
  (voir SAUVEGARDE.md), aucune base de production n'est touchée par la
  livraison du code.


## Lot 8 — alertes internes, comptabilité, orphelins (1.9.0)

- Centre d'alertes (Cockpit + Paramètres → Centre d'alertes) : unification
  des alertes VEFA, encaissement et foncières avec les échéances d'appels
  de fonds (horizon `alert_horizon_days`, 14 j par défaut), les options
  expirantes (`option_alert_days`, 3 j), les relances notaire préparées et
  les TF en retard. Tri urgent d'abord, action directe vers le dossier, le
  lot ou l'onglet concerné, acquittement tracé au journal
  (`ALERT_ACK`). Aucun envoi externe : ni e-mail, ni SMS, ni messagerie.
- Exports comptables (Paramètres → Exports comptables, DAF/COMPTABLE/ADMIN) :
  période bornée à 3 ans, journaux ventes / encaissements / TVA /
  séquestres (entrées et déblocages), CSV ou XLSX multi-feuilles avec
  feuille Notice et totaux, libellé société `accounting_export_label`,
  export journalisé (`EXPORT_ACCOUNTING`). Préparation pour
  l'expert-comptable : ne remplace ni un expert-comptable, ni un logiciel
  comptable, ni un conseil fiscal.
- Orphelins (Paramètres → Connexions, ADMIN) : rapport lecture seule
  `npm run orphans:report`, puis nettoyage seulement sur demande explicite
  avec motif, confirmation « SUPPRIMER », re-vérification des références
  en base, préfixe `immo/` uniquement, 100 fichiers maximum, audit
  `ORPHAN_CLEANUP`, désactivable par société
  (`orphan_cleanup_enabled`). Jamais automatique, jamais planifié.
- Migration 012 : sauvegarde vérifiée obligatoire avant `db:migrate`,
  aucune base de production n'est touchée par la livraison du code.
