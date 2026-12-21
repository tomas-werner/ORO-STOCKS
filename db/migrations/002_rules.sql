CREATE FUNCTION ps_tenant() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.tenant',true),'')::uuid
$$;
CREATE FUNCTION ps_actor() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.actor',true),'')::uuid
$$;
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_context ON tenants USING(id=ps_tenant()) WITH CHECK(id=ps_tenant());
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['users','projects','units','clients','notaries','deals','notary_acts','payments','encumbrances','custom_field_definitions','audit_logs','saved_views']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
 END LOOP;
END $$;
CREATE POLICY login_lookup ON users FOR SELECT USING (email=current_setting('app.email',true) AND is_active);
CREATE POLICY my_views ON saved_views AS RESTRICTIVE USING (user_id=ps_actor()) WITH CHECK (user_id=ps_actor());

CREATE FUNCTION ps_block() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'PS:Journal en lecture seule'; END $$;
CREATE TRIGGER no_rewrite BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION ps_block();

CREATE FUNCTION ps_log() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE payload jsonb := to_jsonb(NEW); before_row jsonb := to_jsonb(OLD);
BEGIN
 INSERT INTO audit_logs(tenant_id,actor_id,action,entity,record_id,details)
 VALUES(NEW.tenant_id,ps_actor(),TG_OP,TG_TABLE_NAME,NEW.id,
 jsonb_strip_nulls(jsonb_build_object(
 'label',coalesce(payload->>'lot_code',payload->>'ref_number',payload->>'label',payload->>'name',payload->>'reference'),
 'previous',before_row->>'status','status',payload->>'status','act',payload->>'act_type',
 'validated',payload->>'validated_at','role',payload->>'role','active',payload->>'is_active',
 'fields',(SELECT jsonb_agg(k ORDER BY k) FROM jsonb_object_keys(payload) k WHERE payload->k IS DISTINCT FROM before_row->k)
 )));
 RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['users','projects','units','clients','notaries','deals','notary_acts','payments','encumbrances','custom_field_definitions','saved_views']
 LOOP EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t); END LOOP;
END $$;
CREATE FUNCTION ps_deal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT status INTO s FROM units WHERE tenant_id=NEW.tenant_id AND id=NEW.unit_id FOR UPDATE;
  IF s IS DISTINCT FROM 'AVAILABLE' OR NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'PS:Lot indisponible'; END IF;
 ELSIF NEW.unit_id<>OLD.unit_id OR (NEW.status<>OLD.status AND pg_trigger_depth()=1) THEN
  RAISE EXCEPTION 'PS:Changement de dossier interdit';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER deal_guard BEFORE INSERT OR UPDATE ON deals FOR EACH ROW EXECUTE FUNCTION ps_deal_guard();

CREATE FUNCTION ps_unit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (TG_OP='INSERT' AND NEW.status<>'AVAILABLE') OR (TG_OP='UPDATE' AND NEW.status<>OLD.status AND pg_trigger_depth()=1)
 THEN RAISE EXCEPTION 'PS:Le statut du lot est piloté par les actes'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER unit_guard BEFORE INSERT OR UPDATE ON units FOR EACH ROW EXECUTE FUNCTION ps_unit_guard();

