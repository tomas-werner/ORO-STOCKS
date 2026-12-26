# Design — contrat de couche

Dossier documentaire ajouté en lot C (2026-12-26), **sans déplacement de
code**. Le design réel vit aujourd'hui dans `app/` et `components/`.

## Contrat

- Présentation seulement : aucune règle métier, aucun accès direct base.
- Tokens uniques (couleurs, typographie, espacements, rayons, ombres) :
  jamais de valeurs en dur dispersées. État réel : tokens partiels,
  valeurs hexadécimales en dur encore présentes (écart connu, voir BACKLOG).
- Composants réutilisés partout : boutons, champs, tableaux, cartes,
  badges, modales, alertes. Catalogue de composants : absent à ce jour.
- Tableaux structurés : titre, périmètre, unité, date/source, « nd »
  explicite, jamais de cellule vide silencieuse.
- Shell : sidebar par espaces, société active visible ; Ctrl+K et
  recherche globale : absents (P2).
- FR complet, AR portail (RTL), EN et RTL applicatif : à faire (P2).
- WCAG 2.2 AA et responsive : non démontrés, recette à produire (P2).
- Icônes SVG cohérentes (Lucide), pas d'emoji comme icônes d'interface.
- Références d'inspiration seulement (SAP Fiori, Linear, Stripe, Power BI,
  Odoo) ; vérifier la licence de tout code ou ressource réutilisé.
