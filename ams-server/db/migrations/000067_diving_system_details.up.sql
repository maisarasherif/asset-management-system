DROP VIEW asset_register;
ALTER TABLE assets
    ADD COLUMN system_manufacturer text NOT NULL DEFAULT '',
    ADD COLUMN system_model text NOT NULL DEFAULT '',
    ADD COLUMN system_class text NOT NULL DEFAULT '';

CREATE VIEW asset_register AS
SELECT a.*, CASE WHEN et.directory_only OR (et.equipment_type_id IS NULL AND a.template_id IS NOT NULL)
                 THEN a.system_serial_number
                 ELSE COALESCE(c.serial_number, '') END AS serial_numbers,
       CASE WHEN et.directory_only OR (et.equipment_type_id IS NULL AND a.template_id IS NOT NULL)
                 THEN a.system_manufacturer ELSE COALESCE(c.manufacturer, '') END AS manufacturer,
       CASE WHEN et.directory_only OR (et.equipment_type_id IS NULL AND a.template_id IS NOT NULL)
                 THEN a.system_model ELSE COALESCE(c.model, '') END AS model,
       c.component_id AS equipment_component_id,
       CASE WHEN et.directory_only OR (et.equipment_type_id IS NULL AND a.template_id IS NOT NULL)
                 THEN 'DIVING_SYSTEMS'
            WHEN et.equipment_type_id IS NOT NULL THEN 'SHOWCASE'
            ELSE 'UNCLASSIFIED' END::text AS register_scope
FROM assets a
JOIN asset_equipment_classifications ac USING (asset_id)
LEFT JOIN equipment_types et ON et.equipment_type_id = ac.equipment_type_id
LEFT JOIN components c ON c.asset_id = a.asset_id AND c.component_kind = 'SELF';
