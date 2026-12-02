-- One row per active sale line, priced by the active history row effective
-- on or before the sale date. NULL quantity and missing price stay incomplete.
CREATE OR REPLACE VIEW public.sales_line_amounts_active
WITH (security_invoker = true)
AS
SELECT
    s.transno,
    s.salesdate,
    sd.prodcode,
    sd.quantity,
    price.unit_price,
    CASE
        WHEN sd.quantity IS NULL OR price.unit_price IS NULL THEN NULL::numeric
        ELSE sd.quantity * price.unit_price
    END AS line_amount
FROM public.sales AS s
JOIN public.salesdetail AS sd USING (transno)
CROSS JOIN LATERAL (
    SELECT public.product_price_as_of(sd.prodcode, s.salesdate) AS unit_price
) AS price
WHERE NOT s.is_deleted
  AND NOT sd.is_deleted;

-- Empty active line sets total 0.00; any incomplete active line invalidates it.
CREATE OR REPLACE VIEW public.sales_transaction_totals_active
WITH (security_invoker = true)
AS
SELECT
    s.transno,
    CASE
        WHEN count(l.transno) = 0 THEN 0.00::numeric
        WHEN count(*) FILTER (
            WHERE l.transno IS NOT NULL AND l.line_amount IS NULL
        ) > 0 THEN NULL::numeric
        ELSE sum(l.line_amount)
    END AS transaction_total
FROM public.sales AS s
LEFT JOIN public.sales_line_amounts_active AS l USING (transno)
WHERE NOT s.is_deleted
GROUP BY s.transno;

-- Sales grants await issue #64's authorization policy; do not expose these
-- financial views to API roles before that boundary is implemented.
REVOKE ALL ON public.sales_line_amounts_active,
              public.sales_transaction_totals_active
FROM PUBLIC, anon, authenticated, service_role;
