-- Lot 5 différenciation : suivi TF lot par lot (TF mère, quote-part,
-- éclatement, TF individuel, mainlevées), portail acquéreur par lien
-- personnel révocable, documents générés FR/AR depuis modèles, loi 09-08
-- (CIN chiffrée côté application et masquée selon les rôles, consentements
-- horodatés, journal d'accès). Aucun secret en base : la clé de chiffrement
-- CIN vit uniquement dans la variable d'environnement CIN_ENCRYPTION_KEY ;
-- le jeton du portail n'est stocké que sous forme d'empreinte SHA-256.
-- Délais et version de notice paramétrables par société, jamais de règle
-- légale en dur.

ALTER TABLE business_settings
 ADD COLUMN portal_access_days integer NOT NULL DEFAULT 90
   CHECK(portal_access_days BETWEEN 1 AND 365),
 ADD COLUMN title_alert_days integer NOT NULL DEFAULT 30
   CHECK(title_alert_days BETWEEN 1 AND 365),
 ADD COLUMN privacy_notice_version text NOT NULL DEFAULT '1.0'
   CHECK(length(trim(privacy_notice_version)) BETWEEN 1 AND 40);

-- Acquéreur : e-mail de contact et CIN chiffrée (AES-256-GCM côté
-- application, AAD société+acquéreur). Seuls les 2 derniers caractères sont
-- conservés en clair pour l'affichage masqué ; le clair n'est jamais stocké.
ALTER TABLE clients
 ADD COLUMN email text CHECK(email IS NULL OR email ~ '^[^@ ]+@[^@ ]+\.[^@ ]+$'),
 ADD COLUMN cin_ciphertext text,
 ADD COLUMN cin_iv text,
 ADD COLUMN cin_tag text,
 ADD COLUMN cin_key_id text,
 ADD COLUMN cin_last2 text CHECK(cin_last2 IS NULL OR length(cin_last2)=2),
 ADD COLUMN cin_updated_at timestamptz,
 ADD COLUMN anonymized_at timestamptz,
 ADD CONSTRAINT clients_cin_complete CHECK(
   num_nonnulls(cin_ciphertext,cin_iv,cin_tag,cin_key_id,cin_last2) IN (0,5));

-- Avancement photos du portail : URL HTTPS du constat de jalon (facultative).
ALTER TABLE construction_milestones
 ADD COLUMN photo_url text CHECK(photo_url IS NULL OR photo_url ~ '^https://[^ ]+$');

-- Suivi TF lot par lot : une ligne par lot, créée automatiquement à la
-- création du lot (TF individuel déjà connu = éclatement enregistré).
CREATE TABLE unit_titles(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 unit_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'MOTHER_ONLY'
   CHECK(status IN ('MOTHER_ONLY','SPLIT_REQUESTED','SPLIT_REGISTERED','TRANSFERRED')),
 tf_individuel text,
 quote_part_numerator bigint CHECK(quote_part_numerator BETWEEN 1 AND 1000000000),
 quote_part_denominator bigint CHECK(quote_part_denominator BETWEEN 1 AND 1000000000),
 split_requested_at date
   CHECK(split_requested_at IS NULL OR split_requested_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date),
 split_registered_at date
   CHECK(split_registered_at IS NULL OR split_registered_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date),
 requisition_no text CHECK(requisition_no IS NULL OR length(trim(requisition_no)) BETWEEN 1 AND 140),
 conservation text CHECK(conservation IS NULL OR length(trim(conservation)) BETWEEN 2 AND 140),
 note text CHECK(note IS NULL OR length(note)<=1000),
 updated_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,unit_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,updated_by) REFERENCES users(tenant_id,id),
 CHECK((quote_part_numerator IS NULL)=(quote_part_denominator IS NULL)),
 CHECK(quote_part_numerator IS NULL OR quote_part_numerator<=quote_part_denominator),
 CHECK(split_registered_at IS NULL OR split_requested_at IS NULL
       OR split_registered_at>=split_requested_at),
 CHECK(CASE status
   WHEN 'MOTHER_ONLY' THEN tf_individuel IS NULL
   WHEN 'SPLIT_REQUESTED' THEN tf_individuel IS NULL
   ELSE nullif(trim(tf_individuel),'') IS NOT NULL END)
);
CREATE UNIQUE INDEX uq_unit_title_tf ON unit_titles(tenant_id,tf_individuel)
 WHERE tf_individuel IS NOT NULL;
