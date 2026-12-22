-- Lot 3 VEFA : échéancier paramétrable par jalons chantier, appels de fonds,
-- garde-fous permis de construire / garantie d'achèvement, prénotation.
-- Aucune règle VEFA en dur : pourcentages, jalons et seuils sont paramétrables
-- par société (project_id nul) ou par programme. Les valeurs par défaut
-- ci-dessous sont des réglages de départ modifiables, pas des règles légales ;
-- les garde-fous produisent des alertes, jamais des blocages juridiques, et
-- ne remplacent pas la validation d'un notaire.

CREATE TABLE vefa_profiles(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 project_id uuid,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 140),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','ARCHIVED')),
 prenotation_threshold_pct numeric(5,2) NOT NULL DEFAULT 50
   CHECK(prenotation_threshold_pct>0 AND prenotation_threshold_pct<=100),
 guarantee_alert_days integer NOT NULL DEFAULT 30 CHECK(guarantee_alert_days BETWEEN 1 AND 365),
 permit_alert_days integer NOT NULL DEFAULT 30 CHECK(permit_alert_days BETWEEN 1 AND 365),
 fund_call_due_days integer NOT NULL DEFAULT 15 CHECK(fund_call_due_days BETWEEN 0 AND 180),
 notes text CHECK(notes IS NULL OR length(notes)<=1000),
 created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id)
);
-- Un seul profil actif par programme, un seul profil actif de société.
CREATE UNIQUE INDEX uq_one_active_vefa_profile_per_project
 ON vefa_profiles(tenant_id,project_id) WHERE status='ACTIVE' AND project_id IS NOT NULL;
CREATE UNIQUE INDEX uq_one_active_vefa_profile_per_tenant
 ON vefa_profiles(tenant_id) WHERE status='ACTIVE' AND project_id IS NULL;
CREATE INDEX vefa_profiles_by_tenant ON vefa_profiles(tenant_id,status,project_id);

CREATE TABLE vefa_profile_lines(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 profile_id uuid NOT NULL,
 sort_order integer NOT NULL CHECK(sort_order BETWEEN 1 AND 100),
 milestone_key text NOT NULL CHECK(milestone_key ~ '^[a-z0-9_]{2,60}$'),
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 2 AND 140),
 percent numeric(5,2) NOT NULL CHECK(percent>0 AND percent<=100),
 trigger_type text NOT NULL DEFAULT 'MILESTONE'
   CHECK(trigger_type IN ('SIGNING','MILESTONE','DELIVERY','MANUAL')),
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,profile_id,sort_order),
 FOREIGN KEY(tenant_id,profile_id) REFERENCES vefa_profiles(tenant_id,id)
);
CREATE UNIQUE INDEX uq_active_vefa_line_key
 ON vefa_profile_lines(tenant_id,profile_id,milestone_key) WHERE is_active;

CREATE TABLE project_compliance(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 project_id uuid NOT NULL,
 permit_number text CHECK(permit_number IS NULL OR length(trim(permit_number)) BETWEEN 1 AND 140),
 permit_issued_at date, permit_expires_at date,
 guarantee_kind text CHECK(guarantee_kind IS NULL OR length(trim(guarantee_kind)) BETWEEN 2 AND 140),
 guarantee_issuer text CHECK(guarantee_issuer IS NULL OR length(trim(guarantee_issuer)) BETWEEN 1 AND 140),
 guarantee_reference text CHECK(guarantee_reference IS NULL OR length(trim(guarantee_reference)) BETWEEN 1 AND 140),
 guarantee_amount numeric(15,2) CHECK(guarantee_amount IS NULL OR guarantee_amount>=0),
 guarantee_issued_at date, guarantee_expires_at date,
 notes text CHECK(notes IS NULL OR length(notes)<=1000),
 updated_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,project_id),
 FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id),
 FOREIGN KEY(tenant_id,updated_by) REFERENCES users(tenant_id,id),
 CHECK(permit_expires_at IS NULL OR permit_issued_at IS NULL OR permit_expires_at>=permit_issued_at),
 CHECK(guarantee_expires_at IS NULL OR guarantee_issued_at IS NULL OR guarantee_expires_at>=guarantee_issued_at)
);

