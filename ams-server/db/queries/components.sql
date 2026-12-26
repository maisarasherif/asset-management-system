-- name: GetAllComponentsPaginated :many
SELECT
    component_id,
    display_id,
    asset_id,
    category_id,
    scope_category_id,
    component_kind,
    single_asset_equipment_id,
    name,
    serial_number,
    manufacturer,
    description,
    equipment_type,
    structure,
    model,
    class,
    class_code,
    safety_critical,
    created_at,
    updated_at,
    location,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = components.asset_id AND (q.component_id IS NULL OR q.component_id = components.component_id) AND q.released_at IS NULL) AS quarantined,
    project_assignment_label(assigned_project_id, assigned_project)::text AS assigned_project,
    assigned_project_id
FROM components
ORDER BY created_at DESC
LIMIT $1 OFFSET $2;

-- name: CountComponents :one
SELECT COUNT(*) FROM components;

-- name: GetComponentsByAssetIDPaginated :many
SELECT
    c.component_id,
    c.display_id,
    c.asset_id,
    c.category_id,
    c.scope_category_id,
    c.component_kind,
    c.single_asset_equipment_id,
    c.name,
    c.serial_number,
    c.manufacturer,
    c.description,
    c.equipment_type,
    c.structure,
    c.model,
    c.class,
    c.class_code,
    c.safety_critical,
    c.created_at,
    c.updated_at,
    c.location,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = c.asset_id AND (q.component_id IS NULL OR q.component_id = c.component_id) AND q.released_at IS NULL) AS quarantined,
    project_assignment_label(c.assigned_project_id, c.assigned_project)::text AS assigned_project,
    c.assigned_project_id
FROM components c
LEFT JOIN catalog_scope_categories scoped ON sqlc.arg(sort_by_catalog)::boolean AND scoped.scope_category_id = c.scope_category_id
LEFT JOIN catalog_scope_main_categories scoped_main ON scoped_main.scope_id = scoped.scope_id AND scoped_main.main_category_id = scoped.main_category_id
LEFT JOIN categories cat ON sqlc.arg(sort_by_catalog)::boolean AND cat.category_id = c.category_id
LEFT JOIN main_categories main ON main.main_category_id = COALESCE(scoped.main_category_id, cat.main_category_id)
WHERE c.asset_id = sqlc.arg(asset_id)
  AND strpos(lower(concat_ws(' ', c.display_id, c.name, c.serial_number, c.manufacturer, c.model, c.description)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_category)::uuid = '00000000-0000-0000-0000-000000000000' OR c.category_id = sqlc.arg(filter_category) OR c.scope_category_id = sqlc.arg(filter_category))
  AND (sqlc.arg(filter_kind)::text = '' OR lower(c.component_kind) = lower(sqlc.arg(filter_kind)))
ORDER BY COALESCE(scoped_main.sort_order, main.sort_order) NULLS LAST,
    main.main_category_id, scoped.scope_id,
    COALESCE(scoped.sort_order, cat.sort_order) NULLS LAST,
    CASE WHEN sqlc.arg(sort_by_catalog)::boolean THEN COALESCE(c.scope_category_id, c.category_id) END,
    c.created_at DESC, c.component_id
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountComponentsByAssetID :one
SELECT COUNT(*)
FROM components
WHERE components.asset_id = sqlc.arg(asset_id)
  AND strpos(lower(concat_ws(' ', display_id, name, serial_number, manufacturer, model, description)), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_category)::uuid = '00000000-0000-0000-0000-000000000000' OR category_id = sqlc.arg(filter_category) OR scope_category_id = sqlc.arg(filter_category))
  AND (sqlc.arg(filter_kind)::text = '' OR lower(component_kind) = lower(sqlc.arg(filter_kind)));

-- name: GetComponentByID :one
SELECT
    component_id,
    display_id,
    asset_id,
    category_id,
    scope_category_id,
    component_kind,
    single_asset_equipment_id,
    name,
    serial_number,
    manufacturer,
    description,
    equipment_type,
    structure,
    model,
    class,
    class_code,
    safety_critical,
    created_at,
    updated_at,
    location,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = components.asset_id AND (q.component_id IS NULL OR q.component_id = components.component_id) AND q.released_at IS NULL) AS quarantined,
    project_assignment_label(assigned_project_id, assigned_project)::text AS assigned_project,
    assigned_project_id
FROM components
WHERE components.component_id = $1
LIMIT 1;

-- name: CountComponentsByCategoryID :one
SELECT COUNT(*)
FROM components
WHERE category_id = $1;

-- name: CountComponentsByScopeCategoryID :one
SELECT COUNT(*)
FROM components
WHERE scope_category_id = $1;

-- name: CreateComponent :one
INSERT INTO components (
    display_id,
    asset_id, category_id, scope_category_id, name, serial_number, manufacturer,
    description, location, assigned_project, assigned_project_id, equipment_type, structure, model,
    class, class_code, safety_critical, created_at, updated_at
)
VALUES (
    allocate_display_id('components.display_id', 'components'::REGCLASS),
    sqlc.arg(asset_id),
    sqlc.arg(category_id),
    sqlc.arg(scope_category_id),
    sqlc.arg(name),
    sqlc.arg(serial_number),
    sqlc.arg(manufacturer),
    sqlc.arg(description),
    sqlc.arg(location),
    sqlc.arg(assigned_project),
    sqlc.narg(assigned_project_id)::uuid,
    sqlc.arg(equipment_type),
    sqlc.arg(structure),
    sqlc.arg(model),
    sqlc.arg(class),
    sqlc.arg(class_code),
    sqlc.arg(safety_critical),
    NOW(),
    NOW()
)
RETURNING
    component_id,
    display_id,
    asset_id,
    category_id,
    scope_category_id,
    component_kind,
    single_asset_equipment_id,
    name,
    serial_number,
    manufacturer,
    description,
    equipment_type,
    structure,
    model,
    class,
    class_code,
    safety_critical,
    created_at,
    updated_at,
    location,
    assigned_project,
    assigned_project_id;

