ALTER TABLE assets
    ADD COLUMN equipment_type_id uuid REFERENCES equipment_types(equipment_type_id) ON DELETE SET NULL,
    ADD CONSTRAINT assets_componentized_equipment_type_check
        CHECK (equipment_type_id IS NULL OR asset_kind = 'COMPONENTIZED');

CREATE INDEX assets_equipment_type_id_idx ON assets (equipment_type_id) WHERE equipment_type_id IS NOT NULL;

CREATE VIEW asset_equipment_classifications AS
SELECT a.asset_id, COALESCE(a.equipment_type_id, sae.equipment_type_id) AS equipment_type_id
FROM assets a
LEFT JOIN single_asset_equipment sae ON sae.asset_id = a.asset_id;
