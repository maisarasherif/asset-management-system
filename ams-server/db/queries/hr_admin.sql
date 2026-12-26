-- name: GetHRAdminDepartments :many
SELECT
    department_id,
    department_name,
    sort_order,
    active,
    created_at,
    updated_at
FROM hr_admin_departments
WHERE active = TRUE
ORDER BY sort_order ASC, department_name ASC;

-- name: GetActiveHRAdminDepartmentByName :one
SELECT
    department_id,
    department_name,
    sort_order,
    active,
    created_at,
    updated_at
FROM hr_admin_departments
WHERE department_name = $1
  AND active = TRUE
LIMIT 1;

-- name: GetHRAdminPersonsPaginated :many
SELECT
    person_id,
    display_id,
    person_code,
    full_name,
    department,
    role_title,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at
FROM hr_admin_persons
WHERE strpos(lower(concat_ws(' ', display_id, person_code, full_name, department, role_title, status)), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(status_filter)::text = '' OR status = sqlc.arg(status_filter))
  AND (sqlc.arg(facet)::text = '' OR lower(department) = lower(sqlc.arg(facet)))
ORDER BY created_at DESC, person_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountHRAdminPersons :one
SELECT COUNT(*) FROM hr_admin_persons
WHERE strpos(lower(concat_ws(' ', display_id, person_code, full_name, department, role_title, status)), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(status_filter)::text = '' OR status = sqlc.arg(status_filter))
  AND (sqlc.arg(facet)::text = '' OR lower(department) = lower(sqlc.arg(facet)));

-- name: GetHRAdminPersonByID :one
SELECT
    person_id,
    display_id,
    person_code,
    full_name,
    department,
    role_title,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at
FROM hr_admin_persons
WHERE person_id = $1
LIMIT 1;

-- name: CreateHRAdminPerson :one
INSERT INTO hr_admin_persons (
    display_id,
    person_code,
    full_name,
    department,
    role_title
)
VALUES (
    allocate_display_id('hr_admin_persons.display_id', 'hr_admin_persons'::REGCLASS),
    $1, $2, $3, $4
)
RETURNING
    person_id,
    display_id,
    person_code,
    full_name,
    department,
    role_title,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at;

-- name: UpdateHRAdminPerson :execrows
UPDATE hr_admin_persons
SET
    person_code = $1,
    full_name = $2,
    department = $3,
    role_title = $4,
    updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
WHERE person_id = sqlc.arg(person_id)
  AND status = 'ACTIVE'
  AND updated_at = sqlc.arg(expected_updated_at);

-- name: ArchiveHRAdminPerson :execrows
UPDATE hr_admin_persons
SET
    status = 'ARCHIVED',
    archive_reason = sqlc.arg(archive_reason),
    archived_at = NOW(),
    archived_by = sqlc.arg(archived_by),
    updated_at = NOW()
WHERE person_id = sqlc.arg(person_id)
  AND status = 'ACTIVE';

-- name: GetHRAdminVehiclesPaginated :many
SELECT
    vehicle_id,
    display_id,
    plate_number,
    make,
    model,
    vehicle_year,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at
FROM hr_admin_vehicles
WHERE strpos(lower(concat_ws(' ', display_id, plate_number, make, model, vehicle_year, status)), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(status_filter)::text = '' OR status = sqlc.arg(status_filter))
  AND (sqlc.arg(facet)::text = '' OR lower(make) = lower(sqlc.arg(facet)))
ORDER BY created_at DESC, vehicle_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountHRAdminVehicles :one
SELECT COUNT(*) FROM hr_admin_vehicles
WHERE strpos(lower(concat_ws(' ', display_id, plate_number, make, model, vehicle_year, status)), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(status_filter)::text = '' OR status = sqlc.arg(status_filter))
  AND (sqlc.arg(facet)::text = '' OR lower(make) = lower(sqlc.arg(facet)));

-- name: GetHRAdminVehicleByID :one
SELECT
    vehicle_id,
    display_id,
    plate_number,
    make,
    model,
    vehicle_year,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at
FROM hr_admin_vehicles
WHERE vehicle_id = $1
LIMIT 1;

