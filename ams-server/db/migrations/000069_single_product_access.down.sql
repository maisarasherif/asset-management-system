BEGIN;

DROP VIEW ams_accounts;
DROP INDEX user_management_audit_logs_product_created;
ALTER TABLE user_management_audit_logs DROP COLUMN product_key;
UPDATE product_access SET status = 'SUSPENDED' WHERE status = 'REVOKED';
ALTER TABLE product_access DROP CONSTRAINT product_access_status_check;
ALTER TABLE product_access ADD CONSTRAINT product_access_status_check
    CHECK (status IN ('ACTIVE', 'SUSPENDED'));
ALTER TABLE product_access DROP CONSTRAINT product_access_ams_role_check;
DROP INDEX product_access_one_product_per_user;

COMMIT;