CREATE TABLE construction_milestones(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 project_id uuid NOT NULL,
 milestone_key text NOT NULL CHECK(milestone_key ~ '^[a-z0-9_]{2,60}$'),
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 2 AND 140),
 sort_order integer NOT NULL DEFAULT 1 CHECK(sort_order BETWEEN 1 AND 100),
 status text NOT NULL DEFAULT 'PLANNED' CHECK(status IN ('PLANNED','REACHED','CANCELLED')),
 planned_at date, reached_at date, evidence_note text CHECK(evidence_note IS NULL OR length(evidence_note)<=1000),
 reached_by uuid, created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id),
 FOREIGN KEY(tenant_id,reached_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'REACHED' THEN reached_at IS NOT NULL
   ELSE reached_at IS NULL END),
 CHECK(reached_at IS NULL OR reached_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date)
);
CREATE UNIQUE INDEX uq_live_milestone_key
 ON construction_milestones(tenant_id,project_id,milestone_key) WHERE status<>'CANCELLED';
CREATE INDEX milestones_by_project ON construction_milestones(tenant_id,project_id,sort_order);

CREATE TABLE deal_installments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL, profile_id uuid NOT NULL,
 generation integer NOT NULL DEFAULT 1 CHECK(generation>=1),
 sort_order integer NOT NULL CHECK(sort_order BETWEEN 1 AND 100),
 milestone_key text NOT NULL CHECK(milestone_key ~ '^[a-z0-9_]{2,60}$'),
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 2 AND 140),
 trigger_type text NOT NULL CHECK(trigger_type IN ('SIGNING','MILESTONE','DELIVERY','MANUAL')),
 percent numeric(5,2) NOT NULL CHECK(percent>0 AND percent<=100),
 amount numeric(15,2) NOT NULL CHECK(amount>0),
 status text NOT NULL DEFAULT 'PLANNED' CHECK(status IN ('PLANNED','CALLED','CANCELLED')),
 due_at date, called_at date,
 created_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,deal_id,generation,sort_order),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,profile_id) REFERENCES vefa_profiles(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK(CASE status
   WHEN 'CALLED' THEN due_at IS NOT NULL AND called_at IS NOT NULL
   ELSE due_at IS NULL AND called_at IS NULL END)
);
CREATE INDEX installments_by_deal ON deal_installments(tenant_id,deal_id,generation,sort_order);
CREATE INDEX installments_due ON deal_installments(tenant_id,status,due_at) WHERE status='CALLED';

CREATE TABLE fund_calls(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 installment_id uuid NOT NULL, deal_id uuid NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 3 AND 60),
 amount numeric(15,2) NOT NULL CHECK(amount>0),
 issued_at date NOT NULL, due_at date NOT NULL,
 status text NOT NULL DEFAULT 'ISSUED' CHECK(status IN ('ISSUED','CANCELLED')),
 cancel_reason text, cancelled_at timestamptz, cancelled_by uuid,
 issued_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,reference),
 FOREIGN KEY(tenant_id,installment_id) REFERENCES deal_installments(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,issued_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,cancelled_by) REFERENCES users(tenant_id,id),
 CHECK(due_at>=issued_at),
 CHECK(issued_at<=(now() AT TIME ZONE 'Africa/Casablanca')::date),
 CHECK(CASE status
   WHEN 'ISSUED' THEN cancelled_at IS NULL
   ELSE cancelled_at IS NOT NULL AND nullif(trim(cancel_reason),'') IS NOT NULL END)
);
CREATE UNIQUE INDEX uq_one_issued_call_per_installment
 ON fund_calls(tenant_id,installment_id) WHERE status='ISSUED';
CREATE INDEX fund_calls_by_deal ON fund_calls(tenant_id,deal_id,issued_at DESC);

