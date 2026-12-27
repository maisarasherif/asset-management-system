BEGIN;

CREATE OR REPLACE FUNCTION refresh_inspection_work_orders(target_certificate UUID DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
    WITH actionable AS (
        SELECT c.certificate_id, (c.expiry_date AT TIME ZONE 'UTC')::date AS due_date,
               a.name AS equipment_name, p.name AS component_name, c.certificate_name
        FROM certificates c JOIN components p USING (component_id) JOIN assets a USING (asset_id)
        WHERE c.archived_at IS NULL AND (target_certificate IS NULL OR c.certificate_id = target_certificate)
          AND (
              (c.status = 'PENDING' AND btrim(COALESCE(c.certificate_file, '')) = '')
              OR (c.expiry_date AT TIME ZONE 'UTC')::date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 30
          )
          AND NOT EXISTS (
              SELECT 1 FROM inspection_work_orders i
              WHERE i.certificate_id = c.certificate_id AND i.status IN ('OPEN', 'IN_PROGRESS')
          )
        ORDER BY c.certificate_id
        FOR NO KEY UPDATE OF c
    )
    INSERT INTO inspection_work_orders (certificate_id, due_date, equipment_name, component_name, certificate_name)
    SELECT certificate_id, due_date, equipment_name, component_name, certificate_name FROM actionable
    ON CONFLICT (certificate_id) WHERE status IN ('OPEN', 'IN_PROGRESS') DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION complete_inspection_on_issuance() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE inspection_work_orders
       SET status = 'COMPLETED', closed_at = NEW.completed_at, issuance_id = NEW.issuance_id
     WHERE certificate_id = NEW.certificate_id AND status IN ('OPEN', 'IN_PROGRESS')
       AND created_at <= NEW.completed_at;
    -- The published certificate begins a new cycle, which can already be due for short validity periods.
    PERFORM refresh_inspection_work_orders(NEW.certificate_id);
    RETURN NEW;
END
$$;

DROP VIEW inspection_work_order_candidates;

COMMIT;
