# ORO-STOCKS — Déploiement

État au 2026-12-26, version 1.9.0. Procédures détaillées :
`docs/DEPLOIEMENT.md`, `docs/PRODUCTION.md`, `docs/SAUVEGARDE.md`.
Gate avant données réelles : `docs/GATE-EXPLOITATION.md` (obligatoire).

## Environnements

| Environnement | Usage | Données |
|---|---|---|
| Local durable (`npm run local`, `demarrer-linux.sh`) | Recette poste, PostgreSQL embarqué | Fictives uniquement, connexion sans vérification d'identité |
| Démo jetable (`npm run demo`) | Essai avec sélecteur de rôle | Fictives |
| Site partagé (Linux + Nginx HTTPS, Neon, Cloudinary) | Exploitation réelle | Réelles seulement après gate |

## Ordre de déploiement (site partagé)

1. Sauvegarde vérifiée de la base cible (voir `docs/SAUVEGARDE.md`).
2. `npm run db:migrate` depuis un poste privé d'administration
   (migrations 001 à 012 dans l'ordre ; `db:init` uniquement pour une
   nouvelle société, jamais le jeu de démonstration en base métier).
3. Serveur : copie sans secrets de migration, `npm ci`, `npm run verify`,
   `.env.runtime` en mode 0600 (voir `.env.runtime.example`).
4. `npm run check:production` puis `npm run production` (contrôles répétés
   avant démarrage, écoute 127.0.0.1 derrière HTTPS).
5. `npm run check:site` une fois le mandataire HTTPS actif.
6. Premier administrateur et approbation des navigateurs
   (`npm run access:approve`, voir `docs/DEPLOIEMENT.md`).

## Secrets

Hors dépôt, jamais commités : voir la liste des noms (sans valeurs) dans
`docs/GATE-EXPLOITATION.md`. `.env*` est ignoré par Git sauf les exemples.

## Limites connues

Recette Neon/Cloudinary/HTTPS réels et restauration isolée non démontrées
au 2026-12-26 ; image Docker à valider si retenue ; un incident Neon ou
Cloudinary peut bloquer un redémarrage (contrôles au démarrage).