-- name: CreateHRAdminVehicle :one
INSERT INTO hr_admin_vehicles (
    display_id,
    plate_number,
    make,
    model,
    vehicle_year
)
VALUES (
    allocate_display_id('hr_admin_vehicles.display_id', 'hr_admin_vehicles'::REGCLASS),
    $1, $2, $3, $4
)
RETURNING
    vehicle_id,
    display_id,
    plate_number,
    make,
    model,
    vehicle_year,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at;

-- name: UpdateHRAdminVehicle :execrows
UPDATE hr_admin_vehicles
SET
    plate_number = $1,
    make = $2,
    model = $3,
    vehicle_year = $4,
    updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
WHERE vehicle_id = sqlc.arg(vehicle_id)
  AND status = 'ACTIVE'
  AND updated_at = sqlc.arg(expected_updated_at);

-- name: ArchiveHRAdminVehicle :execrows
UPDATE hr_admin_vehicles
SET
    status = 'ARCHIVED',
    archive_reason = sqlc.arg(archive_reason),
    archived_at = NOW(),
    archived_by = sqlc.arg(archived_by),
    updated_at = NOW()
WHERE vehicle_id = sqlc.arg(vehicle_id)
  AND status = 'ACTIVE';

-- name: GetHRAdminCompaniesPaginated :many
SELECT
    company_id,
    display_id,
    company_code,
    company_name,
    company_kind,
    location,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at
FROM hr_admin_companies
WHERE strpos(lower(concat_ws(' ', display_id, company_code, company_name, company_kind, location, status)), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(status_filter)::text = '' OR status = sqlc.arg(status_filter))
  AND (sqlc.arg(facet)::text = '' OR lower(company_kind) = lower(sqlc.arg(facet)))
ORDER BY created_at DESC, company_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountHRAdminCompanies :one
SELECT COUNT(*) FROM hr_admin_companies
WHERE strpos(lower(concat_ws(' ', display_id, company_code, company_name, company_kind, location, status)), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(status_filter)::text = '' OR status = sqlc.arg(status_filter))
  AND (sqlc.arg(facet)::text = '' OR lower(company_kind) = lower(sqlc.arg(facet)));

-- name: GetHRAdminCompanyByID :one
SELECT
    company_id,
    display_id,
    company_code,
    company_name,
    company_kind,
    location,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at
FROM hr_admin_companies
WHERE company_id = $1
LIMIT 1;

-- name: CreateHRAdminCompany :one
INSERT INTO hr_admin_companies (
    display_id,
    company_code,
    company_name,
    company_kind,
    location
)
VALUES (
    allocate_display_id('hr_admin_companies.display_id', 'hr_admin_companies'::REGCLASS),
    $1, $2, $3, $4
)
RETURNING
    company_id,
    display_id,
    company_code,
    company_name,
    company_kind,
    location,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at;

-- name: UpdateHRAdminCompany :execrows
UPDATE hr_admin_companies
SET
    company_code = $1,
    company_name = $2,
    company_kind = $3,
    location = $4,
    updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
WHERE company_id = sqlc.arg(company_id)
  AND status = 'ACTIVE'
  AND updated_at = sqlc.arg(expected_updated_at);

-- name: ArchiveHRAdminCompany :execrows
UPDATE hr_admin_companies
SET
    status = 'ARCHIVED',
    archive_reason = sqlc.arg(archive_reason),
    archived_at = NOW(),
    archived_by = sqlc.arg(archived_by),
    updated_at = NOW()
WHERE company_id = sqlc.arg(company_id)
  AND status = 'ACTIVE';

-- name: GetComplianceRecordTypesPaginated :many
SELECT
    record_type_id,
    display_id,
    subject_type,
    type_name,
    renewal_behavior,
    default_validity_months,
    reminder_policy_days,
    requires_document,
    active,
    description,
    created_at,
    updated_at,
    EXISTS (SELECT 1 FROM compliance_records cr WHERE cr.record_type_id = compliance_record_types.record_type_id)::boolean AS in_use
FROM compliance_record_types
WHERE strpos(lower(concat_ws(' ', display_id, subject_type, type_name,
    replace(renewal_behavior, '_', ' '), CASE WHEN active THEN 'active' ELSE 'inactive' END,
    description, array_to_string(reminder_policy_days, ' '))), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(subject_type_filter)::text = '' OR subject_type = sqlc.arg(subject_type_filter))
  AND (sqlc.arg(record_type_filter)::uuid = '00000000-0000-0000-0000-000000000000' OR record_type_id = sqlc.arg(record_type_filter))
  AND (sqlc.arg(status_filter)::text = '' OR active = (sqlc.arg(status_filter) = 'ACTIVE'))
