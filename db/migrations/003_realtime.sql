-- Signaler un changement une fois la transaction validée. Aucun nom ni montant.
CREATE FUNCTION ps_after_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('oro_stocks_changes', NEW.tenant_id::text);
 RETURN NEW;
END $$;
CREATE TRIGGER notify_after_change AFTER INSERT ON audit_logs
 FOR EACH ROW EXECUTE FUNCTION ps_after_change();
