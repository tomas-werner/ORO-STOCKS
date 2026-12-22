-- Lot 2 vente : options de réservation avec expiration, liste d'attente par lot,
-- relances notaire préparées (journal uniquement, aucun envoi externe).
-- Règles métier paramétrables par société dans business_settings ; les valeurs
-- par défaut ci-dessous sont des réglages de départ, pas des règles légales.

CREATE TABLE business_settings(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL UNIQUE REFERENCES tenants,
 option_days integer NOT NULL DEFAULT 7 CHECK(option_days BETWEEN 1 AND 90),
 option_max_days integer NOT NULL DEFAULT 30 CHECK(option_max_days BETWEEN 1 AND 180),
 waitlist_offer_days integer NOT NULL DEFAULT 3 CHECK(waitlist_offer_days BETWEEN 1 AND 30),
 notary_reminder_days integer NOT NULL DEFAULT 30 CHECK(notary_reminder_days BETWEEN 1 AND 180),
 notary_reminder_subject text NOT NULL DEFAULT 'Relance — {acte} du lot {lot} ({projet})'
   CHECK(length(trim(notary_reminder_subject)) BETWEEN 3 AND 200),
 notary_reminder_template text NOT NULL DEFAULT
   'Bonjour {notaire},' || chr(10) || chr(10) ||
   'Nous revenons vers vous au sujet de l''acte « {acte} » du lot {lot} ({projet}), acquéreur {acquereur}, transmis le {envoi} et en attente depuis {jours} jours.' || chr(10) ||
   'Pourriez-vous nous indiquer son avancement et la date de retour prévue ?' || chr(10) || chr(10) ||
   'Merci par avance.'
   CHECK(length(trim(notary_reminder_template)) BETWEEN 10 AND 4000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid,
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,updated_by) REFERENCES users(tenant_id,id),
 CHECK(option_max_days>=option_days)
);

CREATE TABLE reservation_options(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 unit_id uuid NOT NULL, client_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','CONVERTED','EXPIRED','CANCELLED')),
 agreed_price numeric(15,2) NOT NULL CHECK(agreed_price>0),
 deposit_amount numeric(15,2) NOT NULL DEFAULT 0 CHECK(deposit_amount>=0 AND deposit_amount<=agreed_price),
 starts_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL CHECK(expires_at>starts_at),
 decided_at timestamptz, cancel_reason text, deal_id uuid,
 created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'ACTIVE' THEN decided_at IS NULL AND deal_id IS NULL
   WHEN 'CONVERTED' THEN decided_at IS NOT NULL AND deal_id IS NOT NULL
   WHEN 'CANCELLED' THEN decided_at IS NOT NULL AND nullif(trim(cancel_reason),'') IS NOT NULL
   ELSE decided_at IS NOT NULL END)
);
CREATE UNIQUE INDEX uq_one_active_option_per_unit
 ON reservation_options(tenant_id,unit_id) WHERE status='ACTIVE';
CREATE INDEX options_by_unit ON reservation_options(tenant_id,unit_id,created_at DESC);
CREATE INDEX options_expiring ON reservation_options(tenant_id,expires_at) WHERE status='ACTIVE';

CREATE TABLE waitlist_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 unit_id uuid NOT NULL, client_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'WAITING'
   CHECK(status IN ('WAITING','OFFERED','ACCEPTED','DECLINED','EXPIRED','CANCELLED')),
 agreed_price numeric(15,2) CHECK(agreed_price>0),
 note text CHECK(note IS NULL OR length(note)<=500),
 offered_at timestamptz, offer_expires_at timestamptz,
 decided_at timestamptz, cancel_reason text, option_id uuid,
 created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,option_id) REFERENCES reservation_options(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'WAITING' THEN offered_at IS NULL AND offer_expires_at IS NULL AND decided_at IS NULL
   WHEN 'OFFERED' THEN offered_at IS NOT NULL AND offer_expires_at>offered_at AND decided_at IS NULL
   WHEN 'ACCEPTED' THEN decided_at IS NOT NULL AND option_id IS NOT NULL
   ELSE decided_at IS NOT NULL END)
);
CREATE UNIQUE INDEX uq_one_offered_waitlist_per_unit
 ON waitlist_entries(tenant_id,unit_id) WHERE status='OFFERED';
