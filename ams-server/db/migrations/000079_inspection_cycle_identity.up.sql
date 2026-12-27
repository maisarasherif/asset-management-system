BEGIN;

CREATE VIEW inspection_work_order_candidates AS
SELECT c.certificate_id, (c.expiry_date AT TIME ZONE 'UTC')::date AS due_date,
       a.name AS equipment_name, p.name AS component_name, c.certificate_name
FROM certificates c
JOIN components p USING (component_id)
JOIN assets a USING (asset_id)
WHERE c.archived_at IS NULL
  AND (
      (c.status = 'PENDING' AND btrim(COALESCE(c.certificate_file, '')) = '')
      OR (c.expiry_date AT TIME ZONE 'UTC')::date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 30
  )
  AND NOT EXISTS (
      SELECT 1 FROM inspection_work_orders i
      WHERE i.certificate_id = c.certificate_id AND i.status IN ('OPEN', 'IN_PROGRESS')
  );

CREATE OR REPLACE FUNCTION refresh_inspection_work_orders(target_certificate UUID DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    locked_certificates UUID[];
BEGIN
    SELECT ARRAY(
        SELECT c.certificate_id
        FROM certificates c JOIN inspection_work_order_candidates candidate USING (certificate_id)
        WHERE target_certificate IS NULL OR c.certificate_id = target_certificate
        ORDER BY c.certificate_id
        FOR NO KEY UPDATE OF c
    ) INTO locked_certificates;

    -- A publisher or archive may have committed while the scanner waited for a lock.
    INSERT INTO inspection_work_orders (certificate_id, due_date, equipment_name, component_name, certificate_name, created_at)
    SELECT certificate_id, due_date, equipment_name, component_name, certificate_name, clock_timestamp()
    FROM inspection_work_order_candidates
    WHERE certificate_id = ANY(locked_certificates)
    ORDER BY certificate_id
    ON CONFLICT (certificate_id) WHERE status IN ('OPEN', 'IN_PROGRESS') DO NOTHING;
END
$$;

CREATE OR REPLACE FUNCTION complete_inspection_on_issuance() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    prior_order UUID;
BEGIN
    -- Publication still owns the Certificate lock. Its update suppresses inspection
    -- refresh, so any open order still belongs to the prior cycle.
    SELECT work_order_id INTO prior_order
    FROM inspection_work_orders
    WHERE certificate_id = NEW.certificate_id AND status IN ('OPEN', 'IN_PROGRESS');

    IF FOUND THEN
        UPDATE inspection_work_orders
           SET status = 'COMPLETED', closed_at = clock_timestamp(), issuance_id = NEW.issuance_id
         WHERE work_order_id = prior_order;
    END IF;

    PERFORM refresh_inspection_work_orders(NEW.certificate_id);
    RETURN NEW;
END
$$;

COMMIT;
