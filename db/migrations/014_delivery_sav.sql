-- Lot P2-C — checklist dossier + livraison / SAV léger.
-- Aucune règle VEFA ou juridique en dur : étapes, délais et exigence de PV
-- sont des paramètres société (business_settings) ou des étapes fournies à
-- la création, modifiables sous la responsabilité de la société, sans
-- validation métier externe. L'empreinte SHA-256 du PV trace le contenu
-- enregistré ; elle ne vaut ni signature ni validation juridique et ne
-- remplace pas un notaire, un expert-comptable ni un conseil juridique.
-- Sauvegarde vérifiée obligatoire avant db:migrate (voir SAUVEGARDE.md).

-- ---------------------------------------------------------------------------
-- 1. Paramètres société. Modèles d'étapes : tableau JSON vide = modèle de
-- départ de lib/delivery.ts ; tableau non vide = modèle propre à la
-- société, validé côté application à l'écriture et à la création.
-- ---------------------------------------------------------------------------
ALTER TABLE business_settings
 ADD COLUMN delivery_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN delivery_pv_required boolean NOT NULL DEFAULT false,
 ADD COLUMN sav_default_due_days integer NOT NULL DEFAULT 14
   CHECK(sav_default_due_days BETWEEN 1 AND 365),
 ADD COLUMN delivery_dossier_template jsonb NOT NULL DEFAULT '[]'
   CHECK(jsonb_typeof(delivery_dossier_template)='array'),
 ADD COLUMN delivery_handover_template jsonb NOT NULL DEFAULT '[]'
   CHECK(jsonb_typeof(delivery_handover_template)='array');

-- ---------------------------------------------------------------------------
-- 2. Checklists par dossier : une checklist dossier et une livraison
-- actives au plus par dossier (index partiel) ; l'historique terminé ou
-- annulé reste consultable. Le champ libre s'appelle body, comme
-- portal_requests, pour rester hors des valeurs journalisées par ps_log.
-- ---------------------------------------------------------------------------
CREATE TABLE delivery_checklists(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('DOSSIER','LIVRAISON')),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 160),
 status text NOT NULL DEFAULT 'OPEN'
   CHECK(status IN ('OPEN','IN_PROGRESS','COMPLETED','CANCELLED')),
 due_at date,
 pv_reference text CHECK(pv_reference IS NULL OR length(trim(pv_reference)) BETWEEN 1 AND 120),
 pv_signed_at date,
 pv_sha256_hash text CHECK(pv_sha256_hash ~ '^[a-f0-9]{64}$'),
 completed_at timestamptz,
 completed_by uuid,
 cancelled_at timestamptz,
 cancel_reason text CHECK(cancel_reason IS NULL OR length(trim(cancel_reason)) BETWEEN 2 AND 500),
 body text CHECK(body IS NULL OR length(body) BETWEEN 1 AND 4000),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,completed_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK((status='COMPLETED')=(completed_at IS NOT NULL)),
 CHECK(completed_at IS NULL OR completed_by IS NOT NULL),
 CHECK((status='CANCELLED')=(cancelled_at IS NOT NULL)),
 CHECK(status<>'CANCELLED' OR cancel_reason IS NOT NULL),
 -- L'empreinte ne se pose qu'avec la référence et la date du PV.
 CHECK(pv_sha256_hash IS NULL OR (pv_reference IS NOT NULL AND pv_signed_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_one_active_checklist_per_deal_kind
 ON delivery_checklists(tenant_id,deal_id,kind)
 WHERE status IN ('OPEN','IN_PROGRESS');
CREATE INDEX delivery_checklists_by_deal
 ON delivery_checklists(tenant_id,deal_id,created_at DESC);
CREATE INDEX delivery_checklists_open
 ON delivery_checklists(tenant_id,status,due_at)
 WHERE status IN ('OPEN','IN_PROGRESS');

CREATE TABLE delivery_checklist_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 checklist_id uuid NOT NULL,
 sort_order integer NOT NULL CHECK(sort_order BETWEEN 1 AND 1000),
 item_key text NOT NULL CHECK(item_key ~ '^[a-z][a-z0-9_]{1,63}$'),
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 2 AND 160),
 is_required boolean NOT NULL DEFAULT true,
 status text NOT NULL DEFAULT 'PENDING'
   CHECK(status IN ('PENDING','DONE','NOT_APPLICABLE','BLOCKED')),
 due_at date,
 body text CHECK(body IS NULL OR length(body) BETWEEN 1 AND 4000),
 done_at timestamptz,
 done_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,checklist_id,item_key),
 UNIQUE(tenant_id,checklist_id,sort_order),
 FOREIGN KEY(tenant_id,checklist_id) REFERENCES delivery_checklists(tenant_id,id),
 FOREIGN KEY(tenant_id,done_by) REFERENCES users(tenant_id,id),
 CHECK((status='DONE')=(done_at IS NOT NULL)),
 CHECK(done_at IS NULL OR done_by IS NOT NULL),
 -- Une réserve / un blocage se décrit : pas de BLOCKED muet.
 CHECK(status<>'BLOCKED' OR nullif(trim(coalesce(body,'')),'') IS NOT NULL)
);
CREATE INDEX delivery_items_by_checklist
 ON delivery_checklist_items(tenant_id,checklist_id,sort_order);

