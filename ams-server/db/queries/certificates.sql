-- name: GetAllCertificatesPaginated :many
SELECT
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at
FROM certificates WHERE archived_at IS NULL
ORDER BY created_at DESC
LIMIT $1 OFFSET $2;

-- name: CountCertificates :one
SELECT COUNT(*) FROM certificates WHERE archived_at IS NULL;

-- name: GetCertificatesByComponentIDPaginated :many
SELECT
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at,
    archived_at
FROM certificates
WHERE component_id = sqlc.arg(component_id)
ORDER BY created_at DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountCertificatesByComponentID :one
SELECT COUNT(*)
FROM certificates
WHERE component_id = $1;

-- name: CountCertificatesByTestID :one
SELECT COUNT(*)
FROM certificates
WHERE test_id = $1;

-- name: GetCertificateByID :one
SELECT
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    external_number,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at,
    renewal_version,
    archived_at, archive_reason
FROM certificates
WHERE certificate_id = $1
LIMIT 1;

-- name: CreateCertificate :one
INSERT INTO certificates (
    display_id,
    component_id, certificate_name, external_number, issue_date, expiry_date, certificate_file,
    issuing_authority, status, test_id, imca_ref, imca_d018, maintenance_notes, created_at, updated_at
)
VALUES (
    allocate_display_id('certificates.display_id', 'certificates'::REGCLASS),
    sqlc.arg(component_id),
    sqlc.arg(certificate_name),
    sqlc.arg(external_number),
    sqlc.arg(issue_date),
    sqlc.arg(expiry_date),
    sqlc.arg(certificate_file),
    sqlc.arg(issuing_authority),
    sqlc.arg(status),
    sqlc.arg(test_id),
    sqlc.arg(imca_ref),
    sqlc.arg(imca_d018),
    sqlc.arg(maintenance_notes),
    NOW(),
    NOW()
)
RETURNING
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    external_number,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at,
    renewal_version;

-- name: UpdateCertificate :execrows
UPDATE certificates
SET component_id = sqlc.arg(component_id),
    certificate_name = sqlc.arg(certificate_name),
    external_number = sqlc.arg(external_number),
    issue_date = sqlc.arg(issue_date),
    expiry_date = sqlc.arg(expiry_date),
    issuing_authority = sqlc.arg(issuing_authority),
    status = sqlc.arg(status),
    test_id = sqlc.arg(test_id),
    imca_ref = sqlc.arg(imca_ref),
    imca_d018 = sqlc.arg(imca_d018),
    maintenance_notes = sqlc.arg(maintenance_notes),
    updated_at = NOW()
WHERE archived_at IS NULL AND certificates.certificate_id = sqlc.arg(certificate_id)
  AND renewal_version = sqlc.arg(expected_renewal_version)
  AND NOT EXISTS (SELECT 1 FROM certificate_issuances ci
                  WHERE ci.certificate_id = certificates.certificate_id AND ci.state = 'COMPLETED');

-- name: UpdateCertificateMetadata :execrows
UPDATE certificates
SET component_id = sqlc.arg(component_id),
    certificate_name = sqlc.arg(certificate_name),
    external_number = sqlc.arg(external_number),
    issuing_authority = sqlc.arg(issuing_authority),
    test_id = sqlc.arg(test_id),
    imca_ref = sqlc.arg(imca_ref),
    imca_d018 = sqlc.arg(imca_d018),
    maintenance_notes = sqlc.arg(maintenance_notes),
    updated_at = NOW()
WHERE archived_at IS NULL AND certificates.certificate_id = sqlc.arg(certificate_id)
  AND renewal_version = sqlc.arg(expected_renewal_version)
  AND (component_id, certificate_name, external_number, issuing_authority, test_id, imca_ref, imca_d018, maintenance_notes)
      IS DISTINCT FROM (sqlc.arg(component_id), sqlc.arg(certificate_name), sqlc.arg(external_number),
                        sqlc.arg(issuing_authority), sqlc.arg(test_id), sqlc.arg(imca_ref),
                        sqlc.arg(imca_d018), sqlc.arg(maintenance_notes));

-- name: HasPublishedCertificateIssuance :one
SELECT EXISTS (SELECT 1 FROM certificate_issuances WHERE certificate_id = $1 AND state = 'COMPLETED');

