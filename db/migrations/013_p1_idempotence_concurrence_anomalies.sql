-- Lot A P1 (1.10.0) — intégrité backend : clés d'idempotence, verrouillage
-- optimiste (row_version), cadence de relances paramétrable, audit
-- avant/après, vue d'anomalies stock. Aucune règle VEFA en dur : les seuils
-- restent dans les profils et business_settings, réglables par société.
-- Sauvegarde vérifiée obligatoire avant db:migrate (voir SAUVEGARDE.md).

-- ---------------------------------------------------------------------------
-- 1. Idempotence : une clé par (société, opération, clé client). L'effet et
-- l'enregistrement du résultat vivent dans la même transaction applicative :
-- une relance même clé + même empreinte rejoue le résultat stocké (0 doublon),
-- même clé + empreinte différente est refusée (409 côté application).
-- Le statut FAILED est réservé aux futurs traitements asynchrones ; en
-- synchrone, un échec annule la transaction entière, donc aussi la clé.
-- Purge : expires_at borne la rétention (défaut 30 jours), suppression par
-- maintenance propriétaire, jamais automatique dans l'application.
-- ---------------------------------------------------------------------------
CREATE TABLE idempotency_keys(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 operation text NOT NULL CHECK(operation ~ '^[a-z][a-z0-9_.-]{2,79}$'),
 idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 200),
 payload_hash text NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
 status text NOT NULL DEFAULT 'IN_PROGRESS'
   CHECK(status IN ('IN_PROGRESS','COMPLETED','FAILED')),
 result jsonb CHECK(result IS NULL OR jsonb_typeof(result)='object'),
 actor_id uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,operation,idempotency_key),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES users(tenant_id,id),
 CHECK((status='COMPLETED') = (result IS NOT NULL)),
 CHECK(expires_at>created_at)
);
CREATE INDEX idempotency_keys_expiry ON idempotency_keys(expires_at);
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY isolation ON idempotency_keys
 USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant());
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON idempotency_keys
 FOR EACH ROW EXECUTE FUNCTION ps_log();

-- ---------------------------------------------------------------------------
-- 2. Verrouillage optimiste : row_version sur les tables critiques. Le
-- déclencheur zzz_* s'exécute après les gardes métier (ordre alphabétique
-- des déclencheurs BEFORE) : les gardes qui comparent la ligne figée voient
-- encore l'ancienne version, puis la version est incrémentée ici, jamais
-- par le client. Usage applicatif : UPDATE ... WHERE id=$1 AND
-- row_version=$version_lue ; 0 ligne touchée = conflit à présenter, jamais
-- d'écrasement silencieux.
-- ---------------------------------------------------------------------------
ALTER TABLE units ADD COLUMN row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1);
ALTER TABLE deals ADD COLUMN row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1);
ALTER TABLE deal_installments ADD COLUMN row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1);
ALTER TABLE fund_calls ADD COLUMN row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1);
ALTER TABLE reservation_options ADD COLUMN row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1);

CREATE FUNCTION ps_bump_row_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.row_version := OLD.row_version + 1;
 RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['units','deals','deal_installments','fund_calls','reservation_options']
 LOOP
  EXECUTE format('CREATE TRIGGER zzz_row_version BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION ps_bump_row_version()',t);
 END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Relances configurables : cadence en jours après l'échéance de l'appel
-- (ex. '0,7,15,30' = à l'échéance puis J+7, J+15, J+30), réglable par
-- société, désactivable. Valeurs de départ, pas des règles légales.
-- ---------------------------------------------------------------------------
ALTER TABLE business_settings
 ADD COLUMN reminder_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN reminder_cadence_days text NOT NULL DEFAULT '0,7,15,30'
   CHECK(reminder_cadence_days ~ '^[0-9]{1,3}(,[0-9]{1,3}){0,7}$');

-- ---------------------------------------------------------------------------
-- 4. Audit avant/après : ps_log journalise désormais, pour chaque champ
-- modifié, la valeur avant et après, en plus des clés historiques
-- (label/previous/status/fields) dont l'interface dépend. Jamais journalisés
-- en valeur : secrets (CIN chiffrée, TOTP, jeton portail), clé/empreinte
-- d'idempotence et son résultat, coordonnées directes (téléphone, e-mail),
-- champs libres volumineux (custom_data, body) et bruit technique
-- (row_version, horodatages de création/mise à jour).
-- DELETE : le rôle applicatif n'a aucun droit DELETE ; les suppressions de
-- maintenance propriétaire sur les tables critiques sont journalisées via
-- des déclencheurs dédiés (branche DELETE ci-dessous).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ps_log() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 payload jsonb := to_jsonb(NEW);
 before_row jsonb := to_jsonb(OLD);
 tenant uuid;
 record uuid;
 excluded text[] := ARRAY['token_hash','row_version','created_at','updated_at',
   'result','idempotency_key','payload_hash','custom_data','body',
   'phone','email','recipient_email','recipient_phone'];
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
     AND k<>'row_version'),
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
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['units','deals','deal_installments','fund_calls','reservation_options']
 LOOP
  EXECUTE format('CREATE TRIGGER audit_delete AFTER DELETE ON %I FOR EACH ROW EXECUTE FUNCTION ps_log()',t);
 END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Anomalies stock détectables : ce que les contraintes empêchent déjà
