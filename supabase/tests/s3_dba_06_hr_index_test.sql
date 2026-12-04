BEGIN;

DO $$
DECLARE index_definition text;
        index_valid boolean;
BEGIN
    SELECT pg_get_indexdef(indexrelid), indisvalid
    INTO index_definition, index_valid
    FROM pg_index
    WHERE indexrelid = to_regclass('public.jobhistory_active_jobcode_idx');

    IF index_definition IS NULL OR NOT COALESCE(index_valid, false)
       OR index_definition NOT LIKE '%USING btree (jobcode) WHERE (NOT is_deleted)%' THEN
        RAISE EXCEPTION 'Active Job History Job Code lookup must have a valid partial index. Found: %', index_definition;
    END IF;

    RAISE NOTICE 'PASS: active Job History Job Code partial index exists';
END $$;

ROLLBACK;
