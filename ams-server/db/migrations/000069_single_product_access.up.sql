BEGIN;

-- Existing assignments take precedence over the legacy account role.
CREATE UNIQUE INDEX product_access_one_product_per_user ON product_access (user_id);
ALTER TABLE product_access ADD CONSTRAINT product_access_ams_role_check
    CHECK (product_key <> 'AMS' OR product_role IN ('ADMIN', 'USER', 'CLIENT'));
ALTER TABLE product_access DROP CONSTRAINT product_access_status_check;
ALTER TABLE product_access ADD CONSTRAINT product_access_status_check
    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED'));

-- The previous version could delete assignments. An unassigned row alone
-- cannot distinguish a legacy AMS account from an account that lost access.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM users u WHERE u.role <> 'SUPER_ADMIN'
          AND NOT EXISTS (SELECT 1 FROM product_access pa WHERE pa.user_id = u.user_id)
    ) THEN
        RAISE EXCEPTION 'Review unassigned accounts before the single-product cutover';
    END IF;
END $$;

-- Reuse the same role resolution in certificate, project, and maintenance queries.
CREATE VIEW ams_accounts AS
SELECT u.user_id, u.first_name, u.last_name, u.email, u.status, u.updated_at,
       CASE WHEN u.role = 'SUPER_ADMIN' THEN u.role ELSE pa.product_role END AS role,
       CASE WHEN u.role = 'SUPER_ADMIN' THEN 'ACTIVE' ELSE pa.status END AS product_status
FROM users u
LEFT JOIN product_access pa ON pa.user_id = u.user_id AND pa.product_key = 'AMS'
WHERE pa.user_id IS NOT NULL OR u.role = 'SUPER_ADMIN';

-- Keep unclassified legacy history for platform review.
ALTER TABLE user_management_audit_logs ADD COLUMN product_key text
    CHECK (product_key IN ('AMS', 'HR_ADMIN'));
CREATE INDEX user_management_audit_logs_product_created
    ON user_management_audit_logs (product_key, created_at DESC);

COMMIT;
