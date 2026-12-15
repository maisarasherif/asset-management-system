-- name: GetAllAssetsPaginated :many
SELECT
    asset_id,
    display_id,
    name,
    serial_numbers, manufacturer, model, system_class, equipment_component_id, register_scope,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    project_assignment_label(assigned_project_id, assigned_project)::text AS assigned_project,
    assigned_project_id,
    working_hours,
    working_hours_note,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) AS quarantined,
    template_id,
    created_at,
    updated_at
FROM asset_register assets
WHERE strpos(lower(concat_ws(' ', display_id, name, serial_numbers, description, location, project_assignment_label(assigned_project_id, assigned_project))), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_project)::text = '' OR lower(project_assignment_label(assigned_project_id, assigned_project)) = lower(sqlc.arg(filter_project)))
  AND (sqlc.arg(filter_scope)::text = '' OR register_scope = sqlc.arg(filter_scope))
  AND (sqlc.arg(filter_type)::uuid = '00000000-0000-0000-0000-000000000000' OR EXISTS (
      SELECT 1 FROM asset_equipment_classifications ac
      WHERE ac.asset_id = assets.asset_id AND ac.equipment_type_id = sqlc.arg(filter_type)
  ))
  AND (sqlc.arg(filter_status)::text = '' OR CASE WHEN sqlc.arg(filter_status) = 'QUARANTINED' THEN EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) ELSE lower(status) = lower(sqlc.arg(filter_status)) AND NOT EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) END)
ORDER BY created_at DESC, asset_id
LIMIT $1 OFFSET $2;

-- name: CountAssets :one
SELECT COUNT(*) FROM asset_register assets
WHERE strpos(lower(concat_ws(' ', display_id, name, serial_numbers, description, location, project_assignment_label(assigned_project_id, assigned_project))), lower(sqlc.arg(search_text)::text)) > 0
  AND (sqlc.arg(filter_project)::text = '' OR lower(project_assignment_label(assigned_project_id, assigned_project)) = lower(sqlc.arg(filter_project)))
  AND (sqlc.arg(filter_scope)::text = '' OR register_scope = sqlc.arg(filter_scope))
  AND (sqlc.arg(filter_type)::uuid = '00000000-0000-0000-0000-000000000000' OR EXISTS (
      SELECT 1 FROM asset_equipment_classifications ac
      WHERE ac.asset_id = assets.asset_id AND ac.equipment_type_id = sqlc.arg(filter_type)
  ))
  AND (sqlc.arg(filter_status)::text = '' OR CASE WHEN sqlc.arg(filter_status) = 'QUARANTINED' THEN EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) ELSE lower(status) = lower(sqlc.arg(filter_status)) AND NOT EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) END);

-- name: GetAssetByID :one
SELECT
    asset_id,
    display_id,
    name,
    serial_numbers, manufacturer, model, system_class, equipment_component_id, register_scope,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    project_assignment_label(assigned_project_id, assigned_project)::text AS assigned_project,
    assigned_project_id,
    working_hours,
    working_hours_note,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) AS quarantined,
    template_id,
    created_at,
    updated_at
FROM asset_register assets
WHERE assets.asset_id = $1
LIMIT 1;

-- name: CreateAsset :one
INSERT INTO assets (
    display_id,
    name,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    assigned_project,
    assigned_project_id,
    created_at,
    updated_at
)
VALUES (
    allocate_display_id('assets.display_id', 'assets'::REGCLASS),
    $1,
    $2,
    $3,
    $4,
    $5,
    sqlc.arg(asset_kind),
    sqlc.narg(equipment_type_id),
    $6,
    $7,
    sqlc.narg(assigned_project_id)::uuid,
    NOW(),
    NOW()
)
RETURNING
    asset_id,
    display_id,
    name,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    assigned_project,
    assigned_project_id,
    working_hours,
    working_hours_note,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) AS quarantined,
    template_id,
    created_at,
    updated_at;

-- name: CreateAssetFromTemplate :one
INSERT INTO assets (
    display_id,
    name,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    assigned_project,
    assigned_project_id,
    template_id,
    created_at,
    updated_at
)
VALUES (
    allocate_display_id('assets.display_id', 'assets'::REGCLASS),
    $1,
    $2,
    $3,
    $4,
    $5,
    'COMPONENTIZED',
    sqlc.narg(equipment_type_id),
    $6,
    $7,
    sqlc.narg(assigned_project_id)::uuid,
    sqlc.arg(template_id),
    NOW(),
    NOW()
)
RETURNING
    asset_id,
    display_id,
    name,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    assigned_project,
    assigned_project_id,
    working_hours,
    working_hours_note,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) AS quarantined,
    template_id,
    created_at,
    updated_at;

