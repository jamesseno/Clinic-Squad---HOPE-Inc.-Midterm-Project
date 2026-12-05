-- S4-DBA-02 issue #49: active sale and customer payment balances.
-- Active payment rows are summed; no receipts mean 0.00, while a NULL receipt
-- amount makes the payment total and resulting balance incomplete.
CREATE OR REPLACE VIEW public.sales_balance_active
WITH (security_invoker = true)
AS
WITH payment_totals AS (
    SELECT
        p.transno,
        count(*) AS receipt_count,
        count(*) FILTER (WHERE p.amount IS NULL) AS null_amount_count,
        sum(p.amount) AS payments_total
    FROM public.payment AS p
    WHERE NOT p.is_deleted
      AND p.transno IS NOT NULL
    GROUP BY p.transno
)
SELECT
    s.transno,
    s.custno,
    t.transaction_total,
    CASE
        WHEN p.receipt_count IS NULL THEN 0.00::numeric
        WHEN p.null_amount_count > 0 THEN NULL::numeric
        ELSE p.payments_total
    END AS payments_total,
    CASE
        WHEN t.transaction_total IS NULL OR COALESCE(p.null_amount_count, 0) > 0
            THEN NULL::numeric
        ELSE t.transaction_total - COALESCE(p.payments_total, 0.00::numeric)
    END AS balance
FROM public.sales AS s
JOIN public.sales_transaction_totals_active AS t USING (transno)
LEFT JOIN payment_totals AS p USING (transno)
WHERE NOT s.is_deleted;

CREATE OR REPLACE VIEW public.customer_balance_active
WITH (security_invoker = true)
AS
SELECT
    c.custno,
    CASE
        WHEN count(b.transno) = 0 THEN 0.00::numeric
        WHEN count(*) FILTER (WHERE b.balance IS NULL) > 0 THEN NULL::numeric
        ELSE sum(b.balance)
    END AS customer_balance
FROM public.customer AS c
LEFT JOIN public.sales_balance_active AS b USING (custno)
WHERE NOT c.is_deleted
GROUP BY c.custno;

REVOKE ALL ON public.sales_balance_active, public.customer_balance_active
    FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON VIEW public.sales_balance_active IS
    'Active-sale balance: sum active receipts; no receipts yield 0.00, while an incomplete sale total or any active NULL payment amount yields NULL.';
COMMENT ON VIEW public.customer_balance_active IS
    'Per-active-customer sum of active-sale balances; no active sales yield 0.00 and any incomplete active sale makes the customer total NULL.';
