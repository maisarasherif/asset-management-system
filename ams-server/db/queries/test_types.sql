-- name: GetAllTestTypes :many
SELECT
    test_id,
    display_id,
    test_name,
    validity_duration,
    requires_renewal,
    description
FROM test_types
ORDER BY test_name ASC;

-- name: GetTestTypeByID :one
SELECT
    test_id,
    display_id,
    test_name,
    validity_duration,
    requires_renewal,
    description
FROM test_types
WHERE test_id = $1
LIMIT 1;

-- name: GetExistingTestTypeIDs :many
SELECT test_id
FROM test_types
WHERE test_id = ANY($1::uuid[])
ORDER BY test_id ASC;

-- name: GetTestTypeForUpdate :one
SELECT * FROM test_types WHERE test_id = $1 FOR UPDATE;

-- name: GetTestTypeForAssignment :one
SELECT * FROM test_types WHERE test_id = $1 FOR KEY SHARE;

-- name: TestTypeIsInUse :one
SELECT (EXISTS (SELECT 1 FROM certificates c WHERE c.test_id = $1::uuid)
    OR EXISTS (SELECT 1 FROM template_component_tests t WHERE t.test_id = $1::uuid))::boolean AS in_use;

-- name: CreateTestType :one
INSERT INTO test_types (display_id, test_name, validity_duration, requires_renewal, description)
VALUES (allocate_display_id('test_types.display_id', 'test_types'::REGCLASS), $1, $2, $3, $4)
RETURNING
    test_id,
    display_id,
    test_name,
    validity_duration,
    requires_renewal,
    description;

-- name: UpdateTestType :execrows
UPDATE test_types
SET test_name = $1, validity_duration = $2, requires_renewal = $3, description = $4
WHERE test_id = sqlc.arg(test_id);

-- name: DeleteTestType :execrows
DELETE FROM test_types WHERE test_id = $1;

-- name: SearchTestTypes :many
SELECT
    test_id,
    display_id,
    test_name,
    validity_duration,
    requires_renewal,
    description,
    (EXISTS (SELECT 1 FROM certificates c WHERE c.test_id = test_types.test_id)
        OR EXISTS (SELECT 1 FROM template_component_tests t WHERE t.test_id = test_types.test_id))::boolean AS in_use
FROM test_types
WHERE strpos(lower(concat_ws(' ', display_id, test_name, description)), lower(sqlc.arg(search_text)::text)) > 0
ORDER BY test_name ASC, test_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountSearchTestTypes :one
SELECT COUNT(*)
FROM test_types
WHERE strpos(lower(concat_ws(' ', display_id, test_name, description)), lower(sqlc.arg(search_text)::text)) > 0;
