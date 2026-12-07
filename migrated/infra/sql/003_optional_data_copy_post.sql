-- ============================================================================
-- CitrineOS + Jakhar EV Platform — Post-Data-Copy Sequence Resynchronization
-- ============================================================================
-- MANUAL OPT-IN ONLY:
--   Run ONLY on the NEW database (jakhar_ev_new) AFTER an explicit manual
--   `pg_dump --data-only --disable-triggers` load from a read-only source DB.
--   Never run against the original legacy database.
-- ============================================================================

DO $$
DECLARE
  seq_record RECORD;
  max_id BIGINT;
BEGIN
  FOR seq_record IN
    SELECT
      n.nspname AS schema_name,
      t.relname AS table_name,
      a.attname AS column_name,
      pg_get_serial_sequence(format('%I.%I', n.nspname, t.relname), a.attname) AS seq_name
    FROM pg_class t
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid
    WHERE n.nspname = 'public'
      AND t.relkind = 'r'
      AND a.attnum > 0
      AND NOT a.attisdropped
  LOOP
    IF seq_record.seq_name IS NOT NULL THEN
      EXECUTE format(
        'SELECT COALESCE(MAX(%I), 0) FROM %I.%I',
        seq_record.column_name,
        seq_record.schema_name,
        seq_record.table_name
      ) INTO max_id;

      IF max_id > 0 THEN
        PERFORM setval(seq_record.seq_name, max_id, TRUE);
      ELSE
        PERFORM setval(seq_record.seq_name, 1, FALSE);
      END IF;
    END IF;
  END LOOP;
END $$;