-- name: UpdateCertificateFile :execrows
UPDATE certificates
SET certificate_file = sqlc.arg(certificate_file), updated_at = NOW()
WHERE archived_at IS NULL AND certificates.certificate_id = sqlc.arg(certificate_id)
  AND renewal_version = sqlc.arg(expected_renewal_version)
  AND NOT EXISTS (SELECT 1 FROM certificate_issuances ci
                  WHERE ci.certificate_id = certificates.certificate_id AND ci.state = 'COMPLETED');

-- name: DeleteCertificate :execrows
DELETE FROM certificates WHERE certificate_id = $1;

-- name: GetExpiringCertificates :many
SELECT
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at
FROM certificates
WHERE archived_at IS NULL AND (expiry_date AT TIME ZONE 'UTC')::date BETWEEN sqlc.arg(today)::text::date AND sqlc.arg(through)::text::date
ORDER BY expiry_date ASC;

-- name: GetExpiringCertificatesWithContext :many
SELECT
    cert.certificate_id AS certificate_id,
    cert.display_id AS certificate_display_id,
    cert.certificate_name,
    cert.expiry_date,
    cert.status,
    comp.component_id AS component_id,
    comp.display_id AS component_display_id,
    comp.name AS component_name,
    asset.asset_id AS asset_id,
    asset.display_id AS asset_display_id,
    asset.name AS asset_name
FROM certificates cert
JOIN components comp ON comp.component_id = cert.component_id
JOIN assets asset ON asset.asset_id = comp.asset_id
WHERE cert.archived_at IS NULL AND cert.expiry_date <= $1
ORDER BY cert.expiry_date ASC;

-- name: GetAllCertificatesWithContextPaginated :many
SELECT
    cert.certificate_id AS certificate_id,
    cert.display_id AS certificate_display_id,
    cert.certificate_name,
    cert.issue_date,
    cert.expiry_date,
    cert.status,
    cert.issuing_authority,
    cert.test_id AS test_id,
    cert.imca_ref,
    cert.imca_d018,
    cert.maintenance_notes,
    cert.certificate_file,
    comp.component_id AS component_id,
    comp.display_id AS component_display_id,
    comp.name AS component_name,
    asset.asset_id AS asset_id,
    asset.display_id AS asset_display_id,
    asset.name AS asset_name
FROM certificates cert
JOIN components comp ON comp.component_id = cert.component_id
JOIN assets asset ON asset.asset_id = comp.asset_id
WHERE cert.archived_at IS NULL
ORDER BY cert.expiry_date ASC
LIMIT $1 OFFSET $2;

-- name: CountAllCertificatesWithContext :one
SELECT COUNT(*) FROM certificates WHERE archived_at IS NULL;

-- name: GetAssetComponentCertificateSheetRows :many
SELECT
    asset.asset_id AS asset_id,
    asset.display_id AS asset_display_id,
    asset.name AS asset_name,
    comp.component_id AS component_id,
    comp.display_id AS component_display_id,
    comp.name AS component_name,
    comp.serial_number AS component_serial_number,
    COALESCE(cert.display_id, '') AS certificate_number,
    cert.issue_date,
    cert.expiry_date,
    COALESCE(cert.status, '') AS certificate_status,
    COALESCE(cert.imca_d018, '') AS imca_d018,
    COALESCE(test.test_name, '') AS test_type
FROM components comp
JOIN assets asset ON asset.asset_id = comp.asset_id
LEFT JOIN categories cat ON cat.category_id = comp.category_id
LEFT JOIN main_categories mc ON mc.main_category_id = cat.main_category_id
LEFT JOIN asset_component_template_positions cp ON cp.component_id = comp.component_id
LEFT JOIN certificates cert ON cert.component_id = comp.component_id AND cert.archived_at IS NULL
LEFT JOIN test_types test ON test.test_id = cert.test_id
LEFT JOIN asset_certificate_template_positions ctp ON ctp.certificate_id = cert.certificate_id
WHERE comp.asset_id = $1
ORDER BY
    CASE WHEN mc.sort_order IS NULL THEN 1 ELSE 0 END,
    mc.sort_order ASC NULLS LAST,
    cat.sort_order ASC,
    cp.position ASC NULLS LAST,
    comp.created_at ASC,
    comp.display_id ASC,
    ctp.position ASC NULLS LAST,
    cert.expiry_date ASC NULLS LAST,
    cert.created_at ASC NULLS LAST,
    cert.display_id ASC NULLS LAST;

