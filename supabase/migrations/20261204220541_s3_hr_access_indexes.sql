CREATE INDEX IF NOT EXISTS jobhistory_active_jobcode_idx
    ON public.jobhistory (jobcode)
    WHERE NOT is_deleted;
