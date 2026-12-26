-- Lot 1.13.0 — exercice souple + socle passkeys (drapeau fermé).
-- Aucun blocage d'écriture rétroactive, aucune règle fiscale en dur.
CREATE TABLE fiscal_years(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 2 AND 80),
 starts_at date NOT NULL,
 ends_at date NOT NULL CHECK(ends_at>=starts_at),
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),
 close_reference text,
 close_sha256_hash text CHECK(close_sha256_hash ~ '^[a-f0-9]{64}$'),
 totals jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(totals)='object'),
 closed_at timestamptz,
 closed_by uuid,
 reopened_at timestamptz,
 reopen_reason text CHECK(reopen_reason IS NULL OR length(trim(reopen_reason)) BETWEEN 2 AND 500),
 created_by uuid,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 row_version bigint NOT NULL DEFAULT 1 CHECK(row_version>=1),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,label),
 FOREIGN KEY(tenant_id,closed_by) REFERENCES users(tenant_id,id),
 FOREIGN KEY(tenant_id,created_by) REFERENCES users(tenant_id,id),
 CHECK((status='CLOSED')=(closed_at IS NOT NULL)),
 CHECK(status<>'CLOSED' OR (close_sha256_hash IS NOT NULL AND closed_by IS NOT NULL))
);
CREATE INDEX fiscal_years_by_tenant ON fiscal_years(tenant_id,starts_at DESC);
CREATE TABLE passkey_credentials(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 user_id uuid NOT NULL,
 credential_id text NOT NULL CHECK(length(credential_id) BETWEEN 16 AND 512),
 public_key text NOT NULL,
 sign_count bigint NOT NULL DEFAULT 0 CHECK(sign_count>=0),
 transports jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(transports)='array'),
 label text CHECK(label IS NULL OR length(trim(label)) BETWEEN 1 AND 120),
 last_used_at timestamptz,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 UNIQUE(tenant_id,credential_id),
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id)
);
CREATE TABLE passkey_challenges(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants,
 user_id uuid,
 purpose text NOT NULL CHECK(purpose IN ('ENROLL','ASSERT')),
 challenge_hash text NOT NULL CHECK(challenge_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id)
);
CREATE INDEX passkey_challenges_expiry ON passkey_challenges(expires_at) WHERE used_at IS NULL;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['fiscal_years','passkey_credentials','passkey_challenges']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY isolation ON %I USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant())',t);
 END LOOP;
END $$;

CREATE TRIGGER zzz_row_version BEFORE UPDATE ON fiscal_years FOR EACH ROW EXECUTE FUNCTION ps_bump_row_version();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON fiscal_years FOR EACH ROW EXECUTE FUNCTION ps_log();
DO $$
DECLARE r text;
BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND rolname<>current_user AND rolname NOT LIKE 'pg\_%'
 LOOP
  EXECUTE format('GRANT select,insert,update ON fiscal_years,passkey_credentials,passkey_challenges TO %I',r);
 END LOOP;
END $$;