CREATE TABLE prenotations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'TO_REQUEST'
   CHECK(status IN ('TO_REQUEST','REQUESTED','REGISTERED','NOT_APPLICABLE')),
 threshold_pct numeric(5,2) NOT NULL DEFAULT 50 CHECK(threshold_pct>0 AND threshold_pct<=100),
 requested_at date, registered_at date,
 reference text CHECK(reference IS NULL OR length(trim(reference)) BETWEEN 1 AND 140),
 note text CHECK(note IS NULL OR length(note)<=1000),
 updated_by uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,deal_id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,updated_by) REFERENCES users(tenant_id,id),
 CHECK(registered_at IS NULL OR requested_at IS NULL OR registered_at>=requested_at),
 CHECK(status<>'REGISTERED' OR registered_at IS NOT NULL),
 CHECK(status<>'REQUESTED' OR requested_at IS NOT NULL)
);

-- Cloisonnement par société et journal d'audit, comme le reste du modèle.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['vefa_profiles','vefa_profile_lines','project_compliance',
   'construction_milestones','deal_installments','fund_calls','prenotations']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;

-- Un profil ne devient actif que si ses lignes actives totalisent 100 %.
-- L'application crée le profil en brouillon, écrit les lignes, puis active.
CREATE FUNCTION ps_vefa_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total numeric; n integer;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status='ARCHIVED' AND NEW.status<>'ARCHIVED'
  THEN RAISE EXCEPTION 'PS:Profil VEFA archivé définitivement'; END IF;
 IF NEW.status='ACTIVE' THEN
  SELECT coalesce(sum(percent),0),count(*) INTO total,n FROM vefa_profile_lines
   WHERE tenant_id=NEW.tenant_id AND profile_id=NEW.id AND is_active;
  IF n=0 OR total<>100
   THEN RAISE EXCEPTION 'PS:Échéancier VEFA incomplet : les pourcentages actifs doivent totaliser 100 %% (actuel % %%)',total;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER vefa_profile_guard BEFORE INSERT OR UPDATE ON vefa_profiles
 FOR EACH ROW EXECUTE FUNCTION ps_vefa_profile_guard();

-- La somme des lignes actives d'un profil ne dépasse jamais 100 %, et les
-- lignes d'un profil actif sont figées (repasser en brouillon pour modifier ;
-- les échéanciers déjà générés conservent leur propre copie des lignes).
CREATE FUNCTION ps_vefa_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total numeric; st text;
BEGIN
 SELECT status INTO st FROM vefa_profiles
  WHERE tenant_id=NEW.tenant_id AND id=NEW.profile_id FOR UPDATE;
 IF st IS NULL THEN RAISE EXCEPTION 'PS:Profil VEFA introuvable'; END IF;
 IF st='ACTIVE' THEN RAISE EXCEPTION 'PS:Profil VEFA actif : repasser en brouillon pour modifier les lignes'; END IF;
 IF st='ARCHIVED' THEN RAISE EXCEPTION 'PS:Profil VEFA archivé'; END IF;
 IF NEW.is_active THEN
  SELECT coalesce(sum(percent),0) INTO total FROM vefa_profile_lines
   WHERE tenant_id=NEW.tenant_id AND profile_id=NEW.profile_id AND is_active AND id<>NEW.id;
  IF total+NEW.percent>100
   THEN RAISE EXCEPTION 'PS:Les pourcentages VEFA dépassent 100 %%'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER vefa_line_guard BEFORE INSERT OR UPDATE ON vefa_profile_lines
 FOR EACH ROW EXECUTE FUNCTION ps_vefa_line_guard();

