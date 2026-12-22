-- Le navigateur doit être approuvé séparément pour chaque compte et société.
ALTER TABLE users DROP CONSTRAINT users_email_check,
 DROP CONSTRAINT users_auth_provider_check,
 ADD COLUMN access_id uuid NOT NULL DEFAULT gen_random_uuid(),
 ADD CONSTRAINT users_email_check CHECK (length(email)<=254 AND email=lower(trim(email))
   AND email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
 ADD CONSTRAINT users_auth_provider_check CHECK(auth_provider IN ('GOOGLE','DEVICE','LOCAL')),
 ALTER COLUMN auth_provider SET DEFAULT 'DEVICE';

CREATE TABLE access_devices(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL, user_id uuid NOT NULL,
 fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 approved_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now()+interval '90 days'),
 revoked_at timestamptz,
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id)
);
CREATE UNIQUE INDEX uq_live_device ON access_devices(tenant_id,user_id,fingerprint) WHERE revoked_at IS NULL;
ALTER TABLE access_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY isolation ON access_devices USING(tenant_id=ps_tenant()) WITH CHECK(tenant_id=ps_tenant());
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON access_devices FOR EACH ROW EXECUTE FUNCTION ps_log();

CREATE FUNCTION ps_remove_devices() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD.is_active AND NOT NEW.is_active) OR OLD.email<>NEW.email THEN
  NEW.access_id:=gen_random_uuid();
  UPDATE access_devices SET revoked_at=clock_timestamp()
  WHERE tenant_id=OLD.tenant_id AND user_id=OLD.id AND revoked_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER disable_access BEFORE UPDATE OF is_active,email ON users
 FOR EACH ROW EXECUTE FUNCTION ps_remove_devices();
