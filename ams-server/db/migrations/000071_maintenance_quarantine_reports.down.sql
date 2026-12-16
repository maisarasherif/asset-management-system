BEGIN;

DROP TABLE maintenance_quarantine_reports;
ALTER TABLE maintenance_quarantines DROP COLUMN report_revision;

COMMIT;