-- Transitions de jalon : prévu -> atteint / annulé, atteint figé hors note.
CREATE FUNCTION ps_milestone_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'PLANNED' THEN RAISE EXCEPTION 'PS:Un jalon naît prévu'; END IF;
 ELSE
  IF OLD.status='REACHED' THEN
   IF (to_jsonb(OLD)-'evidence_note'-'updated_at') IS DISTINCT FROM
      (to_jsonb(NEW)-'evidence_note'-'updated_at')
    THEN RAISE EXCEPTION 'PS:Jalon atteint figé hors note de constat'; END IF;
  ELSIF OLD.status='CANCELLED' THEN
   RAISE EXCEPTION 'PS:Jalon annulé définitivement';
  ELSIF NEW.status NOT IN ('PLANNED','REACHED','CANCELLED') THEN
   RAISE EXCEPTION 'PS:Transition de jalon interdite';
  END IF;
  IF (OLD.project_id,OLD.milestone_key) IS DISTINCT FROM (NEW.project_id,NEW.milestone_key)
   THEN RAISE EXCEPTION 'PS:Programme et clé de jalon figés'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER milestone_guard BEFORE INSERT OR UPDATE ON construction_milestones
 FOR EACH ROW EXECUTE FUNCTION ps_milestone_guard();

-- Une échéance générée est figée hors statut et dates d'appel ; la somme
-- d'une génération ne dépasse jamais le prix convenu du dossier.
CREATE FUNCTION ps_installment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price numeric; total numeric;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'PLANNED' THEN RAISE EXCEPTION 'PS:Une échéance naît prévue'; END IF;
  SELECT agreed_price INTO price FROM deals
   WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id FOR UPDATE;
  IF price IS NULL THEN RAISE EXCEPTION 'PS:Dossier introuvable'; END IF;
  SELECT coalesce(sum(amount),0) INTO total FROM deal_installments
   WHERE tenant_id=NEW.tenant_id AND deal_id=NEW.deal_id
     AND generation=NEW.generation AND status<>'CANCELLED';
  IF total+NEW.amount>price
   THEN RAISE EXCEPTION 'PS:L''échéancier dépasse le prix convenu'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'due_at'-'called_at'-'updated_at') IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'due_at'-'called_at'-'updated_at')
   THEN RAISE EXCEPTION 'PS:Échéance figée hors statut et appel'; END IF;
  IF NOT ((OLD.status='PLANNED' AND NEW.status IN ('CALLED','CANCELLED'))
       OR (OLD.status='CALLED' AND NEW.status='PLANNED'))
   THEN RAISE EXCEPTION 'PS:Transition d''échéance interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER installment_guard BEFORE INSERT OR UPDATE ON deal_installments
 FOR EACH ROW EXECUTE FUNCTION ps_installment_guard();

-- Un appel de fonds émis est immuable ; seule l'annulation motivée est
-- permise. Son montant ne dépasse pas l'échéance appelée.
CREATE FUNCTION ps_fund_call_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE amt numeric; did uuid;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'ISSUED' THEN RAISE EXCEPTION 'PS:Un appel de fonds naît émis'; END IF;
  SELECT amount,deal_id INTO amt,did FROM deal_installments
   WHERE tenant_id=NEW.tenant_id AND id=NEW.installment_id FOR UPDATE;
  IF amt IS NULL OR did<>NEW.deal_id THEN RAISE EXCEPTION 'PS:Échéance introuvable pour ce dossier'; END IF;
  IF NEW.amount>amt THEN RAISE EXCEPTION 'PS:Appel supérieur à l''échéance'; END IF;
 ELSE
  IF (to_jsonb(OLD)-'status'-'cancel_reason'-'cancelled_at'-'cancelled_by') IS DISTINCT FROM
     (to_jsonb(NEW)-'status'-'cancel_reason'-'cancelled_at'-'cancelled_by')
   THEN RAISE EXCEPTION 'PS:Appel de fonds immuable hors annulation'; END IF;
  IF OLD.status<>'ISSUED' OR NEW.status<>'CANCELLED'
   THEN RAISE EXCEPTION 'PS:Seule l''annulation d''un appel émis est autorisée'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fund_call_guard BEFORE INSERT OR UPDATE ON fund_calls
 FOR EACH ROW EXECUTE FUNCTION ps_fund_call_guard();