ORDER BY subject_type ASC, type_name ASC, record_type_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountComplianceRecordTypes :one
SELECT COUNT(*) FROM compliance_record_types
WHERE strpos(lower(concat_ws(' ', display_id, subject_type, type_name,
    replace(renewal_behavior, '_', ' '), CASE WHEN active THEN 'active' ELSE 'inactive' END,
    description, array_to_string(reminder_policy_days, ' '))), lower(sqlc.arg(search)::text)) > 0
  AND (sqlc.arg(subject_type_filter)::text = '' OR subject_type = sqlc.arg(subject_type_filter))
  AND (sqlc.arg(record_type_filter)::uuid = '00000000-0000-0000-0000-000000000000' OR record_type_id = sqlc.arg(record_type_filter))
  AND (sqlc.arg(status_filter)::text = '' OR active = (sqlc.arg(status_filter) = 'ACTIVE'));

-- name: GetComplianceRecordTypeByID :one
SELECT
    record_type_id,
    display_id,
    subject_type,
    type_name,
    renewal_behavior,
    default_validity_months,
    reminder_policy_days,
    requires_document,
    active,
    description,
    created_at,
    updated_at
FROM compliance_record_types
WHERE record_type_id = $1
LIMIT 1;

-- name: GetComplianceRecordTypeForUpdate :one
SELECT * FROM compliance_record_types WHERE record_type_id = $1 FOR UPDATE;

-- name: GetComplianceRecordTypeForAssignment :one
SELECT * FROM compliance_record_types WHERE record_type_id = $1 FOR KEY SHARE;

-- name: ComplianceRecordTypeIsInUse :one
SELECT EXISTS (SELECT 1 FROM compliance_records WHERE record_type_id = $1)::boolean;

-- name: CreateComplianceRecordType :one
INSERT INTO compliance_record_types (
    display_id,
    subject_type,
    type_name,
    renewal_behavior,
    default_validity_months,
    reminder_policy_days,
    requires_document,
    active,
    description
)
VALUES (
    allocate_display_id('compliance_record_types.display_id', 'compliance_record_types'::REGCLASS),
    sqlc.arg(subject_type),
    sqlc.arg(type_name),
    sqlc.arg(renewal_behavior),
    sqlc.arg(default_validity_months),
    sqlc.arg(reminder_policy_days)::int[],
    sqlc.arg(requires_document),
    sqlc.arg(active),
    sqlc.arg(description)
)
RETURNING
    record_type_id,
    display_id,
    subject_type,
    type_name,
    renewal_behavior,
    default_validity_months,
    reminder_policy_days,
    requires_document,
    active,
    description,
    created_at,
    updated_at;

-- name: UpdateComplianceRecordType :execrows
UPDATE compliance_record_types
SET
    subject_type = sqlc.arg(subject_type),
    type_name = sqlc.arg(type_name),
    renewal_behavior = sqlc.arg(renewal_behavior),
    default_validity_months = sqlc.arg(default_validity_months),
    reminder_policy_days = sqlc.arg(reminder_policy_days)::int[],
    requires_document = sqlc.arg(requires_document),
    active = sqlc.arg(active),
    description = sqlc.arg(description),
    updated_at = NOW()
WHERE record_type_id = sqlc.arg(record_type_id);

