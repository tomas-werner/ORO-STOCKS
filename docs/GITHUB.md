# Quels projets GitHub réutiliser pour ORO STOCKS ?

Comparaison réalisée le 21 décembre 2026 à partir des dépôts, README, fichiers de licence et révisions GitHub indiqués. L’examen concerne le périmètre publié par chaque projet. Il ne constitue pas un audit complet de ces applications.

## Décision de développement

Conserver le socle Next.js et PostgreSQL de ORO STOCKS. Reprendre les éléments d’interface compatibles sous licence explicite. Les règles sur les actes, les fonds séquestrés et l’isolement des sociétés sont implémentées et testées dans ce projet. Aucun des dépôts examinés ne documente à lui seul l’ensemble du parcours notarial demandé avec cette pile technique.

| Projet et dernière révision observée | Licence vérifiée | Intérêt | Décision |
| --- | --- | --- | --- |
| [PropDesk](https://github.com/balajis-dev5/property-management-system/tree/d2c83298dfbeb5a1833e882f67251b170a7b8078) · 17/07/2026 | [MIT](https://github.com/balajis-dev5/property-management-system/blob/d2c83298dfbeb5a1833e882f67251b170a7b8078/LICENSE) | Grille par bâtiment et étage, disponibilité et réservations concurrentes | Algorithme de regroupement adapté. Les opérations de réservation utilisent nos transactions PostgreSQL. Le serveur Laravel n’est pas repris. |
| [Tablecn](https://github.com/sadmann7/tablecn/tree/ce1f2dab6a39d26d21ebc6dc8c5cfaf106ba660f) · 21/12/2026 | [MIT](https://github.com/sadmann7/tablecn/blob/ce1f2dab6a39d26d21ebc6dc8c5cfaf106ba660f/LICENSE.md) | Tableaux, tris, colonnes et filtres avec TanStack Table | Utilitaire React d’adaptation aux écrans repris. Nos vues et exports utilisent nos propres colonnes autorisées. |
| [Next SaaS Starter](https://github.com/mickasmt/next-saas-stripe-starter/tree/c6df229ae73c207e87356d5e592779c511a9b56d) · 28/09/2026 | [MIT](https://github.com/mickasmt/next-saas-stripe-starter/blob/c6df229ae73c207e87356d5e592779c511a9b56d/LICENSE.md) | Organisations, rôles, Neon, Next.js et Drizzle | Référence pour les rôles et les organisations. Son authentification Better Auth diffère du NextAuth demandé. Aucun module importé. |
| [Next.js SaaS Starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361) · 11/12/2025 | [MIT](https://github.com/nextjs/saas-starter/blob/6e33e58b1e553a41fe22e6b941a7229a002de361/LICENSE) | Équipes, journal d’activité, abonnements | Deux rôles de base et authentification par mot de passe à remplacer pour notre besoin. Référence uniquement. |
| [Royalland PMS](https://github.com/reehassan/real_estate_pms/tree/1645b507b159e902617c1220e8f913c40193dbee) · 11/08/2026 | [Apache 2.0](https://github.com/reehassan/real_estate_pms/blob/1645b507b159e902617c1220e8f913c40193dbee/LICENSE) | Échéanciers, versements et rapprochement des réservations | Référence pour le suivi des règlements. Le socle Django et HTMX ne correspond pas à l’architecture demandée. Aucun code repris. |

## Traçabilité des reprises

- [ProjectDetail.tsx de PropDesk](https://github.com/balajis-dev5/property-management-system/blob/d2c83298dfbeb5a1833e882f67251b170a7b8078/web/src/pages/ProjectDetail.tsx) a servi au regroupement de `components/InventoryGrid.tsx`. L’adaptation interprète les colonnes personnalisées Bâtiment ou Bloc et Étage ou Niveau. En l’absence de ces colonnes, l’inventaire reste consultable par projet. Le tri est décroissant par étage.
- [use-media-query.ts de Tablecn](https://github.com/sadmann7/tablecn/blob/ce1f2dab6a39d26d21ebc6dc8c5cfaf106ba660f/src/hooks/use-media-query.ts) est inclus dans `components/use-media-query.ts`. Le menu et la pagination s’adaptent à l’écran.
- Les avis des auteurs se trouvent dans [propdesk.txt](../licences/propdesk.txt) et [tablecn.md](../licences/tablecn.md). Les conserver avec les copies distribuées de ces composants.
- Bibliothèques installées via npm et figées dans `package-lock.json`, notamment [TanStack Table](https://github.com/TanStack/table), [Drizzle](https://github.com/drizzle-team/drizzle-orm), [Auth.js](https://github.com/nextauthjs/next-auth), [ExcelJS](https://github.com/exceljs/exceljs) et [Cloudinary Node SDK](https://github.com/cloudinary/cloudinary_npm).
