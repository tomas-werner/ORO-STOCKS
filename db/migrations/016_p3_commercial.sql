-- Lot C P3 1.14.0 — extension commerciale, quatre drapeaux société fermés
-- par défaut. Aucune règle VEFA, fiscale ou juridique en dur : taux, délais
-- et publications sont des paramètres de chaque société, sous sa
-- responsabilité, sans validation métier externe. Ces outils ne remplacent
-- pas un notaire, un expert-comptable ni un conseil juridique.
-- Sauvegarde vérifiée obligatoire avant db:migrate (voir SAUVEGARDE.md).

-- ---------------------------------------------------------------------------
-- 1. Drapeaux société : false par défaut, activation explicite par société.
-- Le slug de vitrine est l'identifiant public choisi par la société (jamais
-- un UUID) ; il ne publie rien tant que public_showcase est faux.
-- ---------------------------------------------------------------------------
ALTER TABLE business_settings
 ADD COLUMN agency_allocations boolean NOT NULL DEFAULT false,
 ADD COLUMN launch_eoi boolean NOT NULL DEFAULT false,
 ADD COLUMN public_showcase boolean NOT NULL DEFAULT false,
 ADD COLUMN whatsapp_drafts boolean NOT NULL DEFAULT false,
 ADD COLUMN public_showcase_slug text
   CHECK(public_showcase_slug IS NULL
     OR public_showcase_slug ~ '^[a-z0-9][a-z0-9-]{2,63}$');
CREATE UNIQUE INDEX uq_public_showcase_slug
 ON business_settings(public_showcase_slug)
 WHERE public_showcase_slug IS NOT NULL;

-- Recherche publique de la vitrine avant connaissance de la société, même
-- principe que portal_lookup (009) : seul le slug exact d'une société ayant
-- activé la vitrine ouvre sa ligne de paramètres, en lecture seule ;
-- l'application pose ensuite le contexte société et relit sous isolation
-- complète. Slug inconnu ou vitrine fermée : aucune ligne, 404 uniforme.
CREATE FUNCTION ps_showcase_slug() RETURNS text LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.showcase_slug',true),'')
$$;
CREATE POLICY showcase_lookup ON business_settings FOR SELECT
 USING (public_showcase AND public_showcase_slug=ps_showcase_slug());

-- ---------------------------------------------------------------------------
-- 2. Agences et allocations non bloquantes : une allocation est une
-- information commerciale (plusieurs agences peuvent recevoir le même lot),
-- elle ne change ni le statut du lot, ni les options, ni les dossiers.
-- ---------------------------------------------------------------------------
CREATE TABLE agencies(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 160),
 contact_name text CHECK(contact_name IS NULL OR length(trim(contact_name)) BETWEEN 2 AND 160),
 email text CHECK(email IS NULL OR length(trim(email)) BETWEEN 3 AND 180),
 phone text CHECK(phone IS NULL OR length(trim(phone)) BETWEEN 6 AND 40),
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','ARCHIVED')),
 archived_at timestamptz,
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK((status='ARCHIVED')=(archived_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_agency_name_active
 ON agencies(tenant_id,lower(trim(name))) WHERE status='ACTIVE';

CREATE TABLE agency_allocations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 agency_id uuid NOT NULL,
 unit_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','CANCELLED')),
 starts_at date NOT NULL DEFAULT (now() AT TIME ZONE 'Africa/Casablanca')::date,
 expires_at date NOT NULL,
 cancelled_at timestamptz,
 cancel_reason text CHECK(cancel_reason IS NULL OR length(trim(cancel_reason)) BETWEEN 2 AND 500),
 body text CHECK(body IS NULL OR length(body) BETWEEN 1 AND 2000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,agency_id) REFERENCES agencies(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(expires_at>=starts_at),
 CHECK((status='CANCELLED')=(cancelled_at IS NOT NULL)),
 CHECK(status<>'CANCELLED' OR cancel_reason IS NOT NULL)
);
-- Pas d'unicité par lot : c'est précisément le caractère non bloquant.
CREATE INDEX agency_allocations_by_unit
 ON agency_allocations(tenant_id,unit_id,status,expires_at);
CREATE INDEX agency_allocations_by_agency
 ON agency_allocations(tenant_id,agency_id,status,expires_at);

-- ---------------------------------------------------------------------------
-- 3. Attribution unique par dossier, taux et base figés à la création.
-- Base de commission : encaissé débloqué uniquement (payments.is_released),
-- plafonné au prix convenu figé (commission_base_amount). Un chèque en
-- portefeuille n'est pas un paiement ; un séquestre non débloqué a
-- is_released=false : ni l'un ni l'autre ne crée de commission.
-- ---------------------------------------------------------------------------
CREATE TABLE deal_agency_attributions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 agency_id uuid NOT NULL,
 allocation_id uuid,
 commission_rate_pct numeric(5,2) NOT NULL
   CHECK(commission_rate_pct>0 AND commission_rate_pct<=100),
 commission_base_kind text NOT NULL DEFAULT 'RELEASED_RECEIPTS'
   CHECK(commission_base_kind='RELEASED_RECEIPTS'),
 commission_base_amount numeric(15,2) NOT NULL CHECK(commission_base_amount>0),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,deal_id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,agency_id) REFERENCES agencies(tenant_id,id),
 FOREIGN KEY(tenant_id,allocation_id) REFERENCES agency_allocations(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id)
);

