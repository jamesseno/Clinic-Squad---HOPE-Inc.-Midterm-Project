DO $$
BEGIN
    IF pg_catalog.to_regprocedure('app_private.has_right(text)') IS NULL
       OR pg_catalog.to_regclass('public.sales_line_amounts_active') IS NULL
       OR pg_catalog.to_regclass('public.sales_transaction_totals_active') IS NULL
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.salesdetail'::regclass
             AND tgname = 'salesdetail_biu_parent_check'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.sales'::regclass
             AND tgname = 'sales_zz_parent_delete_isolation_guard'
             AND NOT tgisinternal
       )
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_trigger
           WHERE tgrelid = 'public.salesdetail'::regclass
             AND tgname = 'salesdetail_biu_stamp'
             AND NOT tgisinternal
       ) THEN
        RAISE EXCEPTION 'Apply the DB06 guards and DBA01 Sales amount views before Sales Detail mutations.';
    END IF;
END;
$$;

REVOKE ALL PRIVILEGES ON TABLE public.salesdetail
    FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE
    v_columns text;
BEGIN
    SELECT pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' ORDER BY a.attnum)
      INTO v_columns
      FROM pg_catalog.pg_attribute AS a
     WHERE a.attrelid = 'public.salesdetail'::regclass
       AND a.attnum > 0
       AND NOT a.attisdropped;

    IF v_columns IS NOT NULL THEN
        EXECUTE pg_catalog.format(
            'REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON TABLE public.salesdetail FROM PUBLIC, anon, authenticated, service_role',
            v_columns, v_columns, v_columns, v_columns
        );
    END IF;
END;
$$;

-- The base trigger calls audit_stamp() unqualified. SalesDetail writes run
-- through fixed-path RPCs, so keep the same stamp contract with qualified calls.
CREATE OR REPLACE FUNCTION app_private.trg_salesdetail_set_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_action text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_action := 'ADD';
    ELSIF (pg_catalog.to_jsonb(OLD) - 'stamp') = (pg_catalog.to_jsonb(NEW) - 'stamp') THEN
        NEW.stamp := OLD.stamp;
        RETURN NEW;
    ELSIF NOT OLD.is_deleted AND NEW.is_deleted THEN
        v_action := 'DELETE';
    ELSIF OLD.is_deleted AND NOT NEW.is_deleted THEN
        v_action := 'RESTORE';
    ELSE
        v_action := 'EDIT';
    END IF;

    NEW.stamp := v_action || ' ' || public.audit_user() || ' ' ||
        pg_catalog.to_char(
            pg_catalog.now() AT TIME ZONE 'Asia/Manila',
            'YYYY-MM-DD HH12:MI AM'
        );
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app_private.trg_salesdetail_set_stamp()
    FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS salesdetail_biu_stamp ON public.salesdetail;
CREATE TRIGGER salesdetail_biu_stamp
    BEFORE INSERT OR UPDATE ON public.salesdetail
    FOR EACH ROW EXECUTE FUNCTION app_private.trg_salesdetail_set_stamp();

CREATE OR REPLACE FUNCTION public.add_sale_detail(
    p_transno varchar,
    p_prodcode varchar,
    p_quantity numeric
)
RETURNS TABLE (transno varchar, prodcode varchar)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno varchar;
    v_prodcode varchar;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('add_sale_detail') THEN
        RAISE EXCEPTION 'You do not have access to add Sale Detail.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR pg_catalog.btrim(p_transno) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_transno)) > 8
       OR p_prodcode IS NULL OR pg_catalog.btrim(p_prodcode) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_prodcode)) > 6
       OR (p_quantity IS NOT NULL AND (
           p_quantity < 0
           OR p_quantity > 99999999.99
           OR p_quantity <> pg_catalog.round(p_quantity, 2)
       )) THEN
        RAISE EXCEPTION 'Transaction, Product, or Quantity is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    v_prodcode := pg_catalog.upper(pg_catalog.btrim(p_prodcode));

    PERFORM 1
    FROM public.sales AS s
    WHERE s.transno = v_transno
      AND NOT s.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1
    FROM public.product AS p
    WHERE p.prodcode = v_prodcode
      AND NOT p.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product not found or inactive.'
            USING ERRCODE = '23503';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.salesdetail AS sd
        WHERE sd.transno = v_transno
          AND sd.prodcode = v_prodcode
    ) THEN
        RAISE EXCEPTION 'This Product already has a detail row for the Sale.'
            USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.salesdetail (transno, prodcode, quantity)
    VALUES (v_transno, v_prodcode, p_quantity);

    RETURN QUERY SELECT v_transno, v_prodcode;
