BEGIN;

ALTER TABLE maintenance_quarantines
    ADD COLUMN report_revision bigint NOT NULL DEFAULT 1;

CREATE TABLE maintenance_quarantine_reports (
    quarantine_id uuid NOT NULL REFERENCES maintenance_quarantines(quarantine_id) ON DELETE RESTRICT,
    report_revision bigint NOT NULL,
    reason text NOT NULL,
    reported_by uuid REFERENCES users(user_id) ON DELETE SET NULL,
    reporter_name text NOT NULL,
    reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    work_order_id uuid REFERENCES maintenance_work_orders(work_order_id) ON DELETE SET NULL,
    PRIMARY KEY (quarantine_id, report_revision)
);

INSERT INTO maintenance_quarantine_reports (
    quarantine_id, report_revision, reason, reported_by, reporter_name, reported_at
)
SELECT q.quarantine_id, 1, q.reason, q.tagged_by,
       COALESCE(NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email, 'Unknown'),
       q.tagged_at
FROM maintenance_quarantines q LEFT JOIN users u ON u.user_id = q.tagged_by;

COMMIT;