CREATE INDEX unit_titles_by_status ON unit_titles(tenant_id,status);

-- Journal foncier du lot : éclatement, délivrance, transfert, hypothèque,
-- mainlevée demandée/reçue, prénotation. Append-only.
CREATE TABLE title_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 unit_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('SPLIT_REQUESTED','SPLIT_REGISTERED','TF_ISSUED',
   'TRANSFER_REGISTERED','MORTGAGE_REGISTERED','RELEASE_REQUESTED','RELEASE_RECEIVED',
   'PRENOTATION_REGISTERED','CORRECTION','NOTE')),
 event_at date NOT NULL
   CHECK(event_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date),
 reference text CHECK(reference IS NULL OR length(trim(reference)) BETWEEN 1 AND 140),
 note text CHECK(note IS NULL OR length(note)<=1000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id)
);
CREATE INDEX title_events_by_unit ON title_events(tenant_id,unit_id,event_at DESC,created_at DESC);

-- Modèles de documents du promoteur, FR / AR / bilingue, variables {…}
-- validées par l'application. Un nom actif unique par société.
CREATE TABLE document_templates(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 140),
 kind text NOT NULL CHECK(kind IN ('FUND_CALL','PAYMENT_RECEIPT','BALANCE_STATEMENT',
   'RESERVATION_CONFIRMATION','CUSTOM')),
 language text NOT NULL CHECK(language IN ('FR','AR','BILINGUAL')),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 200),
 body text NOT NULL CHECK(length(trim(body)) BETWEEN 10 AND 8000),
 is_active boolean NOT NULL DEFAULT true,
 created_by uuid, updated_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,updated_by) REFERENCES users(tenant_id,id)
);
CREATE UNIQUE INDEX uq_active_document_template_name
 ON document_templates(tenant_id,lower(trim(name))) WHERE is_active;

-- Document généré : texte figé à l'émission (instantané), empreinte SHA-256,
-- partage portail facultatif, annulation motivée. Aucun envoi externe.
CREATE TABLE generated_documents(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 template_id uuid,
 kind text NOT NULL CHECK(kind IN ('FUND_CALL','PAYMENT_RECEIPT','BALANCE_STATEMENT',
   'RESERVATION_CONFIRMATION','CUSTOM')),
 language text NOT NULL CHECK(language IN ('FR','AR','BILINGUAL')),
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 3 AND 60),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 200),
 body text NOT NULL CHECK(length(trim(body)) BETWEEN 10 AND 12000),
 sha256_hash text NOT NULL CHECK(sha256_hash ~ '^[a-f0-9]{64}$'),
 shared_with_buyer boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'ISSUED' CHECK(status IN ('ISSUED','CANCELLED')),
 cancel_reason text, cancelled_at timestamptz, cancelled_by uuid,
 issued_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,reference),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,template_id) REFERENCES document_templates(tenant_id,id),
 FOREIGN KEY(tenant_id,issued_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,cancelled_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'CANCELLED' THEN cancelled_at IS NOT NULL
     AND nullif(trim(cancel_reason),'') IS NOT NULL
   ELSE cancelled_at IS NULL END)
);
CREATE INDEX generated_documents_by_deal
 ON generated_documents(tenant_id,deal_id,created_at DESC);