-- ---------------------------------------------------------------------------
-- 3. SAV léger interne : cas rattaché au dossier, éventuellement à une
-- réserve (point de checklist) ou à une demande portail acquéreur
-- existante. Aucun envoi externe, comme le reste de l'application.
-- ---------------------------------------------------------------------------
CREATE TABLE sav_cases(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL,
 checklist_item_id uuid,
 portal_request_id uuid,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 160),
 body text NOT NULL CHECK(length(trim(body)) BETWEEN 2 AND 4000),
 priority text NOT NULL DEFAULT 'NORMAL' CHECK(priority IN ('LOW','NORMAL','HIGH')),
 status text NOT NULL DEFAULT 'OPEN'
   CHECK(status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED','CANCELLED')),
 due_at date,
 resolved_at timestamptz,
 resolved_by uuid,
 closed_at timestamptz,
 cancel_reason text CHECK(cancel_reason IS NULL OR length(trim(cancel_reason)) BETWEEN 2 AND 500),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,checklist_item_id) REFERENCES delivery_checklist_items(tenant_id,id),
 FOREIGN KEY(tenant_id,portal_request_id) REFERENCES portal_requests(tenant_id,id),
 FOREIGN KEY(tenant_id,resolved_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK((status IN ('RESOLVED','CLOSED'))=(resolved_at IS NOT NULL)),
 CHECK(resolved_at IS NULL OR resolved_by IS NOT NULL),
 CHECK((status='CLOSED')=(closed_at IS NOT NULL)),
 CHECK(status<>'CANCELLED' OR cancel_reason IS NOT NULL)
);
CREATE INDEX sav_cases_by_deal ON sav_cases(tenant_id,deal_id,created_at DESC);
CREATE INDEX sav_cases_open ON sav_cases(tenant_id,status,due_at)
 WHERE status IN ('OPEN','IN_PROGRESS');