-- name: GetComplianceRecordsPaginated :many
SELECT records.*
FROM (
    SELECT
        cr.record_id,
        cr.display_id,
        cr.subject_type,
        cr.subject_id,
        CASE
            WHEN cr.subject_type = 'PERSON' THEN COALESCE(p.full_name, '')
            WHEN cr.subject_type = 'VEHICLE' THEN COALESCE(v.plate_number, '')
            WHEN cr.subject_type = 'COMPANY' THEN COALESCE(c.company_name, '')
            ELSE ''
        END::text AS subject_name,
        crt.record_type_id,
        crt.display_id AS record_type_display_id,
        crt.type_name,
        crt.renewal_behavior,
        crt.requires_document,
        crt.default_validity_months,
        COALESCE(p.status, v.status, c.status, 'ARCHIVED')::text AS subject_status,
        CASE
            WHEN cr.status = 'ARCHIVED' THEN 'ARCHIVED'
            WHEN crv.expiry_date IS NULL AND crt.renewal_behavior = 'ONE_TIME' THEN 'NO_EXPIRY'
            WHEN crv.expiry_date IS NULL THEN 'MISSING_EXPIRY'
            ELSE COALESCE(rs.queue_status, 'UNTRACKED')
        END::text AS expiry_status,
        cr.status,
        cr.archive_reason,
        cr.archived_at,
        cr.archived_by,
        crv.version_id,
        crv.display_id AS version_display_id,
        crv.version_number,
        crv.issue_date,
        crv.expiry_date,
        crv.document_file,
        crv.issuing_authority,
        crv.notes,
        cr.created_at,
        cr.updated_at
    FROM compliance_records cr
    JOIN compliance_record_types crt ON crt.record_type_id = cr.record_type_id
    LEFT JOIN compliance_record_versions crv ON crv.record_id = cr.record_id AND crv.is_current
    LEFT JOIN hr_admin_persons p ON cr.subject_type = 'PERSON' AND p.person_id = cr.subject_id
    LEFT JOIN hr_admin_vehicles v ON cr.subject_type = 'VEHICLE' AND v.vehicle_id = cr.subject_id
    LEFT JOIN hr_admin_companies c ON cr.subject_type = 'COMPANY' AND c.company_id = cr.subject_id
    LEFT JOIN hr_admin_renewal_status rs ON rs.record_id = cr.record_id
) AS records
WHERE (sqlc.arg(filter_type)::text = '' OR records.subject_type = sqlc.arg(filter_type))
  AND (sqlc.arg(filter_id)::uuid = '00000000-0000-0000-0000-000000000000' OR records.subject_id = sqlc.arg(filter_id))
  AND (sqlc.arg(record_type_filter)::uuid = '00000000-0000-0000-0000-000000000000' OR records.record_type_id = sqlc.arg(record_type_filter))
  AND (sqlc.arg(status_filter)::text = '' OR records.status = sqlc.arg(status_filter))
  AND (sqlc.arg(expiry_filter)::text = '' OR records.expiry_status = sqlc.arg(expiry_filter))
  AND strpos(lower(concat_ws(' ', records.display_id, records.subject_type, records.subject_name,
      records.type_name, records.record_type_display_id, replace(records.renewal_behavior, '_', ' '),
      records.status, records.document_file, records.issuing_authority,
      CASE records.expiry_status WHEN 'OK' THEN 'Valid' ELSE replace(records.expiry_status, '_', ' ') END)),
      lower(sqlc.arg(search)::text)) > 0