-- Accès portail acquéreur : lien personnel par dossier, jeton affiché une
-- seule fois à la création, empreinte SHA-256 seule en base, expiration
-- paramétrable, révocation immédiate, un seul accès actif par dossier.
CREATE TABLE portal_access(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 client_id uuid NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REVOKED')),
 expires_at timestamptz NOT NULL,
 last_access_at timestamptz,
 access_count integer NOT NULL DEFAULT 0 CHECK(access_count>=0),
 consent_at timestamptz,
 revoked_at timestamptz, revoked_by uuid,
 revoke_reason text CHECK(revoke_reason IS NULL OR length(revoke_reason)<=300),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,revoked_by) REFERENCES users(tenant_id,id),
 CHECK(expires_at>created_at),
 CHECK(CASE status
   WHEN 'REVOKED' THEN revoked_at IS NOT NULL
   ELSE revoked_at IS NULL END)
);
CREATE UNIQUE INDEX uq_one_active_portal_per_deal
 ON portal_access(tenant_id,deal_id) WHERE status='ACTIVE';
CREATE INDEX portal_access_by_deal ON portal_access(tenant_id,deal_id,created_at DESC);

-- Demandes acquéreur depuis le portail (SAV, document, question) et réponse
-- de l'équipe. Aucun envoi externe : tout reste journalisé dans l'outil.
CREATE TABLE portal_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 client_id uuid NOT NULL,
 portal_access_id uuid,
 kind text NOT NULL DEFAULT 'SAV' CHECK(kind IN ('SAV','DOCUMENT','QUESTION','OTHER')),
 subject text NOT NULL CHECK(length(trim(subject)) BETWEEN 2 AND 160),
 body text NOT NULL CHECK(length(trim(body)) BETWEEN 2 AND 4000),
 status text NOT NULL DEFAULT 'OPEN'
   CHECK(status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED')),
 response text CHECK(response IS NULL OR length(trim(response)) BETWEEN 2 AND 4000),
 responded_by uuid, responded_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,portal_access_id) REFERENCES portal_access(tenant_id,id),
 FOREIGN KEY(tenant_id,responded_by) REFERENCES users(tenant_id,id),
 CHECK(status NOT IN ('RESOLVED','CLOSED') OR response IS NOT NULL)
);
CREATE INDEX portal_requests_by_deal ON portal_requests(tenant_id,deal_id,created_at DESC);
CREATE INDEX portal_requests_open ON portal_requests(tenant_id,status,created_at)
 WHERE status IN ('OPEN','IN_PROGRESS');

-- Consentements loi 09-08 horodatés, append-only : le dernier événement par
-- acquéreur et finalité fait foi. Source équipe ou portail acquéreur.
CREATE TABLE privacy_consents(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 client_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('SALE_MANAGEMENT','PORTAL','DOCUMENT_SHARING','MARKETING')),
 status text NOT NULL CHECK(status IN ('GRANTED','WITHDRAWN')),
 source text NOT NULL DEFAULT 'STAFF' CHECK(source IN ('STAFF','PORTAL')),
 notice_version text NOT NULL CHECK(length(trim(notice_version)) BETWEEN 1 AND 40),
 note text CHECK(note IS NULL OR length(note)<=1000),
 recorded_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,recorded_by) REFERENCES users(tenant_id,id)
);
CREATE INDEX privacy_consents_by_client
 ON privacy_consents(tenant_id,client_id,purpose,created_at DESC);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['unit_titles','title_events','document_templates',
   'generated_documents','portal_access','portal_requests','privacy_consents']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;

-- Recherche du jeton portail avant connaissance de la société, sur le même
-- principe que login_lookup : seule l'empreinte exacte présentée par le
-- visiteur ouvre la ligne, en lecture seule ; l'application pose ensuite le
-- contexte société et relit sous isolation complète.
CREATE FUNCTION ps_portal_hash() RETURNS text LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.portal_hash',true),'')
$$;
CREATE POLICY portal_lookup ON portal_access FOR SELECT
 USING (token_hash=ps_portal_hash() AND status='ACTIVE');