-- name: CreateSelfComponent :one
INSERT INTO components (
    display_id,
    asset_id,
    category_id,
    scope_category_id,
    component_kind,
    single_asset_equipment_id,
    name,
    serial_number,
    manufacturer,
    description,
    location,
    assigned_project,
    assigned_project_id,
    equipment_type,
    structure,
    model,
    class,
    class_code,
    safety_critical,
    created_at,
    updated_at
)
VALUES (
    allocate_display_id('components.display_id', 'components'::REGCLASS),
    sqlc.arg(asset_id),
    NULL,
    NULL,
    'SELF',
    sqlc.arg(single_asset_equipment_id),
    sqlc.arg(name),
    '',
    '',
    sqlc.arg(description),
    sqlc.arg(location),
    sqlc.arg(assigned_project),
    sqlc.narg(assigned_project_id)::uuid,
    '',
    '',
    '',
    '',
    '',
    'NO',
    NOW(),
    NOW()
)
RETURNING
    component_id,
    display_id,
    asset_id,
    category_id,
    scope_category_id,
    component_kind,
    single_asset_equipment_id,
    name,
    serial_number,
    manufacturer,
    description,
    equipment_type,
    structure,
    model,
    class,
    class_code,
    safety_critical,
    created_at,
    updated_at,
    location,
    assigned_project,
    assigned_project_id;

-- name: UpdateComponent :execrows
UPDATE components
SET category_id = sqlc.arg(category_id),
    scope_category_id = sqlc.arg(scope_category_id),
    name = sqlc.arg(name),
    serial_number = sqlc.arg(serial_number),
    manufacturer = sqlc.arg(manufacturer),
    description = sqlc.arg(description),
    location = sqlc.arg(location),
    assigned_project = sqlc.arg(assigned_project),
    assigned_project_id = sqlc.narg(assigned_project_id)::uuid,
    equipment_type = sqlc.arg(equipment_type),
    structure = sqlc.arg(structure),
    model = sqlc.arg(model),
    class = sqlc.arg(class),
    class_code = sqlc.arg(class_code),
    safety_critical = sqlc.arg(safety_critical),
    updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
WHERE component_id = sqlc.arg(component_id)
  AND updated_at = sqlc.arg(expected_updated_at);

-- name: DeleteComponent :execrows
DELETE FROM components WHERE components.component_id = $1;

-- name: SearchAssetComponentCategories :many
SELECT
    COALESCE(c.scope_category_id, c.category_id)::uuid AS category_id,
    min(COALESCE(cat.category_name, ''))::text AS category_name
FROM components c
JOIN assets a ON a.asset_id = c.asset_id
LEFT JOIN catalog_scope_categories scoped ON scoped.scope_category_id = c.scope_category_id
LEFT JOIN categories cat ON cat.category_id = COALESCE(scoped.category_id, c.category_id)
LEFT JOIN catalog_scope_main_categories scoped_main ON sqlc.arg(sort_by_catalog)::boolean AND scoped_main.scope_id = scoped.scope_id AND scoped_main.main_category_id = scoped.main_category_id
LEFT JOIN main_categories main ON sqlc.arg(sort_by_catalog)::boolean AND main.main_category_id = COALESCE(scoped.main_category_id, cat.main_category_id)
WHERE a.asset_id = sqlc.arg(asset_id)
  AND COALESCE(c.scope_category_id, c.category_id) IS NOT NULL
  AND strpos(lower(COALESCE(cat.category_name, '')), lower(sqlc.arg(search_text)::text)) > 0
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
GROUP BY COALESCE(c.scope_category_id, c.category_id)
ORDER BY min(COALESCE(scoped_main.sort_order, main.sort_order)) NULLS LAST,
    min(main.main_category_id::text),
    CASE WHEN sqlc.arg(sort_by_catalog)::boolean THEN min(scoped.scope_id::text) END,
    CASE WHEN sqlc.arg(sort_by_catalog)::boolean THEN min(COALESCE(scoped.sort_order, cat.sort_order)) END NULLS LAST,
    CASE WHEN sqlc.arg(sort_by_catalog)::boolean THEN COALESCE(c.scope_category_id, c.category_id) END,
    category_name, COALESCE(c.scope_category_id, c.category_id)
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: CountAssetComponentCategories :one
SELECT COUNT(DISTINCT COALESCE(c.scope_category_id, c.category_id))
FROM components c
JOIN assets a ON a.asset_id = c.asset_id
LEFT JOIN catalog_scope_categories scoped ON scoped.scope_category_id = c.scope_category_id
LEFT JOIN categories cat ON cat.category_id = COALESCE(scoped.category_id, c.category_id)
WHERE a.asset_id = sqlc.arg(asset_id)
  AND COALESCE(c.scope_category_id, c.category_id) IS NOT NULL
  AND strpos(lower(COALESCE(cat.category_name, '')), lower(sqlc.arg(search_text)::text)) > 0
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
  ));