-- Règlements de commission append-only : aucune mise à jour, aucune
-- suppression (déclencheur + droits select/insert seulement). Une erreur se
-- corrige par un nouveau règlement négatif ? Non : montant strictement
-- positif, plafond vérifié à l'insertion ; toute correction relève d'un
-- geste comptable externe tracé, pas d'une réécriture silencieuse.
CREATE TABLE agency_commission_settlements(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 attribution_id uuid NOT NULL,
 agency_id uuid NOT NULL,
 amount numeric(15,2) NOT NULL CHECK(amount>0),
 paid_at date NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 120),
 body text CHECK(body IS NULL OR length(body) BETWEEN 1 AND 2000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,attribution_id,reference),
 FOREIGN KEY(tenant_id,attribution_id) REFERENCES deal_agency_attributions(tenant_id,id),
 FOREIGN KEY(tenant_id,agency_id) REFERENCES agencies(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id)
);
CREATE INDEX commission_settlements_by_attribution
 ON agency_commission_settlements(tenant_id,attribution_id,created_at);

-- ---------------------------------------------------------------------------
-- 4. File de lancement EOI (expression of interest) : ordre horodaté,
-- anti-doublon par contact normalisé (empreinte), aucun acompte, aucun
-- droit, aucune réservation — la file ne crée ni option ni dossier.
-- ---------------------------------------------------------------------------
CREATE TABLE launch_campaigns(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 project_id uuid,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 160),
 status text NOT NULL DEFAULT 'DRAFT'
   CHECK(status IN ('DRAFT','OPEN','CLOSED','CANCELLED')),
 opens_at timestamptz,
 closes_at timestamptz,
 body text CHECK(body IS NULL OR length(body) BETWEEN 1 AND 2000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(opens_at IS NULL OR closes_at IS NULL OR closes_at>opens_at)
);
CREATE TABLE eoi_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 campaign_id uuid NOT NULL,
 client_id uuid,
 unit_id uuid,
 full_name text NOT NULL CHECK(length(trim(full_name)) BETWEEN 2 AND 160),
 phone text CHECK(phone IS NULL OR length(trim(phone)) BETWEEN 6 AND 40),
 email text CHECK(email IS NULL OR length(trim(email)) BETWEEN 3 AND 180),
 contact_hash text NOT NULL CHECK(contact_hash ~ '^[a-f0-9]{64}$'),
 status text NOT NULL DEFAULT 'QUEUED'
   CHECK(status IN ('QUEUED','CONTACTED','WITHDRAWN','CLOSED')),
 queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 queue_seq bigint GENERATED ALWAYS AS IDENTITY,
 decided_at timestamptz,
 body text CHECK(body IS NULL OR length(body) BETWEEN 1 AND 2000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,campaign_id) REFERENCES launch_campaigns(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(phone IS NOT NULL OR email IS NOT NULL),
 CHECK((status IN ('WITHDRAWN','CLOSED'))=(decided_at IS NOT NULL))
);
-- Anti-doublon : un seul rang vivant par contact et par campagne.
CREATE UNIQUE INDEX uq_eoi_live_contact
 ON eoi_entries(tenant_id,campaign_id,contact_hash)
 WHERE status IN ('QUEUED','CONTACTED');
CREATE INDEX eoi_entries_queue
 ON eoi_entries(tenant_id,campaign_id,queued_at,queue_seq);

