-- Lot 1 fiabilité : archivage explicite et corrections encadrées tracées.
ALTER TABLE projects ADD COLUMN archived_at timestamptz;
ALTER TABLE notaries ADD COLUMN archived_at timestamptz;
ALTER TABLE saved_views ADD COLUMN archived_at timestamptz;

-- Un projet ou un notaire archivé ne doit plus recevoir de nouveau dossier/lot.
CREATE FUNCTION ps_archive_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE archived timestamptz;
BEGIN
 IF TG_TABLE_NAME='units' THEN
  SELECT archived_at INTO archived FROM projects WHERE tenant_id=NEW.tenant_id AND id=NEW.project_id;
  IF archived IS NOT NULL THEN RAISE EXCEPTION 'PS:Projet archivé'; END IF;
 ELSIF TG_TABLE_NAME='deals' THEN
  SELECT archived_at INTO archived FROM notaries WHERE tenant_id=NEW.tenant_id AND id=NEW.notary_id;
  IF archived IS NOT NULL THEN RAISE EXCEPTION 'PS:Notaire archivé'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER archive_guard_units BEFORE INSERT ON units FOR EACH ROW EXECUTE FUNCTION ps_archive_guard();
CREATE TRIGGER archive_guard_deals BEFORE INSERT ON deals FOR EACH ROW EXECUTE FUNCTION ps_archive_guard();

-- Correction du montant d'un paiement : seuls amount (et la TVA générée) peuvent
-- changer, par un acteur DAF/COMPTABLE/ADMIN actif, sans dépasser le prix convenu.
-- Le déblocage du séquestre reste l'autre mise à jour autorisée.
CREATE OR REPLACE FUNCTION ps_cash() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price numeric; st text; total numeric; r text;
BEGIN
 SELECT agreed_price,status INTO price,st FROM deals WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id FOR UPDATE;
 IF st='CANCELLED' OR greatest(NEW.paid_at,NEW.released_at)>(now() AT TIME ZONE 'Africa/Casablanca')::date THEN RAISE EXCEPTION 'PS:Date future ou dossier résilié'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(OLD)-'is_released'-'released_at'-'vat_amount'-'amount') IS DISTINCT FROM (to_jsonb(NEW)-'is_released'-'released_at'-'vat_amount'-'amount')
  THEN RAISE EXCEPTION 'PS:Seuls le déblocage du séquestre et la correction du montant sont autorisés'; END IF;
  IF NEW.amount<>OLD.amount THEN
   SELECT role INTO r FROM users WHERE tenant_id=NEW.tenant_id AND id=ps_actor() AND is_active;
   IF r IS NULL OR r NOT IN ('ADMIN','DAF','COMPTABLE') THEN RAISE EXCEPTION 'PS:Correction de paiement refusée pour ce rôle'; END IF;
   IF OLD.is_released AND r NOT IN ('ADMIN','DAF') THEN RAISE EXCEPTION 'PS:Paiement encaissé : correction réservée à la DAF'; END IF;
  END IF;
  IF NOT OLD.is_released AND NEW.is_released THEN
   NULL; -- déblocage, contrôlé par l'application
  ELSIF OLD.is_released IS DISTINCT FROM NEW.is_released OR OLD.released_at IS DISTINCT FROM NEW.released_at THEN
   RAISE EXCEPTION 'PS:Seuls le déblocage du séquestre et la correction du montant sont autorisés';
  END IF;
 END IF;
 SELECT coalesce(sum(amount),0) INTO total FROM payments WHERE tenant_id=NEW.tenant_id AND deal_id=NEW.deal_id AND id<>NEW.id;
 IF total+NEW.amount>price THEN RAISE EXCEPTION 'PS:Le total dépasse le prix convenu'; END IF;
 RETURN NEW;
END $$;
