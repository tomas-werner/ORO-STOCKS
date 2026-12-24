-- Lot 8 (1.9.0) : centre d'alertes interne (aucun envoi externe), exports
-- comptables par période, nettoyage d'orphelins encadré (jamais automatique).
-- Paramètres par société, sans validation métier externe.
-- Sauvegarde vérifiée obligatoire avant db:migrate (voir SAUVEGARDE.md).
ALTER TABLE business_settings
 ADD COLUMN alert_horizon_days integer NOT NULL DEFAULT 14
   CHECK(alert_horizon_days BETWEEN 0 AND 90),
 ADD COLUMN option_alert_days integer NOT NULL DEFAULT 3
   CHECK(option_alert_days BETWEEN 0 AND 30),
 ADD COLUMN accounting_export_label text NOT NULL DEFAULT 'Journal comptable ORO-STOCKS',
 ADD COLUMN orphan_cleanup_enabled boolean NOT NULL DEFAULT true;
