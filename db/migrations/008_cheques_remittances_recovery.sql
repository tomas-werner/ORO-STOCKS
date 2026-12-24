-- Lot 4 encaissements : chèques et effets en portefeuille, remises en banque,
-- reste à recouvrer. Un chèque en portefeuille n'est pas un paiement : il ne
-- compte ni dans le % payé VEFA ni dans la TVA. Seul l'encaissement confirmé
-- crée le paiement (is_released) ; un impayé reste une créance à recouvrer.
-- Délais d'alerte paramétrables par société, jamais de règle légale en dur.

ALTER TABLE business_settings
 ADD COLUMN cheque_due_alert_days integer NOT NULL DEFAULT 7
   CHECK(cheque_due_alert_days BETWEEN 0 AND 90),
 ADD COLUMN remittance_settlement_days integer NOT NULL DEFAULT 10
   CHECK(remittance_settlement_days BETWEEN 1 AND 90),
 ADD COLUMN recovery_alert_days integer NOT NULL DEFAULT 30
   CHECK(recovery_alert_days BETWEEN 1 AND 365);

CREATE TABLE bank_remittances(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 3 AND 60),
 bank text NOT NULL CHECK(length(trim(bank)) BETWEEN 2 AND 140),
 deposited_at date NOT NULL
   CHECK(deposited_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date),
 total_amount numeric(15,2) NOT NULL DEFAULT 0 CHECK(total_amount>=0),
 cheque_count integer NOT NULL DEFAULT 0 CHECK(cheque_count>=0),
 status text NOT NULL DEFAULT 'DEPOSITED'
   CHECK(status IN ('DEPOSITED','SETTLED','CANCELLED')),
 note text CHECK(note IS NULL OR length(note)<=1000),
 cancel_reason text, cancelled_at timestamptz, cancelled_by uuid,
 created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,reference),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,cancelled_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'CANCELLED' THEN cancelled_at IS NOT NULL
     AND nullif(trim(cancel_reason),'') IS NOT NULL
   ELSE cancelled_at IS NULL END)
);
CREATE INDEX remittances_by_tenant ON bank_remittances(tenant_id,deposited_at DESC);

CREATE TABLE cheques(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 installment_id uuid,
 remittance_id uuid,
 payment_id uuid,
 instrument_kind text NOT NULL DEFAULT 'CHEQUE'
   CHECK(instrument_kind IN ('CHEQUE','EFFET')),
 cheque_number text NOT NULL CHECK(length(trim(cheque_number)) BETWEEN 1 AND 60),
 bank text NOT NULL CHECK(length(trim(bank)) BETWEEN 2 AND 140),
 drawer_name text CHECK(drawer_name IS NULL OR length(trim(drawer_name)) BETWEEN 2 AND 140),
 amount numeric(15,2) NOT NULL CHECK(amount>0),
 vat_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK(vat_rate BETWEEN 0 AND 100),
 received_at date NOT NULL
   CHECK(received_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date),
 due_at date NOT NULL,
 status text NOT NULL DEFAULT 'IN_PORTFOLIO'
   CHECK(status IN ('IN_PORTFOLIO','REMITTED','CLEARED','UNPAID','CANCELLED')),
 remitted_at date, cleared_at date, unpaid_at date,
 unpaid_reason text CHECK(unpaid_reason IS NULL OR length(unpaid_reason)<=1000),
 cancel_reason text, cancelled_at timestamptz, cancelled_by uuid,
 note text CHECK(note IS NULL OR length(note)<=1000),
 created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,installment_id) REFERENCES deal_installments(tenant_id,id),
 FOREIGN KEY(tenant_id,remittance_id) REFERENCES bank_remittances(tenant_id,id),
 FOREIGN KEY(tenant_id,payment_id) REFERENCES payments(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,cancelled_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'IN_PORTFOLIO' THEN remittance_id IS NULL AND payment_id IS NULL
     AND cleared_at IS NULL
   WHEN 'REMITTED' THEN remittance_id IS NOT NULL AND remitted_at IS NOT NULL
     AND payment_id IS NULL AND cleared_at IS NULL
   WHEN 'CLEARED' THEN cleared_at IS NOT NULL
   WHEN 'UNPAID' THEN unpaid_at IS NOT NULL
     AND nullif(trim(unpaid_reason),'') IS NOT NULL AND payment_id IS NULL
   WHEN 'CANCELLED' THEN cancelled_at IS NOT NULL
     AND nullif(trim(cancel_reason),'') IS NOT NULL AND payment_id IS NULL
   END),
 CHECK(remitted_at IS NULL OR remitted_at>=received_at),
 CHECK(cleared_at IS NULL OR cleared_at>=received_at),
 CHECK(unpaid_at IS NULL OR unpaid_at>=received_at)
);
-- Même numéro tiré sur la même banque : un seul instrument vivant par société.
CREATE UNIQUE INDEX uq_live_cheque_number
 ON cheques(tenant_id,lower(trim(bank)),upper(trim(cheque_number)))
 WHERE status<>'CANCELLED';
CREATE INDEX cheques_by_deal ON cheques(tenant_id,deal_id,due_at);
CREATE INDEX cheques_portfolio ON cheques(tenant_id,status,due_at)
 WHERE status IN ('IN_PORTFOLIO','REMITTED','UNPAID');
CREATE INDEX cheques_by_remittance ON cheques(tenant_id,remittance_id)
 WHERE remittance_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['bank_remittances','cheques']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;

