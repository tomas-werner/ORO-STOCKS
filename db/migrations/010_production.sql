-- Lot 6 production : index de pagination et second facteur optionnel.
-- Aucun secret TOTP en clair : seul un chiffré applicatif peut être stocké,
-- l'activation reste facultative et ne casse pas l'auth par navigateur.

ALTER TABLE users
 ADD COLUMN totp_ciphertext text,
 ADD COLUMN totp_iv text,
 ADD COLUMN totp_tag text,
 ADD COLUMN totp_key_id text,
 ADD COLUMN totp_enabled_at timestamptz,
 ADD CONSTRAINT users_totp_complete CHECK(
   num_nonnulls(totp_ciphertext,totp_iv,totp_tag,totp_key_id) IN (0,4));

CREATE INDEX IF NOT EXISTS units_tenant_lot_page ON units(tenant_id,lot_code,id);
CREATE INDEX IF NOT EXISTS deals_tenant_created_page ON deals(tenant_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS acts_tenant_created_page ON notary_acts(tenant_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS payments_tenant_paid_page ON payments(tenant_id,paid_at DESC,id);
CREATE INDEX IF NOT EXISTS clients_tenant_name_page ON clients(tenant_id,name,id);
CREATE INDEX IF NOT EXISTS audit_tenant_created_page ON audit_logs(tenant_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS acts_cloudinary_public_id_idx
 ON notary_acts(cloudinary_public_id) WHERE cloudinary_public_id IS NOT NULL;