-- Reprise des lots existants : une ligne de suivi TF par lot. La RLS forcée
-- empêcherait le propriétaire de relire toutes les sociétés pendant la
-- migration ; elle est levée dans la transaction de migration uniquement,
-- puis réactivée et reforçée avant tout autre usage.
ALTER TABLE units DISABLE ROW LEVEL SECURITY;
ALTER TABLE unit_titles DISABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs DISABLE ROW LEVEL SECURITY;
INSERT INTO unit_titles(tenant_id,unit_id,status,tf_individuel)
SELECT tenant_id,id,
 CASE WHEN tf_individuel IS NULL THEN 'MOTHER_ONLY' ELSE 'SPLIT_REGISTERED' END,
 tf_individuel
FROM units
ON CONFLICT (tenant_id,unit_id) DO NOTHING;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE unit_titles ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_titles FORCE ROW LEVEL SECURITY;
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE units FORCE ROW LEVEL SECURITY;

-- Chaque nouveau lot naît avec son suivi TF.
CREATE FUNCTION ps_unit_title_seed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO unit_titles(tenant_id,unit_id,status,tf_individuel)
 VALUES(NEW.tenant_id,NEW.id,
   CASE WHEN NEW.tf_individuel IS NULL THEN 'MOTHER_ONLY' ELSE 'SPLIT_REGISTERED' END,
   NEW.tf_individuel)
 ON CONFLICT (tenant_id,unit_id) DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER unit_title_seed AFTER INSERT ON units
 FOR EACH ROW EXECUTE FUNCTION ps_unit_title_seed();

-- Transitions d'éclatement et synchronisation du TF individuel du lot.
CREATE FUNCTION ps_unit_title_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.unit_id<>OLD.unit_id THEN RAISE EXCEPTION 'PS:Suivi TF figé sur son lot'; END IF;
  IF NEW.status<>OLD.status AND NOT (
       (OLD.status='MOTHER_ONLY' AND NEW.status IN ('SPLIT_REQUESTED','SPLIT_REGISTERED'))
    OR (OLD.status='SPLIT_REQUESTED' AND NEW.status IN ('SPLIT_REGISTERED','MOTHER_ONLY'))
    OR (OLD.status='SPLIT_REGISTERED' AND NEW.status='TRANSFERRED'))
   THEN RAISE EXCEPTION 'PS:Transition TF interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER unit_title_guard BEFORE INSERT OR UPDATE ON unit_titles
 FOR EACH ROW EXECUTE FUNCTION ps_unit_title_guard();

CREATE FUNCTION ps_unit_title_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE units SET tf_individuel=NEW.tf_individuel
  WHERE tenant_id=NEW.tenant_id AND id=NEW.unit_id
    AND tf_individuel IS DISTINCT FROM NEW.tf_individuel;
 RETURN NEW;
END $$;
CREATE TRIGGER unit_title_sync AFTER INSERT OR UPDATE OF tf_individuel ON unit_titles
 FOR EACH ROW EXECUTE FUNCTION ps_unit_title_sync();

-- Journaux append-only : événements fonciers et consentements.
CREATE FUNCTION ps_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'PS:Journal en lecture seule'; END $$;
CREATE TRIGGER title_events_append_only BEFORE UPDATE OR DELETE ON title_events
 FOR EACH ROW EXECUTE FUNCTION ps_append_only();
CREATE TRIGGER privacy_consents_append_only BEFORE UPDATE OR DELETE ON privacy_consents
 FOR EACH ROW EXECUTE FUNCTION ps_append_only();