-- name: GetCertificateUploadAuditByCertificateIDPaginated :many
SELECT
    cua.uuid,
    cua.certificate_id,
    cua.file_key,
    cua.file_name,
    COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), 'Unknown')::text AS uploaded_by_name,
    cua.uploaded_at,
    cua.competent_person_id,
    COALESCE(cp.full_name, '') AS competent_person_name,
    COALESCE(cp.person_type, '') AS competent_person_type,
    cp.competency_category_id,
    COALESCE(cc.category_code, '') AS competency_category_code,
    COALESCE(cc.category_name, '') AS competency_category_name,
    COALESCE(cc.description, '') AS competency_category_description
FROM certificate_upload_audit cua
LEFT JOIN ams_accounts u ON u.user_id::text = cua.uploaded_by
LEFT JOIN competent_persons cp ON cp.competent_person_id = cua.competent_person_id
LEFT JOIN competency_categories cc ON cc.competency_category_id = cp.competency_category_id
WHERE cua.certificate_id = sqlc.arg(certificate_id)
ORDER BY cua.uploaded_at DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: GetCertificateUploadAuditFileByID :one
SELECT file_key, file_name
FROM certificate_upload_audit
WHERE certificate_id = sqlc.arg(certificate_id)
  AND uuid = sqlc.arg(uuid)
LIMIT 1;

-- name: CountCertificateUploadAuditByCertificateID :one
SELECT COUNT(*)
FROM certificate_upload_audit
WHERE certificate_id = $1;

-- name: CreatePendingCertificate :one
INSERT INTO certificates (
    display_id,
    component_id, certificate_name, certificate_file,
    issuing_authority, status, test_id, imca_ref, imca_d018,
    maintenance_notes, created_at, updated_at
)
VALUES (
    allocate_display_id('certificates.display_id', 'certificates'::REGCLASS),
    sqlc.arg(component_id),
    sqlc.arg(certificate_name),
    '',
    '',
    'PENDING',
    sqlc.arg(test_id),
    '',
    '',
    '',
    NOW(),
    NOW()
)
RETURNING
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at;

-- name: FillPendingCertificate :execrows
UPDATE certificates
SET issue_date = $1, expiry_date = $2, issuing_authority = $3,
    imca_ref = $4, imca_d018 = $5, maintenance_notes = $6,
    status = $7, updated_at = NOW()
WHERE archived_at IS NULL AND certificate_id = $8;

-- name: CreateCertificateUploadAuditEntry :execrows
INSERT INTO certificate_upload_audit (
    certificate_id,
    file_key,
    file_name,
    uploaded_by,
    competent_person_id,
    uploaded_at
)
VALUES (
    sqlc.arg(certificate_id),
    sqlc.arg(file_key),
    sqlc.arg(file_name),
    sqlc.arg(uploaded_by),
    sqlc.arg(competent_person_id),
    NOW()
);

-- name: SearchComponentCertificates :many
SELECT
    certificate_id,
    display_id,
    component_id,
    certificate_name,
    issue_date,
    expiry_date,
    certificate_file,
    issuing_authority,
    status,
    test_id,
    imca_ref,
    imca_d018,
    maintenance_notes,
    created_at,
    updated_at,
    archived_at
