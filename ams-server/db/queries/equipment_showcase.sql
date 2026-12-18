-- name: ListEquipmentShowcaseTypes :many
SELECT et.equipment_type_id, et.equipment_type_name,
       et.cover_image_url AS photo
FROM equipment_types et
JOIN showcase_equipment_types st USING (equipment_type_id)
ORDER BY et.sort_order, et.created_at, et.equipment_type_id;

-- name: GetEquipmentShowcaseOverview :one
WITH scoped_assets AS (
    SELECT a.asset_id, a.status,
        EXISTS (
            SELECT 1 FROM maintenance_quarantines q
            WHERE q.asset_id = a.asset_id AND q.component_id IS NULL AND q.released_at IS NULL
        ) AS quarantined
    FROM assets a
    JOIN showcase_equipment_assets ac USING (asset_id)
    WHERE sqlc.arg(filter_type)::uuid = '00000000-0000-0000-0000-000000000000'
       OR ac.equipment_type_id = sqlc.arg(filter_type)
)
SELECT COUNT(*)::bigint AS total,
    COUNT(*) FILTER (WHERE status = 'ACTIVE' AND NOT quarantined)::bigint AS available,
    COUNT(*) FILTER (WHERE quarantined)::bigint AS quarantined,
    COUNT(*) FILTER (WHERE status = 'INACTIVE' AND NOT quarantined)::bigint AS inactive,
    COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1
        FROM components c JOIN certificates cert ON c.component_id = cert.component_id AND cert.archived_at IS NULL
        WHERE c.asset_id = scoped_assets.asset_id
          AND (cert.expiry_date AT TIME ZONE 'UTC')::date <= sqlc.arg(as_of)::text::date + 30
    ))::bigint AS certificate_attention
FROM scoped_assets;