ORDER BY records.created_at DESC, records.record_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountComplianceRecords :one
SELECT COUNT(*)
FROM (
    SELECT
        cr.record_id,
        cr.display_id,
        cr.subject_type,
        cr.subject_id,
        CASE
            WHEN cr.subject_type = 'PERSON' THEN COALESCE(p.full_name, '')
            WHEN cr.subject_type = 'VEHICLE' THEN COALESCE(v.plate_number, '')
            WHEN cr.subject_type = 'COMPANY' THEN COALESCE(c.company_name, '')
            ELSE ''
        END::text AS subject_name,
        crt.record_type_id,
        crt.display_id AS record_type_display_id,
        crt.type_name,
        crt.renewal_behavior,
        crt.requires_document,
        crt.default_validity_months,
        COALESCE(p.status, v.status, c.status, 'ARCHIVED')::text AS subject_status,
        CASE
            WHEN cr.status = 'ARCHIVED' THEN 'ARCHIVED'
            WHEN crv.expiry_date IS NULL AND crt.renewal_behavior = 'ONE_TIME' THEN 'NO_EXPIRY'
            WHEN crv.expiry_date IS NULL THEN 'MISSING_EXPIRY'
            ELSE COALESCE(rs.queue_status, 'UNTRACKED')
        END::text AS expiry_status,
        cr.status,
        cr.archive_reason,
        cr.archived_at,
        cr.archived_by,
        crv.version_id,
        crv.display_id AS version_display_id,
        crv.version_number,
        crv.issue_date,
        crv.expiry_date,
        crv.document_file,
        crv.issuing_authority,
        crv.notes,
        cr.created_at,
        cr.updated_at
    FROM compliance_records cr
    JOIN compliance_record_types crt ON crt.record_type_id = cr.record_type_id
    LEFT JOIN compliance_record_versions crv ON crv.record_id = cr.record_id AND crv.is_current
    LEFT JOIN hr_admin_persons p ON cr.subject_type = 'PERSON' AND p.person_id = cr.subject_id
    LEFT JOIN hr_admin_vehicles v ON cr.subject_type = 'VEHICLE' AND v.vehicle_id = cr.subject_id
    LEFT JOIN hr_admin_companies c ON cr.subject_type = 'COMPANY' AND c.company_id = cr.subject_id
    LEFT JOIN hr_admin_renewal_status rs ON rs.record_id = cr.record_id
) AS records
WHERE (sqlc.arg(filter_type)::text = '' OR records.subject_type = sqlc.arg(filter_type))
  AND (sqlc.arg(filter_id)::uuid = '00000000-0000-0000-0000-000000000000' OR records.subject_id = sqlc.arg(filter_id))
  AND (sqlc.arg(record_type_filter)::uuid = '00000000-0000-0000-0000-000000000000' OR records.record_type_id = sqlc.arg(record_type_filter))
  AND (sqlc.arg(status_filter)::text = '' OR records.status = sqlc.arg(status_filter))
  AND (sqlc.arg(expiry_filter)::text = '' OR records.expiry_status = sqlc.arg(expiry_filter))
  AND strpos(lower(concat_ws(' ', records.display_id, records.subject_type, records.subject_name,
      records.type_name, records.record_type_display_id, replace(records.renewal_behavior, '_', ' '),
      records.status, records.document_file, records.issuing_authority,
      CASE records.expiry_status WHEN 'OK' THEN 'Valid' ELSE replace(records.expiry_status, '_', ' ') END)),
      lower(sqlc.arg(search)::text)) > 0;

-- name: GetComplianceRecordByID :one
SELECT
    cr.record_id,
    cr.display_id,
    cr.subject_type,
    cr.subject_id,
    crt.record_type_id,
    crt.type_name,
    crt.renewal_behavior,
    cr.status,
    cr.archive_reason,
    cr.archived_at,
    cr.archived_by,
    cr.created_at,
    cr.updated_at
FROM compliance_records cr
JOIN compliance_record_types crt ON crt.record_type_id = cr.record_type_id
WHERE cr.record_id = $1
LIMIT 1;

-- name: CreateComplianceRecord :one
INSERT INTO compliance_records (
    display_id,
    subject_type,
    subject_id,
    record_type_id
)
VALUES (
    allocate_display_id('compliance_records.display_id', 'compliance_records'::REGCLASS),
    sqlc.arg(subject_type),
    sqlc.arg(subject_id),
    sqlc.arg(record_type_id)
)
RETURNING
    record_id,
    display_id,
    subject_type,
    subject_id,
    record_type_id,
    status,
    archive_reason,
    archived_at,
    archived_by,
    created_at,
    updated_at;

-- name: ArchiveComplianceRecord :execrows
UPDATE compliance_records
SET
    status = 'ARCHIVED',
    archive_reason = sqlc.arg(archive_reason),
    archived_at = NOW(),
    archived_by = sqlc.arg(archived_by),
    updated_at = NOW()
WHERE record_id = sqlc.arg(record_id)
  AND status = 'ACTIVE';

-- name: SupersedeCurrentComplianceRecordVersion :exec
UPDATE compliance_record_versions
SET
    is_current = FALSE,
    superseded_at = NOW(),
    updated_at = NOW()
WHERE record_id = $1
  AND is_current = TRUE;

