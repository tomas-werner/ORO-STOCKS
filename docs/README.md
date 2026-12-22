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
- [ ] Lot 2 vente : options avec expiration, liste d'attente, relances notaire préparées.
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