CREATE UNIQUE INDEX uq_live_waitlist_client_per_unit
 ON waitlist_entries(tenant_id,unit_id,client_id) WHERE status IN ('WAITING','OFFERED');
CREATE INDEX waitlist_queue ON waitlist_entries(tenant_id,unit_id,status,created_at);

CREATE TABLE prepared_notifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 kind text NOT NULL DEFAULT 'NOTARY_REMINDER' CHECK(kind IN ('NOTARY_REMINDER')),
 channel text NOT NULL DEFAULT 'EMAIL' CHECK(channel IN ('EMAIL','WHATSAPP')),
 status text NOT NULL DEFAULT 'PREPARED' CHECK(status IN ('PREPARED','DISCARDED')),
 recipient_name text NOT NULL, recipient_email text, recipient_phone text,
 subject text NOT NULL CHECK(length(trim(subject)) BETWEEN 3 AND 300),
 body text NOT NULL CHECK(length(trim(body)) BETWEEN 10 AND 8000),
 notary_id uuid, deal_id uuid, act_id uuid,
 dedupe_key text NOT NULL CHECK(length(dedupe_key) BETWEEN 3 AND 300),
 due_at date,
 prepared_by uuid, prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 discarded_at timestamptz, discarded_by uuid, discard_reason text,
 provider text, sent_at timestamptz,
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,notary_id) REFERENCES notaries(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,act_id) REFERENCES notary_acts(tenant_id,id),
 FOREIGN KEY(tenant_id,prepared_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,discarded_by) REFERENCES users(tenant_id,id),
 -- Lot 2 : préparation et journal uniquement. Aucun envoi externe tant qu'un
 -- fournisseur n'est pas configuré et intégré dans un lot ultérieur.
 CHECK(sent_at IS NULL AND provider IS NULL),
 CHECK(CASE status
   WHEN 'PREPARED' THEN discarded_at IS NULL
   ELSE discarded_at IS NOT NULL AND nullif(trim(discard_reason),'') IS NOT NULL END)
);
CREATE UNIQUE INDEX uq_prepared_notification_dedupe
 ON prepared_notifications(tenant_id,dedupe_key) WHERE status='PREPARED';
CREATE INDEX notifications_by_tenant ON prepared_notifications(tenant_id,status,prepared_at DESC);

-- Cloisonnement par société et journal d'audit, comme le reste du modèle.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['business_settings','reservation_options','waitlist_entries','prepared_notifications']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;

-- Une option ne peut naître que sur un lot disponible, sans dossier en cours,
-- sans projet archivé, et sans court-circuiter la liste d'attente : seul le
-- candidat à qui le lot est proposé (OFFERED, même acquéreur) peut passer.
CREATE FUNCTION ps_option_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text; archived timestamptz;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'ACTIVE' THEN RAISE EXCEPTION 'PS:Une option naît active'; END IF;
  SELECT u.status,p.archived_at INTO s,archived FROM units u
   JOIN projects p ON p.tenant_id=u.tenant_id AND p.id=u.project_id
   WHERE u.tenant_id=NEW.tenant_id AND u.id=NEW.unit_id FOR UPDATE OF u;
  IF s IS DISTINCT FROM 'AVAILABLE' THEN RAISE EXCEPTION 'PS:Lot indisponible pour une option'; END IF;
  IF archived IS NOT NULL THEN RAISE EXCEPTION 'PS:Projet archivé'; END IF;
  IF EXISTS(SELECT 1 FROM deals WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND status IN ('DRAFT','ACTIVE'))
   THEN RAISE EXCEPTION 'PS:Lot déjà engagé dans un dossier'; END IF;
  IF EXISTS(SELECT 1 FROM waitlist_entries WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND status IN ('WAITING','OFFERED'))
   AND NOT EXISTS(SELECT 1 FROM waitlist_entries WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND status='OFFERED' AND client_id=NEW.client_id)
   THEN RAISE EXCEPTION 'PS:Liste d''attente prioritaire sur ce lot'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'expires_at'-'decided_at'-'cancel_reason'-'deal_id'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'expires_at'-'decided_at'-'cancel_reason'-'deal_id'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Option figée hors statut, échéance et décision'; END IF;
  IF OLD.status<>'ACTIVE' THEN RAISE EXCEPTION 'PS:Option déjà décidée'; END IF;
  IF NEW.status='ACTIVE' AND NEW.expires_at<=OLD.expires_at
   THEN RAISE EXCEPTION 'PS:Une prolongation repousse l''échéance'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER option_guard BEFORE INSERT OR UPDATE ON reservation_options
 FOR EACH ROW EXECUTE FUNCTION ps_option_guard();