END
$$;

CREATE OR REPLACE FUNCTION public.edit_sale_detail(
    p_transno varchar,
    p_current_prodcode varchar,
    p_prodcode varchar,
    p_quantity numeric
)
RETURNS TABLE (transno varchar, prodcode varchar)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno varchar;
    v_current_prodcode varchar;
    v_prodcode varchar;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('edit_sale_detail') THEN
        RAISE EXCEPTION 'You do not have access to edit Sale Detail.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR pg_catalog.btrim(p_transno) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_transno)) > 8
       OR p_current_prodcode IS NULL OR pg_catalog.btrim(p_current_prodcode) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_current_prodcode)) > 6
       OR p_prodcode IS NULL OR pg_catalog.btrim(p_prodcode) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_prodcode)) > 6
       OR (p_quantity IS NOT NULL AND (
           p_quantity < 0
           OR p_quantity > 99999999.99
           OR p_quantity <> pg_catalog.round(p_quantity, 2)
       )) THEN
        RAISE EXCEPTION 'Transaction, Product, or Quantity is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    v_current_prodcode := pg_catalog.upper(pg_catalog.btrim(p_current_prodcode));
    v_prodcode := pg_catalog.upper(pg_catalog.btrim(p_prodcode));

    PERFORM 1
    FROM public.sales AS s
    WHERE s.transno = v_transno
      AND NOT s.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1
    FROM public.product AS p
    WHERE p.prodcode = v_prodcode
      AND NOT p.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Product not found or inactive.'
            USING ERRCODE = '23503';
    END IF;

    UPDATE public.salesdetail AS sd
       SET prodcode = v_prodcode,
           quantity = p_quantity
     WHERE sd.transno = v_transno
       AND sd.prodcode = v_current_prodcode
       AND NOT sd.is_deleted;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale Detail not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY SELECT v_transno, v_prodcode;
END
$$;

CREATE OR REPLACE FUNCTION public.delete_sale_detail(
    p_transno varchar,
    p_prodcode varchar
)
RETURNS TABLE (transno varchar, prodcode varchar)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno varchar;
    v_prodcode varchar;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('delete_sale_detail') THEN
        RAISE EXCEPTION 'You do not have access to delete Sale Detail.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR pg_catalog.btrim(p_transno) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_transno)) > 8
       OR p_prodcode IS NULL OR pg_catalog.btrim(p_prodcode) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_prodcode)) > 6 THEN
        RAISE EXCEPTION 'Transaction or Product is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    v_prodcode := pg_catalog.upper(pg_catalog.btrim(p_prodcode));

    PERFORM 1
    FROM public.sales AS s
    WHERE s.transno = v_transno
      AND NOT s.is_deleted
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.salesdetail AS sd
       SET is_deleted = true
     WHERE sd.transno = v_transno
       AND sd.prodcode = v_prodcode
       AND NOT sd.is_deleted;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale Detail not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY SELECT v_transno, v_prodcode;
END
$$;

