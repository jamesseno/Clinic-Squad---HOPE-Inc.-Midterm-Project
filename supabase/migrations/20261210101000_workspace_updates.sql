BEGIN;

CREATE TABLE public.workspace_change_feed (
    id bigint PRIMARY KEY,
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX workspace_change_feed_age_idx ON public.workspace_change_feed(changed_at);
ALTER TABLE public.workspace_change_feed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_change_feed FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.workspace_change_feed TO authenticated;
CREATE POLICY workspace_change_feed_active_accounts ON public.workspace_change_feed
FOR SELECT TO authenticated USING (app_private.current_role_code() IS NOT NULL);

CREATE FUNCTION app_private.notify_management_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_transaction bigint := txid_current();
BEGIN
    INSERT INTO public.workspace_change_feed(id) VALUES(v_transaction) ON CONFLICT DO NOTHING;
    IF FOUND AND v_transaction % 128 = 0 THEN
        DELETE FROM public.workspace_change_feed WHERE changed_at < now() - interval '1 day';
    END IF;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app_private.notify_management_change() FROM PUBLIC;

CREATE TRIGGER workspace_product_change AFTER INSERT OR UPDATE OR DELETE ON public.product
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_price_change AFTER INSERT OR UPDATE OR DELETE ON public.pricehist
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_terms_change AFTER INSERT OR UPDATE OR DELETE ON public.catalog_price_terms
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_inventory_change AFTER INSERT OR UPDATE OR DELETE ON public.inventory_movement
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_order_change AFTER INSERT OR UPDATE OR DELETE ON public.sales
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_payment_change AFTER INSERT OR UPDATE OR DELETE ON public.payment
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_layout_change AFTER INSERT OR UPDATE OR DELETE ON public.dashboard_layout
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_promotion_change AFTER INSERT OR UPDATE OR DELETE ON public.pricing_rule
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();
CREATE TRIGGER workspace_module_change AFTER UPDATE ON public.workspace_module_setting
FOR EACH STATEMENT EXECUTE FUNCTION app_private.notify_management_change();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.workspace_change_feed;
    END IF;
END
$$;

COMMIT;