-- name: CreateComplianceRecordVersion :one
INSERT INTO compliance_record_versions (
    display_id,
    record_id,
    version_number,
    issue_date,
    expiry_date,
    document_file,
    issuing_authority,
    notes,
    document_number
)
VALUES (
    allocate_display_id('compliance_record_versions.display_id', 'compliance_record_versions'::REGCLASS),
    sqlc.arg(record_id),
    COALESCE((SELECT MAX(version_number) + 1 FROM compliance_record_versions WHERE record_id = sqlc.arg(record_id)), 1),
    sqlc.arg(issue_date),
    sqlc.arg(expiry_date),
    sqlc.arg(document_file),
    sqlc.arg(issuing_authority),
    sqlc.arg(notes),
    sqlc.narg(document_number)::text
)
RETURNING
    version_id,
    display_id,
    record_id,
    version_number,
    issue_date,
    expiry_date,
    document_file,
    issuing_authority,
    notes,
    is_current,
    superseded_at,
    created_at,
    updated_at,
    document_number;

-- name: GetCurrentComplianceDocumentNumber :one
SELECT v.version_id, v.document_number, v.updated_at
FROM compliance_record_versions v
JOIN compliance_records r ON r.record_id = v.record_id
WHERE r.record_id = $1 AND r.status = 'ACTIVE' AND v.is_current;

-- name: GetCurrentComplianceVersionForEdit :one
SELECT v.version_id, v.updated_at, v.issue_date, v.expiry_date, v.document_file,
       v.document_number, v.issuing_authority, v.notes
FROM compliance_record_versions v
JOIN compliance_records r ON r.record_id = v.record_id
WHERE r.record_id = $1 AND r.status = 'ACTIVE' AND v.is_current;

-- name: UpdateCurrentComplianceVersionDetails :exec
UPDATE compliance_record_versions
SET document_number = sqlc.narg(document_number)::text,
    issuing_authority = sqlc.arg(issuing_authority),
    notes = sqlc.arg(notes),
    updated_at = clock_timestamp()
WHERE version_id = sqlc.arg(version_id) AND is_current;

-- name: CorrectComplianceDocumentNumber :execrows
UPDATE compliance_record_versions
SET document_number = sqlc.narg(document_number)::text,
    updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
WHERE record_id = sqlc.arg(record_id)
  AND version_id = sqlc.arg(version_id)
  AND is_current
  AND updated_at = sqlc.arg(expected_updated_at);

-- name: GetComplianceRecordVersions :many
SELECT
    version_id,
    display_id,
    record_id,
    version_number,
    issue_date,
    expiry_date,
    document_file,
    issuing_authority,
    notes,
    is_current,
    superseded_at,
    created_at,
    updated_at
FROM compliance_record_versions
WHERE record_id = $1
ORDER BY version_number DESC;

-- name: GetHRAdminRenewalQueue :many
SELECT * FROM hr_admin_renewal_status
ORDER BY
    CASE queue_status
        WHEN 'EXPIRED' THEN 0
        WHEN 'DUE_NOW' THEN 1
        WHEN 'UPCOMING' THEN 2
        ELSE 3
    END,
    expiry_date ASC;

-- name: GetDueHRAdminComplianceReminderCandidates :many
SELECT
    cr.record_id,
    cr.display_id AS record_display_id,
    cr.subject_type,
    cr.subject_id,
    (CASE
        WHEN cr.subject_type = 'PERSON' THEN COALESCE(p.full_name, '')
        WHEN cr.subject_type = 'VEHICLE' THEN COALESCE(v.plate_number, '')
        WHEN cr.subject_type = 'COMPANY' THEN COALESCE(c.company_name, '')
        ELSE ''
    END)::text AS subject_name,
    crt.type_name,
    crt.reminder_policy_days,
    COALESCE(pnc.default_reminder_days, ARRAY[30, 7, 1]::int[])::int[] AS default_reminder_days,
    COALESCE(pnc.email_recipients, '')::text AS email_recipients,
    COALESCE(pnc.clickup_list_id, '')::text AS clickup_list_id,
    COALESCE(pnc.clickup_assignee_ids, '')::text AS clickup_assignee_ids,
    crv.expiry_date