CREATE OR REPLACE FUNCTION public.sales_detail_page(p_transno varchar)
RETURNS TABLE (
    transno varchar,
    salesdate date,
    custno varchar,
    custname varchar,
    empno varchar,
    firstname varchar,
    lastname varchar,
    prodcode varchar,
    proddesc varchar,
    quantity numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno varchar;
BEGIN
    IF auth.uid() IS NULL OR NOT app_private.has_right('view_sale_detail') THEN
        RAISE EXCEPTION 'You do not have access to view Sale Detail.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR pg_catalog.btrim(p_transno) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_transno)) > 8 THEN
        RAISE EXCEPTION 'Transaction number is outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    RETURN QUERY
    SELECT s.transno, s.salesdate, s.custno, c.custname,
           s.empno, e.firstname, e.lastname,
           sd.prodcode, p.description, sd.quantity
    FROM public.sales AS s
    LEFT JOIN public.customer AS c ON c.custno = s.custno
    LEFT JOIN public.employee AS e ON e.empno = s.empno
    LEFT JOIN LATERAL (
        SELECT d.prodcode, d.quantity
        FROM public.salesdetail AS d
        WHERE d.transno = s.transno
          AND NOT d.is_deleted
        ORDER BY d.prodcode
    ) AS sd ON true
    LEFT JOIN public.product AS p
      ON p.prodcode = sd.prodcode
     AND NOT p.is_deleted
    WHERE s.transno = v_transno
      AND NOT s.is_deleted
    ORDER BY sd.prodcode NULLS LAST;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sale not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.sales_detail_product_options(
    p_transno varchar,
    p_search text DEFAULT NULL,
    p_current_prodcode varchar DEFAULT NULL,
    p_limit integer DEFAULT 100,
    p_offset integer DEFAULT 0
)
RETURNS TABLE (prodcode varchar, proddesc varchar)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_transno varchar;
    v_search text;
    v_current_prodcode varchar;
BEGIN
    IF auth.uid() IS NULL
       OR NOT (app_private.has_right('add_sale_detail') OR app_private.has_right('edit_sale_detail')) THEN
        RAISE EXCEPTION 'You do not have access to Sale Detail Product options.'
            USING ERRCODE = '42501';
    END IF;
    IF p_current_prodcode IS NOT NULL
       AND NOT app_private.has_right('edit_sale_detail') THEN
        RAISE EXCEPTION 'Editing an existing Sale Detail requires its own right.'
            USING ERRCODE = '42501';
    END IF;
    IF p_transno IS NULL OR pg_catalog.btrim(p_transno) = ''
       OR pg_catalog.char_length(pg_catalog.btrim(p_transno)) > 8
       OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000
       OR (p_search IS NOT NULL AND pg_catalog.char_length(p_search) > 100)
       OR (p_current_prodcode IS NOT NULL AND (
           pg_catalog.btrim(p_current_prodcode) = ''
           OR pg_catalog.char_length(pg_catalog.btrim(p_current_prodcode)) > 6
       )) THEN
        RAISE EXCEPTION 'Sale Detail Product option parameters are outside the allowed range.'
            USING ERRCODE = '22023';
    END IF;

    v_transno := pg_catalog.upper(pg_catalog.btrim(p_transno));
    v_current_prodcode := CASE
        WHEN p_current_prodcode IS NULL THEN NULL
        ELSE pg_catalog.upper(pg_catalog.btrim(p_current_prodcode))
    END;
    v_search := NULLIF(pg_catalog.btrim(p_search), '');

    IF NOT EXISTS (
        SELECT 1 FROM public.sales AS s
        WHERE s.transno = v_transno
          AND NOT s.is_deleted
    ) THEN
        RAISE EXCEPTION 'Sale not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_current_prodcode IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.salesdetail AS d
        WHERE d.transno = v_transno
          AND d.prodcode = v_current_prodcode
          AND NOT d.is_deleted
    ) THEN
        RAISE EXCEPTION 'Sale Detail not found or inactive.'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY
    SELECT p.prodcode, p.description
    FROM public.product AS p
    WHERE NOT p.is_deleted
      AND (
          p.prodcode = v_current_prodcode
          OR NOT EXISTS (
              SELECT 1 FROM public.salesdetail AS d
              WHERE d.transno = v_transno
                AND d.prodcode = p.prodcode
          )
      )
      AND (
          v_search IS NULL
          OR pg_catalog.strpos(pg_catalog.lower(p.prodcode), pg_catalog.lower(v_search)) > 0
          OR pg_catalog.strpos(pg_catalog.lower(COALESCE(p.description, '')), pg_catalog.lower(v_search)) > 0
      )
    ORDER BY p.prodcode
    LIMIT p_limit
    OFFSET p_offset;
END
$$;

REVOKE ALL ON FUNCTION public.add_sale_detail(varchar, varchar, numeric)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.edit_sale_detail(varchar, varchar, varchar, numeric)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.delete_sale_detail(varchar, varchar)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sales_detail_page(varchar)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sales_detail_product_options(varchar, text, varchar, integer, integer)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.add_sale_detail(varchar, varchar, numeric)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.edit_sale_detail(varchar, varchar, varchar, numeric)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_sale_detail(varchar, varchar)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.sales_detail_page(varchar)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.sales_detail_product_options(varchar, text, varchar, integer, integer)
    TO authenticated;
