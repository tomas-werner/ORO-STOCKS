-- Version 1.8.0 : TOTP branché à la connexion (anti-rejeu), annulation
-- encadrée d'une résiliation et déblocage tracé du séquestre après
-- résiliation. Paramètres par société, sans validation métier externe :
-- la société règle fenêtre et conditions sous sa responsabilité.
-- Sauvegarde vérifiée obligatoire avant db:migrate (voir SAUVEGARDE.md).

ALTER TABLE users ADD COLUMN totp_last_counter bigint;

-- Une résiliation annulée garde sa validation dans l'historique : undone_at
-- la distingue, la contrainte et l'index d'unicité des étapes validées
-- l'excluent pour permettre une nouvelle résiliation ultérieure.
ALTER TABLE notary_acts ADD COLUMN undone_at timestamptz;
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO c FROM pg_constraint
  WHERE conrelid='notary_acts'::regclass AND contype='c'
    AND pg_get_constraintdef(oid) LIKE '%superseded_at IS NULL%';
 IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE notary_acts DROP CONSTRAINT %I',c); END IF;
END $$;
ALTER TABLE notary_acts ADD CONSTRAINT notary_acts_validated_check
 CHECK(validated_at IS NULL OR (validated_by IS NOT NULL
   AND (superseded_at IS NULL OR undone_at IS NOT NULL)
   AND signed_at IS NOT NULL AND received_at IS NOT NULL
   AND sha256_hash IS NOT NULL AND nullif(trim(ref_number),'') IS NOT NULL));
DROP INDEX uq_validated_stage;
CREATE UNIQUE INDEX uq_validated_stage ON notary_acts(tenant_id,deal_id,act_type)
 WHERE validated_at IS NOT NULL AND undone_at IS NULL;

ALTER TABLE business_settings
 ADD COLUMN resiliation_undo_days integer NOT NULL DEFAULT 30
   CHECK(resiliation_undo_days BETWEEN 0 AND 365),
 ADD COLUMN escrow_release_after_cancel boolean NOT NULL DEFAULT true,
 ADD COLUMN escrow_release_reason_required boolean NOT NULL DEFAULT true;