-- Document généré figé : seuls le partage portail et l'annulation motivée
-- peuvent bouger après émission.
CREATE FUNCTION ps_generated_document_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'ISSUED' THEN RAISE EXCEPTION 'PS:Un document naît émis'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'shared_with_buyer'-'status'-'cancel_reason'-'cancelled_at'
      -'cancelled_by'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'shared_with_buyer'-'status'-'cancel_reason'-'cancelled_at'
      -'cancelled_by'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Document généré figé hors partage et annulation'; END IF;
  IF OLD.status='CANCELLED' AND NEW.status<>'CANCELLED'
   THEN RAISE EXCEPTION 'PS:Document annulé définitif'; END IF;
  IF NEW.status='CANCELLED' AND NEW.shared_with_buyer
   THEN RAISE EXCEPTION 'PS:Un document annulé ne peut pas rester partagé au portail'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER generated_document_guard BEFORE INSERT OR UPDATE ON generated_documents
 FOR EACH ROW EXECUTE FUNCTION ps_generated_document_guard();

-- Accès portail : identité et empreinte figées, révocation définitive ;
-- seuls compteur/dernier accès/consentement/révocation bougent.
CREATE FUNCTION ps_portal_access_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'ACTIVE' THEN RAISE EXCEPTION 'PS:Un accès portail naît actif'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'last_access_at'-'access_count'-'consent_at'
      -'revoked_at'-'revoked_by'-'revoke_reason'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'last_access_at'-'access_count'-'consent_at'
      -'revoked_at'-'revoked_by'-'revoke_reason'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Accès portail figé hors usage et révocation'; END IF;
  IF OLD.status='REVOKED' AND NEW.status<>'REVOKED'
   THEN RAISE EXCEPTION 'PS:Accès portail révoqué définitif'; END IF;
  IF NEW.access_count<OLD.access_count
   THEN RAISE EXCEPTION 'PS:Compteur portail en recul'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portal_access_guard BEFORE INSERT OR UPDATE ON portal_access
 FOR EACH ROW EXECUTE FUNCTION ps_portal_access_guard();

-- Demande portail : texte de l'acquéreur figé, transitions de traitement.
CREATE FUNCTION ps_portal_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'OPEN' THEN RAISE EXCEPTION 'PS:Une demande portail naît ouverte'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'response'-'responded_by'-'responded_at'-'updated_at')
     IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'response'-'responded_by'-'responded_at'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Demande portail figée hors traitement'; END IF;
  IF NEW.status<>OLD.status AND NOT (
       (OLD.status='OPEN' AND NEW.status IN ('IN_PROGRESS','RESOLVED','CLOSED'))
    OR (OLD.status='IN_PROGRESS' AND NEW.status IN ('RESOLVED','CLOSED'))
    OR (OLD.status='RESOLVED' AND NEW.status='CLOSED'))
   THEN RAISE EXCEPTION 'PS:Transition de demande portail interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER portal_request_guard BEFORE INSERT OR UPDATE ON portal_requests
 FOR EACH ROW EXECUTE FUNCTION ps_portal_request_guard();

-- Hygiène du journal : les noms des champs CIN chiffrés et de l'empreinte du
-- jeton portail ne sont pas journalisés (les valeurs ne l'étaient déjà pas).
CREATE OR REPLACE FUNCTION ps_log() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE payload jsonb := to_jsonb(NEW); before_row jsonb := to_jsonb(OLD);
BEGIN
 INSERT INTO audit_logs(tenant_id,actor_id,action,entity,record_id,details)
 VALUES(NEW.tenant_id,ps_actor(),TG_OP,TG_TABLE_NAME,NEW.id,
 jsonb_strip_nulls(jsonb_build_object(
 'label',coalesce(payload->>'lot_code',payload->>'ref_number',payload->>'label',payload->>'name',payload->>'reference'),
 'previous',before_row->>'status','status',payload->>'status','act',payload->>'act_type',
 'validated',payload->>'validated_at','role',payload->>'role','active',payload->>'is_active',
 'fields',(SELECT jsonb_agg(k ORDER BY k) FROM jsonb_object_keys(payload) k
   WHERE payload->k IS DISTINCT FROM before_row->k
     AND k NOT LIKE 'cin\_%' AND k<>'token_hash')
 )));
 RETURN NEW;
END $$;