FROM certificates
WHERE component_id = sqlc.arg(component_id)
  AND strpos(lower(concat_ws(' ', display_id, certificate_name, issuing_authority, imca_ref)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_status)::text = '' OR sqlc.arg(filter_status) = CASE
      WHEN archived_at IS NOT NULL THEN 'ARCHIVED'
      WHEN expiry_date IS NULL THEN COALESCE(NULLIF(status, ''), 'PENDING')
      WHEN (expiry_date AT TIME ZONE 'UTC')::date < sqlc.arg(as_of)::text::date THEN 'EXPIRED'
      WHEN (expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30 THEN 'EXPIRING_SOON'
      ELSE 'VALID'
  END)
  AND (sqlc.arg(filter_test)::uuid = '00000000-0000-0000-0000-000000000000' OR test_id = sqlc.arg(filter_test))
ORDER BY archived_at IS NOT NULL,
    CASE WHEN sqlc.arg(sort_by_risk)::boolean THEN CASE
        WHEN expiry_date IS NOT NULL AND (expiry_date AT TIME ZONE 'UTC')::date < sqlc.arg(as_of)::text::date THEN 0
        WHEN expiry_date IS NOT NULL AND (expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30 THEN 1
        WHEN expiry_date IS NULL AND status = 'EXPIRED' THEN 0
        WHEN expiry_date IS NULL AND status = 'EXPIRING_SOON' THEN 1
        WHEN expiry_date IS NULL AND COALESCE(NULLIF(status, ''), 'PENDING') = 'PENDING' THEN 2
        ELSE 3 END
    END,
    CASE WHEN sqlc.arg(sort_by_risk)::boolean THEN expiry_date END NULLS LAST,
    created_at DESC, certificate_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountSearchComponentCertificates :one
SELECT COUNT(*)
FROM certificates
WHERE component_id = sqlc.arg(component_id)
  AND strpos(lower(concat_ws(' ', display_id, certificate_name, issuing_authority, imca_ref)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_status)::text = '' OR sqlc.arg(filter_status) = CASE
      WHEN archived_at IS NOT NULL THEN 'ARCHIVED'
      WHEN expiry_date IS NULL THEN COALESCE(NULLIF(status, ''), 'PENDING')
      WHEN (expiry_date AT TIME ZONE 'UTC')::date < sqlc.arg(as_of)::text::date THEN 'EXPIRED'
      WHEN (expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30 THEN 'EXPIRING_SOON'
      ELSE 'VALID'
  END)
  AND (sqlc.arg(filter_test)::uuid = '00000000-0000-0000-0000-000000000000' OR test_id = sqlc.arg(filter_test));

-- name: SearchCertificatesWithContext :many
SELECT
    cert.certificate_id AS certificate_id,
    cert.display_id AS certificate_display_id,
    cert.certificate_name,
    cert.issue_date,
    cert.expiry_date,
    cert.status,
    cert.archived_at,
    cert.issuing_authority,
    cert.test_id AS test_id,
    cert.imca_ref,
    cert.imca_d018,
    cert.maintenance_notes,
    cert.certificate_file,
    comp.component_id AS component_id,
    comp.display_id AS component_display_id,
    comp.name AS component_name,
    asset.asset_id AS asset_id,
    asset.display_id AS asset_display_id,
    asset.name AS asset_name
FROM certificates cert
JOIN components comp ON comp.component_id = cert.component_id
JOIN assets asset ON asset.asset_id = comp.asset_id
WHERE (cert.archived_at IS NULL OR sqlc.arg(include_archived)::boolean)
  AND strpos(lower(concat_ws(' ', cert.display_id, cert.certificate_name, cert.issuing_authority, cert.imca_ref, comp.name, asset.name)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_status)::text = '' OR sqlc.arg(filter_status) = CASE
      WHEN cert.archived_at IS NOT NULL THEN 'ARCHIVED'
      WHEN cert.expiry_date IS NULL THEN COALESCE(NULLIF(cert.status, ''), 'PENDING')
      WHEN (cert.expiry_date AT TIME ZONE 'UTC')::date < sqlc.arg(as_of)::text::date THEN 'EXPIRED'
      WHEN (cert.expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30 THEN 'EXPIRING_SOON'
      ELSE 'VALID'
  END)
  AND (sqlc.arg(filter_test)::uuid = '00000000-0000-0000-0000-000000000000' OR cert.test_id = sqlc.arg(filter_test))
  AND (sqlc.arg(filter_asset)::uuid = '00000000-0000-0000-0000-000000000000' OR asset.asset_id = sqlc.arg(filter_asset))
  AND (sqlc.arg(filter_component)::uuid = '00000000-0000-0000-0000-000000000000' OR comp.component_id = sqlc.arg(filter_component))
  AND (sqlc.arg(filter_category)::uuid = '00000000-0000-0000-0000-000000000000' OR comp.category_id = sqlc.arg(filter_category) OR comp.scope_category_id = sqlc.arg(filter_category))
ORDER BY cert.expiry_date ASC, cert.certificate_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountSearchCertificatesWithContext :one
SELECT COUNT(*)
FROM certificates cert
JOIN components comp ON comp.component_id = cert.component_id
JOIN assets asset ON asset.asset_id = comp.asset_id
WHERE (cert.archived_at IS NULL OR sqlc.arg(include_archived)::boolean)
  AND strpos(lower(concat_ws(' ', cert.display_id, cert.certificate_name, cert.issuing_authority, cert.imca_ref, comp.name, asset.name)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_status)::text = '' OR sqlc.arg(filter_status) = CASE
      WHEN cert.archived_at IS NOT NULL THEN 'ARCHIVED'
      WHEN cert.expiry_date IS NULL THEN COALESCE(NULLIF(cert.status, ''), 'PENDING')
      WHEN (cert.expiry_date AT TIME ZONE 'UTC')::date < sqlc.arg(as_of)::text::date THEN 'EXPIRED'
      WHEN (cert.expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30 THEN 'EXPIRING_SOON'
      ELSE 'VALID'
  END)
  AND (sqlc.arg(filter_test)::uuid = '00000000-0000-0000-0000-000000000000' OR cert.test_id = sqlc.arg(filter_test))
  AND (sqlc.arg(filter_asset)::uuid = '00000000-0000-0000-0000-000000000000' OR asset.asset_id = sqlc.arg(filter_asset))
  AND (sqlc.arg(filter_component)::uuid = '00000000-0000-0000-0000-000000000000' OR comp.component_id = sqlc.arg(filter_component))
  AND (sqlc.arg(filter_category)::uuid = '00000000-0000-0000-0000-000000000000' OR comp.category_id = sqlc.arg(filter_category) OR comp.scope_category_id = sqlc.arg(filter_category));

-- name: GetAssetCertificateSummary :one
WITH scoped_asset AS (
    SELECT a.asset_id, a.asset_kind
    FROM assets a
    WHERE a.asset_id = sqlc.arg(asset_id)
      AND (sqlc.arg(client_user_id)::uuid = '00000000-0000-0000-0000-000000000000' OR EXISTS (
          SELECT 1
          FROM projects p
          JOIN user_project_access upa ON upa.project_id = p.project_id
          JOIN ams_accounts u ON u.user_id = upa.user_id AND u.product_status = 'ACTIVE' AND u.role = 'CLIENT'
          WHERE p.project_id = a.assigned_project_id
            AND upa.user_id = sqlc.arg(client_user_id)
            AND upa.status = 'ACTIVE'
            AND p.status = 'ACTIVE'
            AND u.status = 'ACTIVE'
      ))
), component_counts AS (
    SELECT COUNT(*) FILTER (WHERE c.component_kind <> 'SELF')::bigint AS components,
           COUNT(*)::bigint AS all_components
    FROM components c JOIN scoped_asset a USING (asset_id)
), current_certificates AS (
    SELECT CASE
        WHEN cert.expiry_date IS NULL THEN COALESCE(NULLIF(cert.status, ''), 'PENDING')
        WHEN (cert.expiry_date AT TIME ZONE 'UTC')::date < sqlc.arg(as_of)::text::date THEN 'EXPIRED'
        WHEN (cert.expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30 THEN 'EXPIRING_SOON'
        ELSE 'VALID'
    END AS status
    FROM scoped_asset a JOIN components c USING (asset_id)
    JOIN certificates cert USING (component_id)
    WHERE cert.archived_at IS NULL
)
SELECT
    CASE WHEN a.asset_kind = 'SINGLE_EQUIPMENT' THEN 1 ELSE cc.components END::bigint AS component_count,
    cc.all_components::bigint AS all_components,
    COUNT(current_certificates.status)::bigint AS certificate_count,
    COUNT(*) FILTER (WHERE status = 'VALID')::bigint AS valid,
    COUNT(*) FILTER (WHERE status = 'EXPIRING_SOON')::bigint AS expiring_soon,
    COUNT(*) FILTER (WHERE status = 'EXPIRED')::bigint AS expired
FROM scoped_asset a CROSS JOIN component_counts cc
LEFT JOIN current_certificates ON true
GROUP BY a.asset_kind, cc.components, cc.all_components;

-- name: LockCertificateForArchive :one
SELECT archived_at FROM certificates WHERE certificate_id = $1 FOR UPDATE;

-- name: GetCertificateArchiveBlocker :one
SELECT issuance_id, state, cleanup_state FROM certificate_issuances
WHERE certificate_id = $1
  AND (state IN ('APPROVED', 'PROCESSING', 'FAILED')
    OR (state = 'ABANDONED' AND cleanup_state IN ('PENDING', 'FAILED')))
ORDER BY approved_at, issuance_id LIMIT 1;

-- name: ArchiveCertificate :exec
UPDATE certificates SET archived_at = clock_timestamp(), archived_by = sqlc.arg(actor_id),
    archive_reason = sqlc.arg(reason), updated_at = NOW()
WHERE certificate_id = sqlc.arg(certificate_id) AND archived_at IS NULL;

-- name: CertificateReminderIsActive :one
SELECT EXISTS (SELECT 1 FROM certificates WHERE certificate_id = $1 AND archived_at IS NULL);
