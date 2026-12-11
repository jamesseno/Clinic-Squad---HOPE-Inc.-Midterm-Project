BEGIN;

CREATE TABLE app_private.login_rate_limit (
    bucket text NOT NULL CHECK (bucket ~ '^[0-9a-f]{64}$'),
    window_start timestamptz NOT NULL,
    attempts integer NOT NULL CHECK (attempts > 0),
    PRIMARY KEY (bucket, window_start)
);
ALTER TABLE app_private.login_rate_limit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.login_rate_limit FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX login_rate_limit_window_idx ON app_private.login_rate_limit (window_start);

CREATE FUNCTION public.consume_login_attempt(p_address text, p_account text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_now timestamptz := clock_timestamp();
    v_window timestamptz := date_bin(interval '15 minutes', v_now, '2000-01-01 UTC'::timestamptz);
    v_attempts integer;
    v_retry integer := greatest(1, ceil(extract(epoch FROM v_window + interval '15 minutes' - v_now))::integer);
BEGIN
    IF p_address IS NULL OR p_account IS NULL OR p_address = p_account THEN
        RAISE EXCEPTION 'Invalid login rate limit buckets.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO app_private.login_rate_limit AS limits (bucket, window_start, attempts)
    VALUES (p_address, v_window, 1)
    ON CONFLICT (bucket, window_start) DO UPDATE SET attempts = limits.attempts + 1
        WHERE limits.attempts < 40
    RETURNING attempts INTO v_attempts;
    IF NOT FOUND THEN RETURN v_retry; END IF;

    INSERT INTO app_private.login_rate_limit AS limits (bucket, window_start, attempts)
    VALUES (p_account, v_window, 1)
    ON CONFLICT (bucket, window_start) DO UPDATE SET attempts = limits.attempts + 1
        WHERE limits.attempts < 12
    RETURNING attempts INTO v_attempts;
    IF NOT FOUND THEN RETURN v_retry; END IF;

    -- Throttle retention cleanup across concurrent application instances.
    IF pg_try_advisory_xact_lock(324673589) THEN
        DELETE FROM app_private.login_rate_limit WHERE window_start < v_window - interval '15 minutes';
    END IF;
    RETURN 0;
END
$$;

REVOKE ALL ON FUNCTION public.consume_login_attempt(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_login_attempt(text,text) TO service_role;

COMMIT;
