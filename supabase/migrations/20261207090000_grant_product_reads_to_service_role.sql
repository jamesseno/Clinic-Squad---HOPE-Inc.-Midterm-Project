-- The Products API checks the account's rights before reading with service_role.
-- Make its product and price lookups work without relying on default grants.
GRANT SELECT (prodcode, description, unit, is_deleted, stamp)
ON TABLE public.product TO service_role;

GRANT SELECT (prodcode, effdate, unitprice, is_deleted, stamp)
ON TABLE public.pricehist TO service_role;