-- ---------------------------------------------------------------------------
-- 4. Gardes : naissance dans le statut initial, champs de rattachement
-- figés, transitions de statut fermées, points figés quand la checklist
-- est terminée/annulée (réouvrir d'abord, tracé), terminaison refusée
-- tant qu'un point obligatoire reste à faire ou qu'une réserve est
-- ouverte. L'exigence PV éventuelle est un paramètre société appliqué
-- côté application (lib/server/delivery.ts), pas une règle en dur ici.
-- ---------------------------------------------------------------------------
CREATE FUNCTION ps_delivery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text;
BEGIN
 IF TG_TABLE_NAME='delivery_checklist_items' THEN
  SELECT status INTO parent_status FROM delivery_checklists
   WHERE tenant_id=NEW.tenant_id AND id=NEW.checklist_id;
  IF parent_status IN ('COMPLETED','CANCELLED') THEN
   RAISE EXCEPTION 'PS:Checklist terminée ou annulée : réouvrir avant de modifier ses points';
  END IF;
  IF TG_OP='INSERT' THEN
   IF NEW.status<>'PENDING' THEN RAISE EXCEPTION 'PS:Un point naît à faire'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.tenant_id<>OLD.tenant_id OR NEW.checklist_id<>OLD.checklist_id
     OR NEW.item_key<>OLD.item_key THEN
   RAISE EXCEPTION 'PS:Point figé sur sa checklist et sa clé';
  END IF;
  IF NEW.status<>OLD.status AND NOT (
       (OLD.status='PENDING' AND NEW.status IN ('DONE','NOT_APPLICABLE','BLOCKED'))
    OR (OLD.status='BLOCKED' AND NEW.status IN ('PENDING','DONE','NOT_APPLICABLE'))
    OR (OLD.status IN ('DONE','NOT_APPLICABLE') AND NEW.status='PENDING'))
   THEN RAISE EXCEPTION 'PS:Transition de point interdite'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'OPEN' THEN RAISE EXCEPTION 'PS:Naissance dans le statut ouvert uniquement'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.tenant_id<>OLD.tenant_id OR NEW.deal_id<>OLD.deal_id THEN
  RAISE EXCEPTION 'PS:Rattachement au dossier figé';
 END IF;
 IF TG_TABLE_NAME='delivery_checklists' THEN
  IF NEW.kind<>OLD.kind THEN RAISE EXCEPTION 'PS:Type de checklist figé'; END IF;
  IF NEW.status<>OLD.status AND NOT (
       (OLD.status='OPEN' AND NEW.status IN ('IN_PROGRESS','COMPLETED','CANCELLED'))
    OR (OLD.status='IN_PROGRESS' AND NEW.status IN ('COMPLETED','CANCELLED'))
    OR (OLD.status='COMPLETED' AND NEW.status='IN_PROGRESS'))
   THEN RAISE EXCEPTION 'PS:Transition de checklist interdite'; END IF;
  IF NEW.status='COMPLETED' AND OLD.status<>'COMPLETED' THEN
   IF NOT EXISTS(SELECT 1 FROM delivery_checklist_items
                  WHERE tenant_id=NEW.tenant_id AND checklist_id=NEW.id)
    THEN RAISE EXCEPTION 'PS:Checklist sans étape'; END IF;
   IF EXISTS(SELECT 1 FROM delivery_checklist_items
              WHERE tenant_id=NEW.tenant_id AND checklist_id=NEW.id
                AND (status='BLOCKED'
                     OR (is_required AND status NOT IN ('DONE','NOT_APPLICABLE'))))
    THEN RAISE EXCEPTION 'PS:Points obligatoires ou réserves encore ouverts'; END IF;
  END IF;
 ELSE
  IF NEW.checklist_item_id IS DISTINCT FROM OLD.checklist_item_id
     OR NEW.portal_request_id IS DISTINCT FROM OLD.portal_request_id THEN
   RAISE EXCEPTION 'PS:Rattachement SAV figé';
  END IF;
  IF NEW.status<>OLD.status AND NOT (
       (OLD.status='OPEN' AND NEW.status IN ('IN_PROGRESS','RESOLVED','CANCELLED'))
    OR (OLD.status='IN_PROGRESS' AND NEW.status IN ('RESOLVED','CANCELLED'))
    OR (OLD.status='RESOLVED' AND NEW.status IN ('IN_PROGRESS','CLOSED')))
   THEN RAISE EXCEPTION 'PS:Transition SAV interdite'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- Cloisonnement par société, journal d'audit et verrouillage optimiste,
-- comme le reste du modèle (migrations 006, 009, 013).
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['delivery_checklists','delivery_checklist_items','sav_cases']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
  EXECUTE format('CREATE TRIGGER delivery_guard BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_delivery_guard()',t);
  EXECUTE format('CREATE TRIGGER zzz_row_version BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_bump_row_version()',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Droits du rôle applicatif : même principe que la migration 013,
-- accordés aux rôles de connexion non privilégiés existants (le rôle
-- runtime), jamais à PUBLIC, sans DELETE. Un rôle runtime créé après
-- cette migration devra recevoir ces GRANT lors de sa création ; la
-- liste explicite de scripts/database.ts reste à compléter avec ces
-- trois tables lors du branchement.
-- ---------------------------------------------------------------------------
DO $$
DECLARE r text;
BEGIN
 FOR r IN
  SELECT rolname FROM pg_roles
  WHERE rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
    AND rolname<>current_user AND rolname NOT LIKE 'pg\_%'
 LOOP
  EXECUTE format('GRANT select,insert,update ON delivery_checklists,delivery_checklist_items,sav_cases TO %I',r);
 END LOOP;
END $$;