-- On ne s'inscrit en liste d'attente que si le lot n'est pas librement
-- réservable ; sinon la voie normale est l'option directe.
CREATE FUNCTION ps_waitlist_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text; archived timestamptz;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'WAITING' THEN RAISE EXCEPTION 'PS:Une inscription naît en attente'; END IF;
  SELECT u.status,p.archived_at INTO s,archived FROM units u
   JOIN projects p ON p.tenant_id=u.tenant_id AND p.id=u.project_id
   WHERE u.tenant_id=NEW.tenant_id AND u.id=NEW.unit_id FOR UPDATE OF u;
  IF s IS NULL THEN RAISE EXCEPTION 'PS:Lot introuvable'; END IF;
  IF archived IS NOT NULL THEN RAISE EXCEPTION 'PS:Projet archivé'; END IF;
  IF s='AVAILABLE'
     AND NOT EXISTS(SELECT 1 FROM deals WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND status IN ('DRAFT','ACTIVE'))
     AND NOT EXISTS(SELECT 1 FROM reservation_options WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND status='ACTIVE')
     AND NOT EXISTS(SELECT 1 FROM waitlist_entries WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND status IN ('WAITING','OFFERED'))
   THEN RAISE EXCEPTION 'PS:Lot disponible : créer une option plutôt qu''une attente'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'offered_at'-'offer_expires_at'-'decided_at'-'cancel_reason'-'option_id'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'offered_at'-'offer_expires_at'-'decided_at'-'cancel_reason'-'option_id'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Inscription figée hors statut et proposition'; END IF;
  IF NOT ((OLD.status='WAITING' AND NEW.status IN ('OFFERED','CANCELLED'))
       OR (OLD.status='OFFERED' AND NEW.status IN ('ACCEPTED','DECLINED','EXPIRED','CANCELLED')))
   THEN RAISE EXCEPTION 'PS:Transition de liste d''attente interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER waitlist_guard BEFORE INSERT OR UPDATE ON waitlist_entries
 FOR EACH ROW EXECUTE FUNCTION ps_waitlist_guard();

-- Une relance préparée est immuable ; seul l'abandon tracé est permis.
CREATE FUNCTION ps_notification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(OLD)-'status'-'discarded_at'-'discarded_by'-'discard_reason')
    IS DISTINCT FROM
    (to_jsonb(NEW)-'status'-'discarded_at'-'discarded_by'-'discard_reason')
  THEN RAISE EXCEPTION 'PS:Relance préparée immuable'; END IF;
 IF OLD.status<>'PREPARED' OR NEW.status<>'DISCARDED'
  THEN RAISE EXCEPTION 'PS:Seul l''abandon d''une relance préparée est autorisé'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notification_guard BEFORE UPDATE ON prepared_notifications
 FOR EACH ROW EXECUTE FUNCTION ps_notification_guard();