-- Plafond du dossier : paiements + instruments vivants (portefeuille, remis,
-- impayés) ne dépassent jamais le prix convenu. Un instrument encaissé sort
-- du plafond car son paiement prend le relais, au centime.
CREATE FUNCTION ps_live_cheques(p_tenant uuid,p_deal uuid,p_exclude uuid)
RETURNS numeric LANGUAGE sql STABLE AS $$
 SELECT coalesce(sum(amount),0) FROM cheques
  WHERE tenant_id=p_tenant AND deal_id=p_deal AND id<>p_exclude
    AND status IN ('IN_PORTFOLIO','REMITTED','UNPAID')
$$;

CREATE FUNCTION ps_cheque_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price numeric; st text; total numeric; inst_deal uuid;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'IN_PORTFOLIO' THEN RAISE EXCEPTION 'PS:Un chèque naît en portefeuille'; END IF;
  SELECT agreed_price,status INTO price,st FROM deals
   WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id FOR UPDATE;
  IF price IS NULL THEN RAISE EXCEPTION 'PS:Dossier introuvable'; END IF;
  IF st='CANCELLED' THEN RAISE EXCEPTION 'PS:Dossier résilié'; END IF;
  IF NEW.installment_id IS NOT NULL THEN
   SELECT deal_id INTO inst_deal FROM deal_installments
    WHERE tenant_id=NEW.tenant_id AND id=NEW.installment_id;
   IF inst_deal IS DISTINCT FROM NEW.deal_id
    THEN RAISE EXCEPTION 'PS:Échéance VEFA d''un autre dossier'; END IF;
  END IF;
  SELECT coalesce(sum(amount),0) INTO total FROM payments
   WHERE tenant_id=NEW.tenant_id AND deal_id=NEW.deal_id;
  IF total+ps_live_cheques(NEW.tenant_id,NEW.deal_id,NEW.id)+NEW.amount>price
   THEN RAISE EXCEPTION 'PS:Paiements et chèques en portefeuille dépassent le prix convenu'; END IF;
 ELSE
  -- Identité de l'instrument figée : seuls statut et suivi bancaire bougent.
  IF (to_jsonb(OLD)-'status'-'remittance_id'-'remitted_at'-'cleared_at'
      -'unpaid_at'-'unpaid_reason'-'cancel_reason'-'cancelled_at'
      -'cancelled_by'-'payment_id'-'note'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'remittance_id'-'remitted_at'-'cleared_at'
      -'unpaid_at'-'unpaid_reason'-'cancel_reason'-'cancelled_at'
      -'cancelled_by'-'payment_id'-'note'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Chèque figé hors suivi bancaire'; END IF;
  IF OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id
   THEN RAISE EXCEPTION 'PS:Paiement d''encaissement déjà lié'; END IF;
  IF NEW.payment_id IS NOT NULL AND NEW.status<>'CLEARED'
   THEN RAISE EXCEPTION 'PS:Paiement lié uniquement après encaissement'; END IF;
  IF NOT (
       (OLD.status='IN_PORTFOLIO' AND NEW.status IN ('REMITTED','CANCELLED'))
    OR (OLD.status='REMITTED' AND NEW.status IN ('CLEARED','UNPAID','IN_PORTFOLIO'))
    OR (OLD.status='UNPAID' AND NEW.status IN ('REMITTED','CANCELLED'))
    OR (OLD.status='CLEARED' AND NEW.status='CLEARED'))
   THEN RAISE EXCEPTION 'PS:Transition de chèque interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cheque_guard BEFORE INSERT OR UPDATE ON cheques
 FOR EACH ROW EXECUTE FUNCTION ps_cheque_guard();

-- Une remise déposée est figée hors règlement/annulation ; annulation
-- uniquement si aucun instrument n'a encore reçu de sort bancaire
-- (l'application remet alors les chèques en portefeuille).
CREATE FUNCTION ps_remittance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'DEPOSITED' THEN RAISE EXCEPTION 'PS:Une remise naît déposée'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'cancel_reason'-'cancelled_at'-'cancelled_by'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'cancel_reason'-'cancelled_at'-'cancelled_by'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Remise figée hors règlement et annulation'; END IF;
  IF OLD.status<>'DEPOSITED' OR NEW.status NOT IN ('SETTLED','CANCELLED')
   THEN RAISE EXCEPTION 'PS:Transition de remise interdite'; END IF;
  IF NEW.status='CANCELLED' AND EXISTS(
    SELECT 1 FROM cheques WHERE tenant_id=NEW.tenant_id
      AND remittance_id=NEW.id AND status IN ('CLEARED','UNPAID'))
   THEN RAISE EXCEPTION 'PS:Remise déjà partiellement réglée : annulation interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER remittance_guard BEFORE INSERT OR UPDATE ON bank_remittances
 FOR EACH ROW EXECUTE FUNCTION ps_remittance_guard();

-- Le plafond paiement inclut désormais les instruments vivants : corriger ou
-- saisir un paiement ne peut pas dépasser prix - chèques en portefeuille.
-- L'encaissement bascule d'abord le chèque en CLEARED (hors plafond), puis
-- crée le paiement dans la même transaction : aucun double compte.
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
 IF total+ps_live_cheques(NEW.tenant_id,NEW.deal_id,'00000000-0000-0000-0000-000000000000'::uuid)+NEW.amount>price
 THEN RAISE EXCEPTION 'PS:Le total dépasse le prix convenu (chèques en portefeuille inclus)'; END IF;
 RETURN NEW;
END $$;