-- Contexte transactionnel posé par l'application pour une annulation de
-- résiliation précise : les gardes ci-dessous n'ouvrent que ce chemin,
-- pour un acteur actif ADMIN/DAF (JURIDIQUE admis si la résiliation
-- n'était pas encore validée), et rien d'autre.
CREATE FUNCTION ps_undo_act() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.resiliation_undo',true),'')::uuid
$$;
CREATE FUNCTION ps_actor_role(p_tenant uuid) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT role FROM users WHERE tenant_id=p_tenant AND id=ps_actor() AND is_active
$$;

CREATE OR REPLACE FUNCTION ps_deal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT status INTO s FROM units WHERE tenant_id=NEW.tenant_id AND id=NEW.unit_id FOR UPDATE;
  IF s IS DISTINCT FROM 'AVAILABLE' OR NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'PS:Lot indisponible'; END IF;
 ELSIF NEW.unit_id<>OLD.unit_id THEN
  RAISE EXCEPTION 'PS:Changement de dossier interdit';
 ELSIF NEW.status<>OLD.status AND pg_trigger_depth()=1 THEN
  -- Restauration après annulation d'une résiliation validée.
  IF NOT (OLD.status='CANCELLED' AND NEW.status IN ('DRAFT','ACTIVE')
    AND ps_actor_role(NEW.tenant_id) IN ('ADMIN','DAF')
    AND EXISTS(SELECT 1 FROM notary_acts a WHERE a.id=ps_undo_act()
      AND a.tenant_id=NEW.tenant_id AND a.deal_id=NEW.id
      AND a.act_type='RESILIATION' AND a.superseded_at IS NOT NULL))
  THEN RAISE EXCEPTION 'PS:Changement de dossier interdit'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ps_unit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (TG_OP='INSERT' AND NEW.status<>'AVAILABLE') OR (TG_OP='UPDATE' AND NEW.status<>OLD.status AND pg_trigger_depth()=1)
 THEN
  -- Restauration du lot libéré par la résiliation annulée, s'il est libre.
  IF NOT (TG_OP='UPDATE' AND OLD.status='AVAILABLE'
    AND NEW.status IN ('AVAILABLE','COMPROMIS','SOLD')
    AND ps_actor_role(NEW.tenant_id) IN ('ADMIN','DAF')
    AND EXISTS(SELECT 1 FROM notary_acts a JOIN deals d
        ON d.tenant_id=a.tenant_id AND d.id=a.deal_id
      WHERE a.id=ps_undo_act() AND a.tenant_id=NEW.tenant_id
        AND a.act_type='RESILIATION' AND a.superseded_at IS NOT NULL
        AND d.unit_id=NEW.id))
  THEN RAISE EXCEPTION 'PS:Le statut du lot est piloté par les actes'; END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ps_check_act() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d deals%ROWTYPE; s text; r text;
BEGIN
 IF TG_OP='UPDATE' AND ps_undo_act() IS NOT NULL THEN
  r:=ps_actor_role(NEW.tenant_id);
  -- Annulation de la résiliation elle-même : seul superseded_at change.
  IF OLD.id=ps_undo_act() AND OLD.act_type='RESILIATION' AND OLD.superseded_at IS NULL
    AND OLD.undone_at IS NULL AND NEW.superseded_at IS NOT NULL AND NEW.undone_at IS NOT NULL
    AND (to_jsonb(OLD)-'superseded_at'-'undone_at')
        IS NOT DISTINCT FROM (to_jsonb(NEW)-'superseded_at'-'undone_at')
    AND r IS NOT NULL
    AND (CASE WHEN OLD.validated_at IS NOT NULL THEN r IN ('ADMIN','DAF')
              ELSE r IN ('ADMIN','DAF','JURIDIQUE') END)
  THEN RETURN NEW; END IF;
  -- Restauration des actes remplacés lors de la préparation de la
  -- résiliation annulée : seul superseded_at repasse à NULL.
  IF OLD.superseded_at IS NOT NULL AND NEW.superseded_at IS NULL
    AND (to_jsonb(OLD)-'superseded_at') IS NOT DISTINCT FROM (to_jsonb(NEW)-'superseded_at')
    AND r IS NOT NULL AND r IN ('ADMIN','DAF','JURIDIQUE')
    AND EXISTS(SELECT 1 FROM notary_acts a WHERE a.id=ps_undo_act()
      AND a.tenant_id=NEW.tenant_id AND a.deal_id=NEW.deal_id
      AND a.act_type='RESILIATION' AND a.superseded_at IS NOT NULL)
  THEN RETURN NEW; END IF;
 END IF;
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

-- Séquestre après résiliation : seul le déblocage (is_released/released_at,
-- montant inchangé) reste possible sur un dossier résilié, par un acteur
-- ADMIN/DAF/COMPTABLE ; paramètres, motif et audit sont côté application.
-- Toute saisie ou correction sur dossier résilié reste interdite.
CREATE OR REPLACE FUNCTION ps_cash() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price numeric; st text; total numeric; r text;
BEGIN
 SELECT agreed_price,status INTO price,st FROM deals WHERE tenant_id=NEW.tenant_id AND id=NEW.deal_id FOR UPDATE;
 IF greatest(NEW.paid_at,NEW.released_at)>(now() AT TIME ZONE 'Africa/Casablanca')::date
 THEN RAISE EXCEPTION 'PS:Date future interdite'; END IF;
 IF st='CANCELLED' THEN
  IF NOT (TG_OP='UPDATE' AND NOT OLD.is_released AND NEW.is_released
    AND NEW.amount=OLD.amount
    AND (to_jsonb(OLD)-'is_released'-'released_at'-'vat_amount')
        IS NOT DISTINCT FROM (to_jsonb(NEW)-'is_released'-'released_at'-'vat_amount'))
  THEN RAISE EXCEPTION 'PS:Dossier résilié : seul le déblocage du séquestre est autorisé'; END IF;
  r:=ps_actor_role(NEW.tenant_id);
  IF r IS NULL OR r NOT IN ('ADMIN','DAF','COMPTABLE')
  THEN RAISE EXCEPTION 'PS:Déblocage après résiliation refusé pour ce rôle'; END IF;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(OLD)-'is_released'-'released_at'-'vat_amount'-'amount') IS DISTINCT FROM (to_jsonb(NEW)-'is_released'-'released_at'-'vat_amount'-'amount')
  THEN RAISE EXCEPTION 'PS:Seuls le déblocage du séquestre et la correction du montant sont autorisés'; END IF;
  IF NEW.amount<>OLD.amount THEN
   SELECT role INTO r FROM users WHERE tenant_id=NEW.tenant_id AND id=ps_actor() AND is_active;
   IF r IS NULL OR r NOT IN ('ADMIN','DAF','COMPTABLE') THEN RAISE EXCEPTION 'PS:Correction de paiement refusée pour ce rôle'; END IF;
   IF OLD.is_released AND r NOT IN ('ADMIN','DAF') THEN RAISE EXCEPTION 'PS:Paiement encaissé : correction réservée à la DAF'; END IF;
  END IF;
  IF NOT OLD.is_released AND NEW.is_released THEN
   NULL; -- déblocage, contrôlé par l'application (paramètres, motif, audit)
  ELSIF OLD.is_released IS DISTINCT FROM NEW.is_released OR OLD.released_at IS DISTINCT FROM NEW.released_at THEN
   RAISE EXCEPTION 'PS:Seuls le déblocage du séquestre et la correction du montant sont autorisés';
  END IF;
 END IF;
 SELECT coalesce(sum(amount),0) INTO total FROM payments WHERE tenant_id=NEW.tenant_id AND deal_id=NEW.deal_id AND id<>NEW.id;
 IF total+ps_live_cheques(NEW.tenant_id,NEW.deal_id,'00000000-0000-0000-0000-000000000000'::uuid)+NEW.amount>price
 THEN RAISE EXCEPTION 'PS:Le total dépasse le prix convenu (chèques en portefeuille inclus)'; END IF;
 RETURN NEW;
END $$;

-- Le journal ne nomme jamais les colonnes du secret TOTP.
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
     AND k NOT LIKE 'cin\_%' AND k NOT LIKE 'totp\_%' AND k<>'token_hash')
 )));
 RETURN NEW;
END $$;