-- ---------------------------------------------------------------------------
-- 5. Vitrine publique : opt-in par lot en plus de l'opt-in société, prix
-- publié seulement si publish_price. La projection publique (liste blanche)
-- est construite côté application : jamais TF, jamais client, jamais UUID.
-- ---------------------------------------------------------------------------
CREATE TABLE showcase_units(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 unit_id uuid NOT NULL,
 is_published boolean NOT NULL DEFAULT false,
 publish_price boolean NOT NULL DEFAULT false,
 public_label text CHECK(public_label IS NULL OR length(trim(public_label)) BETWEEN 2 AND 160),
 published_at timestamptz,
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,unit_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(publish_price=false OR is_published),
 CHECK((is_published)=(published_at IS NOT NULL))
);
CREATE INDEX showcase_units_published
 ON showcase_units(tenant_id,is_published) WHERE is_published;

-- Nouvelle finalité de consentement WHATSAPP (la contrainte de 009 ne
-- connaissait que quatre finalités).
ALTER TABLE privacy_consents DROP CONSTRAINT privacy_consents_purpose_check;
ALTER TABLE privacy_consents ADD CONSTRAINT privacy_consents_purpose_check
 CHECK(purpose IN ('SALE_MANAGEMENT','PORTAL','DOCUMENT_SHARING','MARKETING','WHATSAPP'));