CREATE FUNCTION ps_check_act() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d deals%ROWTYPE; s text; r text;
BEGIN
 IF TG_OP='UPDATE' AND (OLD.validated_at IS NOT NULL OR OLD.superseded_at IS NOT NULL OR OLD.deal_id<>NEW.deal_id OR OLD.act_type<>NEW.act_type OR
 (OLD.sha256_hash IS NOT NULL AND (NEW.sha256_hash,NEW.cloudinary_public_id,NEW.cloudinary_asset_id,NEW.cloudinary_version) IS DISTINCT FROM
 (OLD.sha256_hash,OLD.cloudinary_public_id,OLD.cloudinary_asset_id,OLD.cloudinary_version))) THEN
 RAISE EXCEPTION 'PS:Acte ou document déjà figé'; END IF;
 SELECT * INTO d FROM deals WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id FOR UPDATE;
 IF NOT FOUND OR d.status NOT IN ('DRAFT','ACTIVE') THEN RAISE EXCEPTION 'PS:Dossier terminé ou introuvable'; END IF;
 SELECT status INTO s FROM units WHERE tenant_id=d.tenant_id AND id=d.unit_id FOR UPDATE;
 IF NEW.act_type<>'RESILIATION' AND NEW.act_type IS DISTINCT FROM
 (CASE s WHEN 'AVAILABLE' THEN 'COMPROMIS' WHEN 'COMPROMIS' THEN 'ACTE_VENTE' WHEN 'SOLD' THEN 'EXPEDITION' END)
 THEN RAISE EXCEPTION 'PS:Ordre des actes incorrect'; END IF;
 IF greatest(NEW.sent_at,NEW.reminded_at,NEW.signed_at,NEW.registered_at,NEW.received_at)>(now() AT TIME ZONE 'Africa/Casablanca')::date
 THEN RAISE EXCEPTION 'PS:Date future interdite'; END IF;
 IF NEW.validated_at IS NOT NULL THEN
  SELECT role INTO r FROM users WHERE tenant_id=d.tenant_id AND id=ps_actor() AND is_active;
  IF NEW.validated_by IS DISTINCT FROM ps_actor() OR r IS NULL OR
   (r<>'ADMIN' AND r<>CASE WHEN NEW.act_type='RESILIATION' THEN 'DAF' ELSE 'JURIDIQUE' END)
  THEN RAISE EXCEPTION 'PS:Validation refusée pour ce rôle'; END IF;
  IF NEW.act_type='RESILIATION' AND nullif(trim(d.cancellation_reason),'') IS NULL THEN RAISE EXCEPTION 'PS:Motif de résiliation requis'; END IF;
  IF NEW.act_type='EXPEDITION' AND (NEW.registered_at IS NULL OR nullif(trim(NEW.dgi_receipt_number),'') IS NULL OR nullif(trim(NEW.ancfcc_requisition_no),'') IS NULL)
  THEN RAISE EXCEPTION 'PS:Compléter la date d’enregistrement, le reçu DGI et la référence ANCFCC'; END IF;
  IF EXISTS(SELECT 1 FROM notary_acts a WHERE a.deal_id=d.id AND a.validated_at IS NOT NULL AND a.signed_at>NEW.signed_at)
  THEN RAISE EXCEPTION 'PS:Signature antérieure à l’acte précédent'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_stage BEFORE INSERT OR UPDATE ON notary_acts FOR EACH ROW EXECUTE FUNCTION ps_check_act();
CREATE FUNCTION ps_apply_act() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u uuid;
BEGIN
 UPDATE deals SET status=CASE NEW.act_type WHEN 'EXPEDITION' THEN 'CLOSED' WHEN 'RESILIATION' THEN 'CANCELLED' ELSE 'ACTIVE' END
 WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id RETURNING unit_id INTO u;
 UPDATE units SET status=CASE NEW.act_type WHEN 'COMPROMIS' THEN 'COMPROMIS' WHEN 'ACTE_VENTE' THEN 'SOLD'
 WHEN 'EXPEDITION' THEN 'CLOSED' WHEN 'RESILIATION' THEN 'AVAILABLE' END WHERE tenant_id=NEW.tenant_id AND id=u;
 RETURN NEW;
END $$;
CREATE TRIGGER trg_notary_act_validated AFTER INSERT OR UPDATE OF validated_at ON notary_acts
 FOR EACH ROW WHEN(NEW.validated_at IS NOT NULL) EXECUTE FUNCTION ps_apply_act();

CREATE FUNCTION ps_mortgage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE units SET mortgage_status=CASE WHEN NEW.released_at IS NOT NULL THEN 'RELEASED' WHEN NEW.requested_at IS NOT NULL THEN 'REQUESTED' ELSE 'MORTGAGED' END
 WHERE tenant_id=NEW.tenant_id AND id=NEW.unit_id;
 RETURN NEW;
END $$;
CREATE TRIGGER mortgage_sync AFTER INSERT OR UPDATE ON encumbrances FOR EACH ROW EXECUTE FUNCTION ps_mortgage();
CREATE FUNCTION ps_cash() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price numeric; st text; total numeric;
BEGIN
 SELECT agreed_price,status INTO price,st FROM deals WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id FOR UPDATE;
 IF st='CANCELLED' OR greatest(NEW.paid_at,NEW.released_at)>(now() AT TIME ZONE 'Africa/Casablanca')::date THEN RAISE EXCEPTION 'PS:Date future ou dossier résilié'; END IF;
 IF TG_OP='UPDATE' AND (OLD.is_released OR NOT NEW.is_released OR (to_jsonb(OLD)-'is_released'-'released_at'-'vat_amount') IS DISTINCT FROM (to_jsonb(NEW)-'is_released'-'released_at'-'vat_amount'))
 THEN RAISE EXCEPTION 'PS:Seul le déblocage du séquestre est autorisé'; END IF;
 SELECT coalesce(sum(amount),0) INTO total FROM payments WHERE tenant_id=NEW.tenant_id AND deal_id=NEW.deal_id AND id<>NEW.id;
 IF total+NEW.amount>price THEN RAISE EXCEPTION 'PS:Le total dépasse le prix convenu'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_payment BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION ps_cash();