-- (double dossier, double option) reste visible si une donnée héritée ou une
-- maintenance l'a contourné, plus les incohérences inter-tables qu'aucune
-- contrainte unitaire ne couvre. Vue en security_invoker : la RLS des tables
-- sources s'applique avec les droits de l'appelant ; le filtre ps_tenant()
-- explicite borne en plus à la société du contexte (app.tenant).
-- « Appel sans couverture » : total des appels émis supérieur au reste non
-- payé (prix convenu - paiements). Les chèques en portefeuille ne sont pas
-- déduits ici : un appel émis normalement ne dépasse jamais ce reste, donc
-- aucun faux positif, seulement les dépassements réels.
-- ---------------------------------------------------------------------------
CREATE VIEW stock_anomalies WITH (security_invoker=true) AS
-- Lot engagé à la fois dans un dossier en cours et une option active.
SELECT d.tenant_id,'DOUBLE_ENGAGEMENT_DEAL_OPTION'::text AS kind,'danger'::text AS severity,
 u.id AS unit_id,d.id AS deal_id,NULL::uuid AS installment_id,NULL::uuid AS fund_call_id,
 u.lot_code,
 jsonb_build_object('deal_status',d.status,'option_id',o.id,'option_expires_at',o.expires_at) AS details
FROM deals d
JOIN units u ON u.tenant_id=d.tenant_id AND u.id=d.unit_id
JOIN reservation_options o ON o.tenant_id=d.tenant_id AND o.unit_id=d.unit_id AND o.status='ACTIVE'
WHERE d.tenant_id=ps_tenant() AND d.status IN ('DRAFT','ACTIVE')
UNION ALL
-- Plus d'un dossier en cours sur le même lot (index partiel contourné/hérité).
SELECT d.tenant_id,'DOUBLE_ENGAGEMENT_DEALS','danger',d.unit_id,NULL,NULL,NULL,
 (SELECT lot_code FROM units u WHERE u.tenant_id=d.tenant_id AND u.id=d.unit_id),
 jsonb_build_object('active_deals',count(*),'deal_ids',jsonb_agg(d.id))
FROM deals d
WHERE d.tenant_id=ps_tenant() AND d.status IN ('DRAFT','ACTIVE')
GROUP BY d.tenant_id,d.unit_id HAVING count(*)>1
UNION ALL
-- Plus d'une option active sur le même lot.
SELECT o.tenant_id,'DOUBLE_ENGAGEMENT_OPTIONS','danger',o.unit_id,NULL,NULL,NULL,
 (SELECT lot_code FROM units u WHERE u.tenant_id=o.tenant_id AND u.id=o.unit_id),
 jsonb_build_object('active_options',count(*),'option_ids',jsonb_agg(o.id))
FROM reservation_options o
WHERE o.tenant_id=ps_tenant() AND o.status='ACTIVE'
GROUP BY o.tenant_id,o.unit_id HAVING count(*)>1
UNION ALL
-- Option active expirée non balayée : le lot paraît réservé alors qu'il est libre.
SELECT o.tenant_id,'OPTION_EXPIRED_UNSWEPT','warning',o.unit_id,NULL,NULL,NULL,u.lot_code,
 jsonb_build_object('option_id',o.id,'expires_at',o.expires_at)
FROM reservation_options o
JOIN units u ON u.tenant_id=o.tenant_id AND u.id=o.unit_id
WHERE o.tenant_id=ps_tenant() AND o.status='ACTIVE' AND o.expires_at<=now()
UNION ALL
-- Statut du lot incohérent avec ses dossiers.
SELECT u.tenant_id,'UNIT_STATUS_MISMATCH','warning',u.id,NULL,NULL,NULL,u.lot_code,
 jsonb_build_object('unit_status',u.status,
   'active_deals',(SELECT count(*) FROM deals d WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.id AND d.status IN ('DRAFT','ACTIVE')))
FROM units u
WHERE u.tenant_id=ps_tenant() AND (
 (u.status='AVAILABLE' AND EXISTS(SELECT 1 FROM deals d WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.id AND d.status IN ('DRAFT','ACTIVE')))
 OR (u.status<>'AVAILABLE' AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.tenant_id=u.tenant_id AND d.unit_id=u.id AND d.status IN ('DRAFT','ACTIVE','CLOSED'))))
UNION ALL
-- Échéancier courant incohérent : somme des montants ou des pourcentages
-- différente du prix convenu / de 100 % (correction de prix, donnée héritée).
SELECT d.tenant_id,'SCHEDULE_MISMATCH','warning',d.unit_id,d.id,NULL,NULL,u.lot_code,
 jsonb_build_object('generation',g.generation,'scheduled_total',g.total,
   'agreed_price',d.agreed_price,'percent_total',g.percent_total)