FROM compliance_records cr
JOIN compliance_record_types crt ON crt.record_type_id = cr.record_type_id
JOIN compliance_record_versions crv ON crv.record_id = cr.record_id AND crv.is_current
LEFT JOIN product_notification_configurations pnc ON pnc.product_key = 'HR_ADMIN'
LEFT JOIN hr_admin_persons p ON cr.subject_type = 'PERSON' AND p.person_id = cr.subject_id
LEFT JOIN hr_admin_vehicles v ON cr.subject_type = 'VEHICLE' AND v.vehicle_id = cr.subject_id
LEFT JOIN hr_admin_companies c ON cr.subject_type = 'COMPANY' AND c.company_id = cr.subject_id
WHERE cr.status = 'ACTIVE'
  AND crt.active = TRUE
  AND crt.renewal_behavior = 'RENEWABLE'
  AND crv.expiry_date IS NOT NULL
  AND (
    (cr.subject_type = 'PERSON' AND p.status = 'ACTIVE')
    OR (cr.subject_type = 'VEHICLE' AND v.status = 'ACTIVE')
    OR (cr.subject_type = 'COMPANY' AND c.status = 'ACTIVE')
  )
ORDER BY crv.expiry_date ASC, cr.created_at ASC;

-- name: GetDueHRAdminComplianceReminderCandidateByRecordID :many
SELECT
    cr.record_id,
    cr.display_id AS record_display_id,
    cr.subject_type,
    cr.subject_id,
    (CASE
        WHEN cr.subject_type = 'PERSON' THEN COALESCE(p.full_name, '')
        WHEN cr.subject_type = 'VEHICLE' THEN COALESCE(v.plate_number, '')
        WHEN cr.subject_type = 'COMPANY' THEN COALESCE(c.company_name, '')
        ELSE ''
    END)::text AS subject_name,
    crt.type_name,
    crt.reminder_policy_days,
    COALESCE(pnc.default_reminder_days, ARRAY[30, 7, 1]::int[])::int[] AS default_reminder_days,
    COALESCE(pnc.email_recipients, '')::text AS email_recipients,
    COALESCE(pnc.clickup_list_id, '')::text AS clickup_list_id,
    COALESCE(pnc.clickup_assignee_ids, '')::text AS clickup_assignee_ids,
    crv.expiry_date
FROM compliance_records cr
JOIN compliance_record_types crt ON crt.record_type_id = cr.record_type_id
JOIN compliance_record_versions crv ON crv.record_id = cr.record_id AND crv.is_current
LEFT JOIN product_notification_configurations pnc ON pnc.product_key = 'HR_ADMIN'
LEFT JOIN hr_admin_persons p ON cr.subject_type = 'PERSON' AND p.person_id = cr.subject_id
LEFT JOIN hr_admin_vehicles v ON cr.subject_type = 'VEHICLE' AND v.vehicle_id = cr.subject_id
LEFT JOIN hr_admin_companies c ON cr.subject_type = 'COMPANY' AND c.company_id = cr.subject_id
WHERE cr.record_id = $1
  AND cr.status = 'ACTIVE'
  AND crt.active = TRUE
  AND crt.renewal_behavior = 'RENEWABLE'
  AND crv.expiry_date IS NOT NULL
  AND (
    (cr.subject_type = 'PERSON' AND p.status = 'ACTIVE')
    OR (cr.subject_type = 'VEHICLE' AND v.status = 'ACTIVE')
    OR (cr.subject_type = 'COMPANY' AND c.status = 'ACTIVE')
  )
ORDER BY crv.expiry_date ASC, cr.created_at ASC;

-- name: GetHRAdminOverview :many
WITH totals AS (
    SELECT 'PERSON'::text AS subject_type, COUNT(*) AS subject_count FROM hr_admin_persons
    UNION ALL SELECT 'VEHICLE', COUNT(*) FROM hr_admin_vehicles
    UNION ALL SELECT 'COMPANY', COUNT(*) FROM hr_admin_companies
), compliance AS (
    SELECT subject_type,
           COUNT(*) FILTER (WHERE days_until_expiry > 30) AS valid_count,
           COUNT(*) FILTER (WHERE days_until_expiry BETWEEN 0 AND 30) AS expiring_soon_count,
           COUNT(*) FILTER (WHERE days_until_expiry < 0) AS expired_count
    FROM hr_admin_renewal_status
    GROUP BY subject_type
)
SELECT totals.subject_type, totals.subject_count::bigint AS subject_count,
       COALESCE(compliance.valid_count, 0)::bigint AS valid_count,
       COALESCE(compliance.expiring_soon_count, 0)::bigint AS expiring_soon_count,
       COALESCE(compliance.expired_count, 0)::bigint AS expired_count
FROM totals LEFT JOIN compliance USING (subject_type);
