-- Exécuter dans une base neuve. Les clés étrangères composées incluent la société.
CREATE TABLE tenants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE);
CREATE TABLE users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL, email text NOT NULL CHECK(email=lower(email) AND email ~ '^[^@ ]+@gmail\.com$'),
 role text NOT NULL CHECK(role IN ('ADMIN','DAF','JURIDIQUE','COMPTABLE','COMMERCIAL')),
 auth_provider text NOT NULL DEFAULT 'GOOGLE' CHECK(auth_provider='GOOGLE'),
 google_sub text, avatar_url text, is_active boolean NOT NULL DEFAULT true, last_login_at timestamptz,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,email), UNIQUE(tenant_id,google_sub)
);
CREATE TABLE projects(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL, city text NOT NULL, tf_mere text NOT NULL,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,name), UNIQUE(tenant_id,tf_mere)
);
CREATE TABLE units(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 project_id uuid NOT NULL, lot_code text NOT NULL CHECK(lot_code=upper(trim(lot_code)) AND length(lot_code)>0), tf_individuel text,
 kind text NOT NULL CHECK(kind IN ('Appartement','Commerce','Parking')), area numeric(10,2) NOT NULL CHECK(area>0),
 base_price numeric(15,2) NOT NULL CHECK(base_price>=0),
 status text NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','COMPROMIS','SOLD','CLOSED')),
 mortgage_status text NOT NULL DEFAULT 'FREE' CHECK(mortgage_status IN ('FREE','MORTGAGED','REQUESTED','RELEASED')),
 custom_data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(custom_data)='object'),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,project_id,lot_code), UNIQUE(tenant_id,tf_individuel),
 FOREIGN KEY(tenant_id,project_id) REFERENCES projects(tenant_id,id)
);
CREATE TABLE clients(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL, phone text, UNIQUE(tenant_id,id)
);
CREATE TABLE notaries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 name text NOT NULL, city text NOT NULL, email text, phone text, UNIQUE(tenant_id,id), UNIQUE(tenant_id,name,city)
);
CREATE TABLE deals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 unit_id uuid NOT NULL, client_id uuid NOT NULL, notary_id uuid NOT NULL,
 agreed_price numeric(15,2) NOT NULL CHECK(agreed_price>0),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','CLOSED','CANCELLED')),
 compromis_deadline date, cancellation_reason text, penalty_retained numeric(15,2) NOT NULL DEFAULT 0 CHECK(penalty_retained>=0 AND penalty_retained<=agreed_price),
 created_at timestamptz NOT NULL DEFAULT now(), custom_data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(custom_data)='object'),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 FOREIGN KEY(tenant_id,client_id) REFERENCES clients(tenant_id,id),
 FOREIGN KEY(tenant_id,notary_id) REFERENCES notaries(tenant_id,id)
);
CREATE UNIQUE INDEX uq_one_active_deal_per_unit ON deals(tenant_id,unit_id) WHERE status IN ('DRAFT','ACTIVE');
CREATE TABLE notary_acts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 deal_id uuid NOT NULL, act_type text NOT NULL CHECK(act_type IN ('COMPROMIS','ACTE_VENTE','EXPEDITION','RESILIATION')),
 ref_number text, dgi_receipt_number text, ancfcc_requisition_no text, sent_at date NOT NULL,
 reminded_at date, signed_at date, registered_at date, received_at date,
 cloudinary_public_id text UNIQUE, cloudinary_asset_id text UNIQUE, cloudinary_version bigint,
 sha256_hash text CHECK(sha256_hash ~ '^[a-f0-9]{64}$'), validated_at timestamptz, validated_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), superseded_at timestamptz,
 custom_data jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(custom_data)='object'),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 FOREIGN KEY(tenant_id,validated_by) REFERENCES users(tenant_id,id),
 CHECK(reminded_at>=sent_at), CHECK(signed_at>=sent_at OR act_type='EXPEDITION'),
 CHECK(registered_at IS NULL OR (signed_at IS NOT NULL AND registered_at>=signed_at)),
 CHECK(received_at IS NULL OR (signed_at IS NOT NULL AND received_at>=signed_at AND received_at>=sent_at AND received_at>=coalesce(registered_at,signed_at))),
 CHECK(num_nonnulls(cloudinary_public_id,cloudinary_asset_id,cloudinary_version,sha256_hash) IN(0,4)),
 CHECK(validated_at IS NULL OR (validated_by IS NOT NULL AND superseded_at IS NULL AND signed_at IS NOT NULL AND received_at IS NOT NULL AND sha256_hash IS NOT NULL AND nullif(trim(ref_number),'') IS NOT NULL))
);
CREATE UNIQUE INDEX uq_pending_act ON notary_acts(tenant_id,deal_id) WHERE validated_at IS NULL AND superseded_at IS NULL;
CREATE UNIQUE INDEX uq_validated_stage ON notary_acts(tenant_id,deal_id,act_type) WHERE validated_at IS NOT NULL;
CREATE INDEX acts_by_deal ON notary_acts(tenant_id,deal_id,created_at DESC);
CREATE TABLE payments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, deal_id uuid NOT NULL,
 paid_at date NOT NULL, amount numeric(15,2) NOT NULL CHECK(amount>0), method text NOT NULL,
 reference text NOT NULL, is_escrow boolean NOT NULL, is_released boolean NOT NULL, released_at date,
 vat_rate numeric(5,2) NOT NULL CHECK(vat_rate BETWEEN 0 AND 100),
 vat_amount numeric(15,2) GENERATED ALWAYS AS (round(amount*vat_rate/(100+vat_rate),2)) STORED,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,deal_id,reference), FOREIGN KEY(tenant_id,deal_id) REFERENCES deals(tenant_id,id),
 CHECK(is_escrow OR is_released), CHECK(is_released=(released_at IS NOT NULL)), CHECK(released_at>=paid_at)
);
CREATE TABLE encumbrances(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, unit_id uuid NOT NULL,
 bank text NOT NULL, reference text NOT NULL, requested_at date, released_at date,
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,unit_id) REFERENCES units(tenant_id,id),
 CHECK(released_at IS NULL OR (requested_at IS NOT NULL AND released_at>=requested_at))
);
CREATE UNIQUE INDEX one_unreleased ON encumbrances(tenant_id,unit_id) WHERE released_at IS NULL;
CREATE TABLE custom_field_definitions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 entity_type text NOT NULL CHECK(entity_type IN ('units','deals','notary_acts')),
 field_key text NOT NULL CHECK(field_key ~ '^cf_[a-z0-9_]+$'), label text NOT NULL,
 field_type text NOT NULL CHECK(field_type IN ('TEXT','NUMBER','DATE','BOOLEAN','SELECT')),
 options jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(options)='array'),
 is_archived boolean NOT NULL DEFAULT false, sort_order integer NOT NULL DEFAULT 0,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,entity_type,field_key)
);
CREATE UNIQUE INDEX active_label ON custom_field_definitions(tenant_id,entity_type,lower(label)) WHERE NOT is_archived;
CREATE TABLE saved_views(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants,
 user_id uuid NOT NULL, name text NOT NULL, entity_type text NOT NULL CHECK(entity_type IN ('units','deals','finance','vault')),
 hidden jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(hidden)='array'),
 UNIQUE(tenant_id,user_id,entity_type,name), FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id)
);
CREATE TABLE audit_logs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, actor_id uuid,
 action text NOT NULL, entity text NOT NULL, record_id uuid, details jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES users(tenant_id,id)
);
CREATE INDEX recent_logs ON audit_logs(tenant_id,created_at DESC);
