-- Sales Detail writes use fixed-path RPCs with independent add, edit, and
-- delete rights. The older trigger checks the header rights, which prevents
-- callers with just a Detail right from using those RPCs. Direct table
-- access remains revoked by the Sales Detail migration.
DROP TRIGGER IF EXISTS salesdetail_guard ON public.salesdetail;

-- The application uses the rights-gated Sales and Payment RPCs. Keep the
-- earlier owner-executed aggregate views out of the browser-facing API.
REVOKE ALL ON public.sales_balance, public.sales_by_product
    FROM PUBLIC, anon, authenticated, service_role;
