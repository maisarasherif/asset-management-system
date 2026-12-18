BEGIN;

-- Keep retained archive and cancellation evidence when falling back.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM certificates WHERE archived_at IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot remove certificate archive schema while archived certificates exist';
    END IF;
END $$;

CREATE OR REPLACE VIEW shared_work_orders AS
SELECT w.work_order_id, w.display_id, w.plan_id, w.asset_id, w.component_id,
    w.title, w.description, w.status, w.assignee_id, w.created_at, w.due_hours,
    w.due_date, w.closed_at, w.completion_notes,
    NULL::uuid AS certificate_id, NULL::uuid AS issuance_id, 'MAINTENANCE'::text AS work_type,
    a.name AS asset_name, a.display_id AS asset_number, COALESCE(c.name,'') AS component_name,
    COALESCE(NULLIF(trim(concat(u.first_name,' ',u.last_name)), ''), u.email, '') AS assignee_name
FROM maintenance_work_orders w JOIN assets a USING (asset_id)
LEFT JOIN components c USING (component_id) LEFT JOIN users u ON u.user_id = w.assignee_id
UNION ALL
SELECT i.work_order_id, i.display_id, NULL::uuid, a.asset_id, c.component_id,
    cert.certificate_name, ''::text, i.status, NULL::uuid, i.created_at, NULL::bigint,
    i.due_date, i.closed_at, ''::text, i.certificate_id, i.issuance_id, 'INSPECTION'::text,
    a.name, a.display_id, c.name, ''::text
FROM inspection_work_orders i
JOIN certificates cert USING (certificate_id)
JOIN components c USING (component_id)
JOIN assets a USING (asset_id);

CREATE OR REPLACE FUNCTION refresh_inspection_work_orders(target_certificate UUID DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$
    WITH actionable AS (
        SELECT c.certificate_id, (c.expiry_date AT TIME ZONE 'UTC')::date AS due_date
        FROM certificates c
        WHERE (target_certificate IS NULL OR c.certificate_id = target_certificate)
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
    INSERT INTO inspection_work_orders (certificate_id, due_date)
    SELECT certificate_id, due_date FROM actionable
    ON CONFLICT (certificate_id) WHERE status IN ('OPEN', 'IN_PROGRESS') DO NOTHING;
$$;


DROP TRIGGER guard_certificate_lifecycle ON certificates;
DROP FUNCTION guard_certificate_lifecycle();
ALTER TABLE inspection_work_orders DROP CONSTRAINT inspection_work_orders_status_check,
    ADD CONSTRAINT inspection_work_orders_status_check CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED')),
    DROP COLUMN cancelled_by, DROP COLUMN cancellation_reason,
    DROP COLUMN equipment_name, DROP COLUMN component_name, DROP COLUMN certificate_name;
ALTER TABLE certificates DROP COLUMN archived_at, DROP COLUMN archived_by, DROP COLUMN archive_reason;
ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_status_check,
    ADD CONSTRAINT notification_deliveries_status_check CHECK (status IN ('PENDING', 'SENT', 'FAILED'));
COMMIT;