-- ---------------------------------------------------------------------------
-- 6. Brouillons WhatsApp consentis (finalité WHATSAPP) : préparation
-- interne uniquement. Aucun envoi, aucun lien wa.me, provider et sent_at
-- structurellement nuls. L'envoi éventuel reste le geste manuel de la
-- société, hors de l'application.
-- ---------------------------------------------------------------------------
CREATE TABLE whatsapp_drafts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 client_id uuid NOT NULL,
 deal_id uuid,
 recipient_phone text NOT NULL CHECK(length(trim(recipient_phone)) BETWEEN 6 AND 40),
 body text NOT NULL CHECK(length(trim(body)) BETWEEN 2 AND 4000),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','DISCARDED')),
 consent_purpose text NOT NULL DEFAULT 'WHATSAPP' CHECK(consent_purpose='WHATSAPP'),
 consent_recorded_at timestamptz NOT NULL,
 provider text CHECK(provider IS NULL),
 sent_at timestamptz CHECK(sent_at IS NULL),
 discarded_at timestamptz,
 discard_reason text CHECK(discard_reason IS NULL OR length(trim(discard_reason)) BETWEEN 2 AND 500),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(body !~* 'wa\.me|api\.whatsapp\.com|whatsapp://'),
 CHECK((status='DISCARDED')=(discarded_at IS NOT NULL)),
 CHECK(status<>'DISCARDED' OR discard_reason IS NOT NULL)
);
CREATE INDEX whatsapp_drafts_by_client
 ON whatsapp_drafts(tenant_id,client_id,created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. Gardes métier en base : naissance dans le statut initial, rattachements
-- et taux/base figés, transitions fermées, plafond de règlement sur
-- encaissé débloqué, append-only des règlements.
-- ---------------------------------------------------------------------------
CREATE FUNCTION ps_commercial_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 attribution deal_agency_attributions%ROWTYPE;
 released numeric;
 earned numeric;
 settled numeric;
 -- Accès par JSONB : toutes les tables gardées n'ont pas les mêmes colonnes
 -- (attributions et vitrine n'ont pas de status), un accès NEW.<champ>
 -- direct échouerait sur les tables sans ce champ.
 payload jsonb := to_jsonb(NEW);
 before_row jsonb := to_jsonb(OLD);
BEGIN
 IF TG_TABLE_NAME='agency_commission_settlements' THEN
  IF TG_OP<>'INSERT' THEN
   RAISE EXCEPTION 'PS:Règlement de commission append-only : ni modification ni suppression';
  END IF;
  SELECT * INTO attribution FROM deal_agency_attributions
   WHERE tenant_id=NEW.tenant_id AND id=NEW.attribution_id FOR UPDATE;
  IF NOT FOUND OR attribution.agency_id<>NEW.agency_id THEN
   RAISE EXCEPTION 'PS:Attribution introuvable pour cette agence';
  END IF;
  -- Encaissé débloqué seulement : is_released, jamais un chèque en
  -- portefeuille (absent de payments) ni un séquestre non débloqué.
  SELECT coalesce(sum(amount),0) INTO released FROM payments
   WHERE tenant_id=NEW.tenant_id AND deal_id=attribution.deal_id AND is_released;
  earned := floor(least(released,attribution.commission_base_amount)
                  * attribution.commission_rate_pct) / 100;
  SELECT coalesce(sum(amount),0) INTO settled FROM agency_commission_settlements
   WHERE tenant_id=NEW.tenant_id AND attribution_id=NEW.attribution_id;
  IF settled + NEW.amount > earned THEN
   RAISE EXCEPTION 'PS:Règlement au-delà de la commission acquise sur encaissé débloqué';
  END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
  IF (TG_TABLE_NAME='agencies' AND payload->>'status'<>'ACTIVE')
     OR (TG_TABLE_NAME='agency_allocations' AND payload->>'status'<>'ACTIVE')
     OR (TG_TABLE_NAME='launch_campaigns' AND payload->>'status'<>'DRAFT')
     OR (TG_TABLE_NAME='eoi_entries' AND payload->>'status'<>'QUEUED')
     OR (TG_TABLE_NAME='whatsapp_drafts' AND payload->>'status'<>'DRAFT') THEN
   RAISE EXCEPTION 'PS:Naissance dans le statut initial uniquement';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.tenant_id<>OLD.tenant_id THEN
  RAISE EXCEPTION 'PS:Société figée';
 END IF;
 IF TG_TABLE_NAME='deal_agency_attributions' THEN
  RAISE EXCEPTION 'PS:Attribution figée : taux, base, agence et dossier ne se modifient pas';
 END IF;
 -- Rattachements figés par table (comparaison JSONB, champs absents = null).
 IF (TG_TABLE_NAME='agency_allocations'
       AND (payload->>'agency_id'<>before_row->>'agency_id'
            OR payload->>'unit_id'<>before_row->>'unit_id'))
    OR (TG_TABLE_NAME='launch_campaigns'
       AND payload->>'project_id' IS DISTINCT FROM before_row->>'project_id')
    OR (TG_TABLE_NAME='eoi_entries'
       AND (payload->>'campaign_id'<>before_row->>'campaign_id'
            OR payload->>'contact_hash'<>before_row->>'contact_hash'
            OR payload->>'queued_at'<>before_row->>'queued_at'))
    OR (TG_TABLE_NAME='showcase_units'
       AND payload->>'unit_id'<>before_row->>'unit_id')
    OR (TG_TABLE_NAME='whatsapp_drafts'
       AND (payload->>'client_id'<>before_row->>'client_id'
            OR payload->>'body'<>before_row->>'body'
            OR payload->>'recipient_phone'<>before_row->>'recipient_phone'
            OR payload->>'consent_purpose'<>before_row->>'consent_purpose'
            OR payload->>'consent_recorded_at'<>before_row->>'consent_recorded_at')) THEN
  RAISE EXCEPTION 'PS:Rattachement ou contenu figé pour cette table';
 END IF;
 IF payload->>'status' IS DISTINCT FROM before_row->>'status' AND NOT (
       (TG_TABLE_NAME='agencies' AND before_row->>'status'='ACTIVE' AND payload->>'status'='ARCHIVED')
    OR (TG_TABLE_NAME='agency_allocations' AND before_row->>'status'='ACTIVE' AND payload->>'status'='CANCELLED')
    OR (TG_TABLE_NAME='launch_campaigns' AND (
          (before_row->>'status'='DRAFT' AND payload->>'status' IN ('OPEN','CANCELLED'))
       OR (before_row->>'status'='OPEN' AND payload->>'status' IN ('CLOSED','CANCELLED'))))
    OR (TG_TABLE_NAME='eoi_entries' AND (
          (before_row->>'status'='QUEUED' AND payload->>'status' IN ('CONTACTED','WITHDRAWN','CLOSED'))
       OR (before_row->>'status'='CONTACTED' AND payload->>'status' IN ('WITHDRAWN','CLOSED'))))
    OR (TG_TABLE_NAME='whatsapp_drafts' AND before_row->>'status'='DRAFT' AND payload->>'status'='DISCARDED')
    OR TG_TABLE_NAME='showcase_units') THEN
  RAISE EXCEPTION 'PS:Transition interdite pour cette table';
 END IF;
 RETURN NEW;
END $$;

-- Journal d'audit : ne jamais journaliser en valeur les identifiants
-- d'accès/appareil ni l'empreinte de contact EOI (correctif audit 1.14.0,
-- même esprit que l'exclusion des secrets en 013).
CREATE OR REPLACE FUNCTION ps_log() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 payload jsonb := to_jsonb(NEW);
 before_row jsonb := to_jsonb(OLD);
 tenant uuid;
 record uuid;
 excluded text[] := ARRAY['token_hash','row_version','created_at','updated_at',
   'result','idempotency_key','payload_hash','custom_data','body',
   'phone','email','recipient_email','recipient_phone',
   'access_id','fingerprint','google_sub','contact_hash'];
BEGIN
 IF TG_OP='DELETE' THEN
  payload := before_row;
  tenant := (before_row->>'tenant_id')::uuid;
  record := (before_row->>'id')::uuid;
 ELSE
  tenant := NEW.tenant_id;
  record := NEW.id;
 END IF;
 INSERT INTO audit_logs(tenant_id,actor_id,action,entity,record_id,details)
 VALUES(tenant,ps_actor(),TG_OP,TG_TABLE_NAME,record,
 jsonb_strip_nulls(jsonb_build_object(
 'label',coalesce(payload->>'lot_code',payload->>'ref_number',payload->>'label',payload->>'name',payload->>'reference'),
 'previous',before_row->>'status','status',payload->>'status','act',payload->>'act_type',
 'validated',payload->>'validated_at','role',payload->>'role','active',payload->>'is_active',
 'fields',(SELECT jsonb_agg(k ORDER BY k) FROM jsonb_object_keys(payload) k
   WHERE (TG_OP='INSERT' OR payload->k IS DISTINCT FROM before_row->k)
     AND k NOT LIKE 'cin\_%' AND k NOT LIKE 'totp\_%' AND k<>'token_hash'
     AND k<>'row_version' AND NOT (k = ANY(excluded))),
 'before',CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE
   (SELECT coalesce(jsonb_object_agg(k,before_row->k),'{}'::jsonb)
    FROM jsonb_object_keys(before_row) k
    WHERE payload->k IS DISTINCT FROM before_row->k
      AND k NOT LIKE 'cin\_%' AND k NOT LIKE 'totp\_%'
      AND NOT (k = ANY(excluded))) END,
 'after',CASE WHEN TG_OP='DELETE' THEN '{}'::jsonb ELSE
   (SELECT coalesce(jsonb_object_agg(k,payload->k),'{}'::jsonb)
    FROM jsonb_object_keys(payload) k
    WHERE (TG_OP='INSERT' OR payload->k IS DISTINCT FROM before_row->k)
      AND k NOT LIKE 'cin\_%' AND k NOT LIKE 'totp\_%'
      AND NOT (k = ANY(excluded))) END
 )));
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;

-- Cloisonnement par société, garde, verrouillage optimiste et audit.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['agencies','agency_allocations',
   'deal_agency_attributions','agency_commission_settlements',
   'launch_campaigns','eoi_entries','showcase_units','whatsapp_drafts']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
  EXECUTE format('CREATE TRIGGER commercial_guard BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_commercial_guard()',t);
  EXECUTE format('CREATE TRIGGER zzz_row_version BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_bump_row_version()',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;
-- Append-only aussi contre DELETE/TRUNCATE propriétaire distrait.
CREATE TRIGGER settlements_no_delete BEFORE DELETE OR TRUNCATE
 ON agency_commission_settlements FOR EACH STATEMENT EXECUTE FUNCTION ps_block();

-- Droits du rôle applicatif : même principe que 013/014/015, jamais PUBLIC,
-- sans DELETE ; règlements en select/insert seulement (append-only).
-- scripts/database.ts porte la même liste explicite pour un rôle créé après.
DO $$
DECLARE r text;
BEGIN
 FOR r IN
  SELECT rolname FROM pg_roles
  WHERE rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
    AND rolname<>current_user AND rolname NOT LIKE 'pg\_%'
 LOOP
  EXECUTE format('GRANT select,insert,update ON agencies,agency_allocations,deal_agency_attributions,launch_campaigns,eoi_entries,showcase_units,whatsapp_drafts TO %I',r);
  EXECUTE format('GRANT select,insert ON agency_commission_settlements TO %I',r);
  EXECUTE format('GRANT usage,select ON SEQUENCE eoi_entries_queue_seq_seq TO %I',r);
 END LOOP;
END $$;
