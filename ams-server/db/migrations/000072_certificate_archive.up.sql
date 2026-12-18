BEGIN;

ALTER TABLE certificates ADD COLUMN archived_at timestamptz,
    ADD COLUMN archived_by uuid, ADD COLUMN archive_reason text,
    ADD CONSTRAINT certificate_archive_metadata CHECK (
        (archived_at IS NULL AND archived_by IS NULL AND archive_reason IS NULL)
        OR (archived_at IS NOT NULL AND archived_by IS NOT NULL AND NULLIF(btrim(archive_reason), '') IS NOT NULL)
    );

ALTER TABLE inspection_work_orders DROP CONSTRAINT inspection_work_orders_status_check,
    ADD CONSTRAINT inspection_work_orders_status_check CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    ADD COLUMN cancelled_by uuid, ADD COLUMN cancellation_reason text,
    ADD COLUMN equipment_name text, ADD COLUMN component_name text, ADD COLUMN certificate_name text;

UPDATE inspection_work_orders i
SET equipment_name = NULLIF(ci.snapshot->>'equipment_name', ''),
    component_name = NULLIF(ci.snapshot->>'component_name', ''),
    certificate_name = NULLIF(ci.snapshot->>'certificate_name', '')
FROM certificate_issuances ci WHERE ci.issuance_id = i.issuance_id;

CREATE FUNCTION guard_certificate_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    blocker record;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.component_id IS DISTINCT FROM OLD.component_id THEN
            RAISE EXCEPTION 'A certificate must stay on its original component'
                USING ERRCODE = '23514', CONSTRAINT = 'certificate_fixed_component';
        END IF;
        IF OLD.archived_at IS NOT NULL THEN
            RAISE EXCEPTION 'Archived certificates are read-only'
                USING ERRCODE = '23514', CONSTRAINT = 'certificate_archived';
        END IF;
        IF NEW.archived_at IS NULL THEN RETURN NEW; END IF;
    END IF;

    SELECT issuance_id, state, cleanup_state INTO blocker
    FROM certificate_issuances WHERE certificate_id = OLD.certificate_id
      AND (state IN ('APPROVED', 'PROCESSING', 'FAILED')
          OR (state = 'ABANDONED' AND cleanup_state IN ('PENDING', 'FAILED')))
    ORDER BY approved_at, issuance_id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Certificate "%" has an unfinished renewal or file cleanup. Resolve it before removing this record', OLD.certificate_name
            USING ERRCODE = '23514', CONSTRAINT = 'certificate_unfinished_approval',
                DETAIL = json_build_object('certificate_id', OLD.certificate_id, 'issuance_id', blocker.issuance_id,
                    'state', blocker.state, 'cleanup_state', blocker.cleanup_state)::text;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.archived_at IS NOT NULL OR btrim(COALESCE(OLD.certificate_file, '')) <> ''
            OR EXISTS (SELECT 1 FROM inspection_work_orders WHERE certificate_id = OLD.certificate_id)
            OR EXISTS (SELECT 1 FROM certificate_issuances WHERE certificate_id = OLD.certificate_id)
            OR EXISTS (SELECT 1 FROM certificate_upload_audit WHERE certificate_id = OLD.certificate_id)
        THEN
            RAISE EXCEPTION 'Certificate history must remain on the original equipment'
                USING ERRCODE = '23514', CONSTRAINT = 'certificate_retained_history';
        END IF;
        RETURN OLD;
    END IF;

    UPDATE inspection_work_orders i
    SET equipment_name = COALESCE(i.equipment_name, a.name),
        component_name = COALESCE(i.component_name, p.name),
        certificate_name = COALESCE(i.certificate_name, OLD.certificate_name)
    FROM components p JOIN assets a USING (asset_id)
    WHERE i.certificate_id = OLD.certificate_id AND p.component_id = OLD.component_id;

    UPDATE inspection_work_orders
    SET status = 'CANCELLED', closed_at = NEW.archived_at,
        cancelled_by = NEW.archived_by, cancellation_reason = NEW.archive_reason
    WHERE certificate_id = OLD.certificate_id AND status IN ('OPEN', 'IN_PROGRESS');
    RETURN NEW;
END $$;

CREATE TRIGGER guard_certificate_lifecycle
BEFORE UPDATE OF component_id, certificate_name, external_number, issue_date, expiry_date,
    certificate_file, issuing_authority, status, test_id, imca_ref, imca_d018, maintenance_notes,
    archived_at, archived_by, archive_reason OR DELETE ON certificates
FOR EACH ROW EXECUTE FUNCTION guard_certificate_lifecycle();

ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_status_check,
    ADD CONSTRAINT notification_deliveries_status_check CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED'));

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
    COALESCE(i.certificate_name, cert.certificate_name), ''::text, i.status, NULL::uuid, i.created_at, NULL::bigint,
    i.due_date, i.closed_at, COALESCE(i.cancellation_reason, ''), i.certificate_id, i.issuance_id, 'INSPECTION'::text,
    COALESCE(i.equipment_name, a.name), a.display_id, COALESCE(i.component_name, c.name), ''::text
FROM inspection_work_orders i
JOIN certificates cert USING (certificate_id)
JOIN components c USING (component_id)
JOIN assets a USING (asset_id);

COMMIT;
