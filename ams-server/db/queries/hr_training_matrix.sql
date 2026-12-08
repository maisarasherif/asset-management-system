-- name: GetHRTrainingMatrixPeople :many
SELECT person_id, full_name, person_code, department
FROM hr_admin_persons
WHERE status = 'ACTIVE'
ORDER BY lower(full_name), person_id;

-- name: GetHRTrainingMatrixRecordTypes :many
SELECT record_type_id, type_name
FROM compliance_record_types
WHERE subject_type = 'PERSON'
ORDER BY lower(type_name), record_type_id;

-- name: GetHRTrainingMatrixRows :many
SELECT p.person_id, p.full_name, p.role_title,
       COALESCE(records.record_type_id::text, '')::text AS record_type_id,
       COALESCE(to_char(records.expiry_date AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD'), '')::text AS expiry_date,
       COALESCE(records.document_number, '')::text AS document_number
FROM hr_admin_persons p
LEFT JOIN (
    SELECT r.subject_id, r.record_type_id,
           CASE WHEN r.record_type_id = ANY(sqlc.arg(expiry_type_ids)::uuid[])
                THEN v.expiry_date END AS expiry_date,
           CASE WHEN r.record_type_id = ANY(sqlc.arg(number_type_ids)::uuid[])
                THEN v.document_number END AS document_number
    FROM compliance_records r
    JOIN compliance_record_types t ON t.record_type_id = r.record_type_id AND t.subject_type = 'PERSON'
    JOIN compliance_record_versions v ON v.record_id = r.record_id AND v.is_current
    WHERE r.subject_type = 'PERSON' AND r.status = 'ACTIVE'
      AND r.subject_id = ANY(sqlc.arg(person_ids)::uuid[])
      AND (r.record_type_id = ANY(sqlc.arg(expiry_type_ids)::uuid[])
        OR r.record_type_id = ANY(sqlc.arg(number_type_ids)::uuid[]))
) records ON records.subject_id = p.person_id
WHERE p.status = 'ACTIVE' AND p.person_id = ANY(sqlc.arg(person_ids)::uuid[])
ORDER BY lower(p.full_name), p.person_id, records.record_type_id;
