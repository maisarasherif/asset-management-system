-- name: GetAllUsersPaginated :many
SELECT u.user_id, u.display_id, u.first_name, u.last_name, u.email,
       (CASE WHEN u.role = 'SUPER_ADMIN' THEN u.role ELSE pa.product_role END)::text AS role, u.status, u.created_at, u.updated_at,
       (CASE WHEN u.role = 'SUPER_ADMIN' THEN 'ACTIVE' ELSE pa.status END)::text AS product_status
FROM users u
LEFT JOIN product_access pa ON pa.user_id = u.user_id AND pa.product_key = sqlc.arg(product_key)::text
WHERE ((pa.user_id IS NOT NULL AND u.role <> 'SUPER_ADMIN') OR (u.role = 'SUPER_ADMIN' AND sqlc.arg(product_key) = 'AMS'))
  AND strpos(lower(concat_ws(' ', u.display_id, u.first_name, u.last_name, u.email)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_role)::text = '' OR (CASE WHEN u.role = 'SUPER_ADMIN' THEN u.role ELSE pa.product_role END) = sqlc.arg(filter_role))
  AND (sqlc.arg(filter_status)::text = '' OR u.status = sqlc.arg(filter_status))
ORDER BY u.created_at DESC, u.user_id
LIMIT $1 OFFSET $2;

-- name: CountUsers :one
SELECT COUNT(*) FROM users u
LEFT JOIN product_access pa ON pa.user_id = u.user_id AND pa.product_key = sqlc.arg(product_key)::text
WHERE ((pa.user_id IS NOT NULL AND u.role <> 'SUPER_ADMIN') OR (u.role = 'SUPER_ADMIN' AND sqlc.arg(product_key) = 'AMS'))
  AND strpos(lower(concat_ws(' ', u.display_id, u.first_name, u.last_name, u.email)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_role)::text = '' OR (CASE WHEN u.role = 'SUPER_ADMIN' THEN u.role ELSE pa.product_role END) = sqlc.arg(filter_role))
  AND (sqlc.arg(filter_status)::text = '' OR u.status = sqlc.arg(filter_status));

-- name: LockUserManagementAccounts :many
SELECT user_id FROM users WHERE user_id = ANY(sqlc.arg(user_ids)::uuid[])
ORDER BY user_id
FOR UPDATE;

-- name: CountUsersByEmail :one
SELECT COUNT(*) FROM users WHERE email = $1;

-- name: CountUsersByEmailExcluding :one
SELECT COUNT(*) FROM users WHERE email = $1 AND user_id != sqlc.arg(user_id);

-- name: CreateUser :one
INSERT INTO users (display_id, first_name, last_name, email, password, role, status, created_at, updated_at)
VALUES (allocate_display_id('users.display_id', 'users'::REGCLASS), $1, $2, $3, $4, $5, sqlc.arg(status), NOW(), NOW())
RETURNING
    user_id,
    display_id,
    first_name,
    last_name,
    email,
    password,
    role,
    status,
    token,
    created_at,
    updated_at;

-- name: GetUserByEmail :one
SELECT
    user_id,
    display_id,
    first_name,
    last_name,
    email,
    password,
    role,
    status,
    token,
    created_at,
    updated_at
FROM users
WHERE lower(email) = lower(sqlc.arg(email)::text)
LIMIT 1;

-- name: GetUserByID :one
SELECT
    user_id,
    display_id,
    first_name,
    last_name,
    email,
    role,
    status,
    created_at,
    updated_at
FROM users
WHERE user_id = $1
LIMIT 1;

-- name: GetUserPasswordByID :one
SELECT password FROM users WHERE user_id = $1 LIMIT 1;

-- name: GetUserSessionByID :one
SELECT status, token, role, email, first_name, last_name FROM users WHERE user_id = $1 LIMIT 1;

-- name: UpdateUser :execrows
UPDATE users
SET first_name = $1, last_name = $2, email = $3, role = $4, status = sqlc.arg(status), updated_at = NOW()
WHERE user_id = sqlc.arg(user_id);

-- name: UpdateUserRoleByEmail :execrows
UPDATE users
SET role = $2, status = 'ACTIVE', updated_at = NOW()
WHERE email = $1;

-- name: UpdateUserPassword :execrows
UPDATE users
SET password = $1, updated_at = NOW()
WHERE user_id = sqlc.arg(user_id);

-- name: DeleteUser :execrows
DELETE FROM users WHERE user_id = sqlc.arg(user_id);

-- name: UpdateUserToken :exec
UPDATE users SET token = $1, updated_at = NOW()
WHERE user_id = sqlc.arg(user_id);

-- name: RevokePasswordResetLinks :exec
UPDATE password_reset_tokens SET used_at = now()
WHERE user_id = $1 AND used_at IS NULL;

-- name: CreateUserManagementAuditLog :one
INSERT INTO user_management_audit_logs (
    actor_user_id,
    actor_email,
    action,
    target_user_id,
    target_email,
    target_role_before,
    target_role_after,
    details,
    ip_address,
    product_key
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, sqlc.arg(product_key))
RETURNING
    audit_id,
    actor_user_id,
    actor_email,
    action,
    target_user_id,
    target_email,
    target_role_before,
    target_role_after,
    details,
    ip_address,
    created_at;

-- name: GetUserManagementAuditLogsPaginated :many
SELECT
    audit_id,
    actor_user_id,
    actor_email,
    action,
    target_user_id,
    target_email,
    target_role_before,
    target_role_after,
    details,
    ip_address,
    created_at
FROM user_management_audit_logs
WHERE (product_key = sqlc.arg(product_key)::text OR (sqlc.arg(include_legacy)::boolean AND product_key IS NULL))
  AND strpos(lower(concat_ws(' ', actor_email, target_email, action)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_action)::text = '' OR lower(action) = lower(sqlc.arg(filter_action)))
ORDER BY created_at DESC, audit_id
LIMIT $1 OFFSET $2;

-- name: CountUserManagementAuditLogs :one
SELECT COUNT(*) FROM user_management_audit_logs
WHERE (product_key = sqlc.arg(product_key)::text OR (sqlc.arg(include_legacy)::boolean AND product_key IS NULL))
  AND strpos(lower(concat_ws(' ', actor_email, target_email, action)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_action)::text = '' OR lower(action) = lower(sqlc.arg(filter_action)));