-- name: UpdateAsset :one
UPDATE assets
SET name = $1, photo = $2, datasheet = $3,
    description = $4,
    status = $5,
    location = $6,
    assigned_project = $7,
    assigned_project_id = sqlc.narg(assigned_project_id)::uuid,
    equipment_type_id = CASE WHEN sqlc.arg(update_equipment_type)::boolean THEN sqlc.narg(equipment_type_id) ELSE assets.equipment_type_id END,
    updated_at = NOW()
WHERE assets.asset_id = sqlc.arg(asset_id)
RETURNING
    asset_id,
    display_id,
    name,
    photo,
    datasheet,
    description,
status,
    asset_kind,
    equipment_type_id,
    location,
    assigned_project,
    assigned_project_id,
    working_hours,
    working_hours_note,
    EXISTS (SELECT 1 FROM maintenance_quarantines q WHERE q.asset_id = assets.asset_id AND q.component_id IS NULL AND q.released_at IS NULL) AS quarantined,
    template_id,
    created_at,
    updated_at;

-- name: DeleteAsset :execrows
DELETE FROM assets WHERE assets.asset_id = $1;

-- name: SaveEquipmentRecord :exec
WITH updated_system AS (
    UPDATE assets a
    SET system_serial_number = COALESCE(sqlc.narg(serial_numbers)::text, a.system_serial_number),
        system_manufacturer = COALESCE(sqlc.narg(manufacturer)::text, a.system_manufacturer),
        system_model = COALESCE(sqlc.narg(model)::text, a.system_model),
        system_class = COALESCE(sqlc.narg(system_class)::text, a.system_class)
    FROM asset_register r
    WHERE a.asset_id = sqlc.arg(asset_id) AND r.asset_id = a.asset_id
      AND r.register_scope = 'DIVING_SYSTEMS'
      AND (sqlc.narg(serial_numbers)::text IS NOT NULL OR sqlc.narg(manufacturer)::text IS NOT NULL
           OR sqlc.narg(model)::text IS NOT NULL OR sqlc.narg(system_class)::text IS NOT NULL)
    RETURNING a.asset_id
), updated AS (
    UPDATE components c
    SET name = a.name, description = a.description, location = a.location,
        assigned_project = project_assignment_label(a.assigned_project_id, a.assigned_project),
        assigned_project_id = a.assigned_project_id,
        serial_number = CASE WHEN EXISTS (SELECT 1 FROM updated_system) THEN c.serial_number
                             ELSE COALESCE(sqlc.narg(serial_numbers)::text, c.serial_number) END,
        manufacturer = CASE WHEN EXISTS (SELECT 1 FROM updated_system) THEN c.manufacturer
                            ELSE COALESCE(sqlc.narg(manufacturer)::text, c.manufacturer) END,
        model = CASE WHEN EXISTS (SELECT 1 FROM updated_system) THEN c.model
                     ELSE COALESCE(sqlc.narg(model)::text, c.model) END,
        updated_at = NOW()
    FROM assets a
    WHERE a.asset_id = sqlc.arg(asset_id) AND c.asset_id = a.asset_id AND c.component_kind = 'SELF'
    RETURNING c.asset_id
)
INSERT INTO components (display_id, asset_id, component_kind, name, description, location,
                        assigned_project, assigned_project_id, serial_number, manufacturer, model, safety_critical)
SELECT allocate_display_id('components.display_id', 'components'::regclass), a.asset_id,
       'SELF', a.name, a.description, a.location, project_assignment_label(a.assigned_project_id, a.assigned_project), a.assigned_project_id,
       COALESCE(sqlc.narg(serial_numbers)::text, ''), COALESCE(sqlc.narg(manufacturer)::text, ''),
       COALESCE(sqlc.narg(model)::text, ''), 'NO'
FROM assets a JOIN showcase_equipment_assets sa USING (asset_id)
WHERE a.asset_id = sqlc.arg(asset_id)
  AND NOT EXISTS (SELECT 1 FROM updated);
