-- A classified machine can hold certificates for the entire machine as well as its parts.
ALTER TABLE components DROP CONSTRAINT components_kind_assignment_check;
ALTER TABLE components ADD CONSTRAINT components_kind_assignment_check CHECK (
    (component_kind = 'NORMAL' AND category_id IS NOT NULL AND scope_category_id IS NOT NULL
        AND single_asset_equipment_id IS NULL)
    OR (component_kind = 'SELF' AND category_id IS NULL AND scope_category_id IS NULL)
);

INSERT INTO components (display_id, asset_id, component_kind, name, description, location, assigned_project, safety_critical)
SELECT allocate_display_id('components.display_id', 'components'::regclass), a.asset_id,
       'SELF', a.name, a.description, a.location, a.assigned_project, 'NO'
FROM assets a JOIN showcase_equipment_assets sa USING (asset_id)
WHERE a.asset_kind = 'COMPONENTIZED'
ON CONFLICT (asset_id) WHERE component_kind = 'SELF' DO NOTHING;

CREATE VIEW asset_register AS
SELECT a.*, COALESCE(c.serial_number, '') AS serial_numbers,
       COALESCE(c.manufacturer, '') AS manufacturer, COALESCE(c.model, '') AS model,
       c.component_id AS equipment_component_id,
       CASE WHEN et.directory_only OR (et.equipment_type_id IS NULL AND a.template_id IS NOT NULL)
                 THEN 'DIVING_SYSTEMS'
            WHEN et.equipment_type_id IS NOT NULL THEN 'SHOWCASE'
            ELSE 'UNCLASSIFIED' END::text AS register_scope
FROM assets a
JOIN asset_equipment_classifications ac USING (asset_id)
LEFT JOIN equipment_types et ON et.equipment_type_id = ac.equipment_type_id
LEFT JOIN components c ON c.asset_id = a.asset_id AND c.component_kind = 'SELF';

ALTER TABLE certificates ADD COLUMN external_number text NOT NULL DEFAULT '';
