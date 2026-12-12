ALTER TABLE equipment_types ADD COLUMN directory_only boolean NOT NULL DEFAULT false;

UPDATE equipment_types
SET directory_only = true
WHERE lower(btrim(equipment_type_name)) = 'diving systems';

INSERT INTO equipment_types (display_id, sort_order, equipment_type_name, description, directory_only)
SELECT allocate_display_id('equipment_types.display_id', 'equipment_types'::REGCLASS),
       GREATEST(COALESCE((SELECT MAX(sort_order) FROM equipment_types), 0), 999) + 1,
       'Diving Systems', 'Complete dive spreads and diving systems', true
WHERE NOT EXISTS (SELECT 1 FROM equipment_types WHERE directory_only);

CREATE VIEW showcase_equipment_types AS
SELECT equipment_type_id
FROM equipment_types
WHERE NOT directory_only;

CREATE VIEW showcase_equipment_assets AS
SELECT ac.asset_id, ac.equipment_type_id
FROM asset_equipment_classifications ac
JOIN showcase_equipment_types st USING (equipment_type_id);