FROM deals d
JOIN units u ON u.tenant_id=d.tenant_id AND u.id=d.unit_id
JOIN LATERAL (
 SELECT i.generation,sum(i.amount) AS total,sum(i.percent) AS percent_total
 FROM deal_installments i
 WHERE i.tenant_id=d.tenant_id AND i.deal_id=d.id AND i.status<>'CANCELLED'
   AND i.generation=(SELECT max(i2.generation) FROM deal_installments i2
     WHERE i2.tenant_id=d.tenant_id AND i2.deal_id=d.id AND i2.status<>'CANCELLED')
 GROUP BY i.generation
) g ON true
WHERE d.tenant_id=ps_tenant() AND d.status IN ('DRAFT','ACTIVE')
 AND (g.total<>d.agreed_price OR g.percent_total<>100)
UNION ALL
-- Échéance marquée appelée sans appel émis correspondant.
SELECT i.tenant_id,'CALLED_WITHOUT_ISSUED_CALL','danger',d.unit_id,i.deal_id,i.id,NULL,u.lot_code,
 jsonb_build_object('label',i.label,'due_at',i.due_at,'amount',i.amount)
FROM deal_installments i
JOIN deals d ON d.tenant_id=i.tenant_id AND d.id=i.deal_id
JOIN units u ON u.tenant_id=d.tenant_id AND u.id=d.unit_id
WHERE i.tenant_id=ps_tenant() AND i.status='CALLED'
 AND NOT EXISTS(SELECT 1 FROM fund_calls c WHERE c.tenant_id=i.tenant_id
   AND c.installment_id=i.id AND c.status='ISSUED')
UNION ALL
-- Appel émis dont l'échéance n'est plus appelée (annulée ou revenue prévue).
SELECT c.tenant_id,'ISSUED_CALL_ON_UNCALLED_INSTALLMENT','danger',d.unit_id,c.deal_id,c.installment_id,c.id,u.lot_code,
 jsonb_build_object('reference',c.reference,'installment_status',i.status,'amount',c.amount)
FROM fund_calls c
JOIN deal_installments i ON i.tenant_id=c.tenant_id AND i.id=c.installment_id
JOIN deals d ON d.tenant_id=c.tenant_id AND d.id=c.deal_id
JOIN units u ON u.tenant_id=d.tenant_id AND u.id=d.unit_id
WHERE c.tenant_id=ps_tenant() AND c.status='ISSUED' AND i.status<>'CALLED'
UNION ALL
-- Appels émis au-delà du reste non payé : appels sans couverture.
SELECT d.tenant_id,'CALLS_EXCEED_UNCOVERED','danger',d.unit_id,d.id,NULL,NULL,u.lot_code,
 jsonb_build_object('issued_total',c.total,'paid_total',coalesce(p.total,0),
   'agreed_price',d.agreed_price)
FROM deals d
JOIN units u ON u.tenant_id=d.tenant_id AND u.id=d.unit_id
JOIN (SELECT tenant_id,deal_id,sum(amount) AS total FROM fund_calls
      WHERE status='ISSUED' GROUP BY tenant_id,deal_id) c
  ON c.tenant_id=d.tenant_id AND c.deal_id=d.id
LEFT JOIN (SELECT tenant_id,deal_id,sum(amount) AS total FROM payments
      GROUP BY tenant_id,deal_id) p
  ON p.tenant_id=d.tenant_id AND p.deal_id=d.id
WHERE d.tenant_id=ps_tenant()
 AND c.total>d.agreed_price-coalesce(p.total,0)
UNION ALL
-- Appel encore émis sur un dossier résilié.
SELECT c.tenant_id,'ISSUED_CALL_ON_CANCELLED_DEAL','danger',d.unit_id,c.deal_id,c.installment_id,c.id,u.lot_code,
 jsonb_build_object('reference',c.reference,'amount',c.amount,'due_at',c.due_at)
FROM fund_calls c
JOIN deals d ON d.tenant_id=c.tenant_id AND d.id=c.deal_id
JOIN units u ON u.tenant_id=d.tenant_id AND u.id=d.unit_id
WHERE c.tenant_id=ps_tenant() AND c.status='ISSUED' AND d.status='CANCELLED';

-- ---------------------------------------------------------------------------
-- 6. Droits du rôle applicatif : scripts/database.ts accorde une liste
-- explicite de tables (hors périmètre de ce lot) ; ici on accorde la nouvelle
-- table et la vue aux rôles de connexion non privilégiés existants (le rôle
-- runtime), jamais à PUBLIC. Un rôle runtime créé après cette migration
-- devra recevoir ces deux GRANT lors de sa création.
-- ---------------------------------------------------------------------------
DO $$
DECLARE r text;
BEGIN
 FOR r IN
  SELECT rolname FROM pg_roles
  WHERE rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
    AND rolname<>current_user AND rolname NOT LIKE 'pg\_%'
 LOOP
  EXECUTE format('GRANT select,insert,update ON idempotency_keys TO %I',r);
  EXECUTE format('GRANT select ON stock_anomalies TO %I',r);
 END LOOP;
END $$;
