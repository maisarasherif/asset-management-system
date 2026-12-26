ALTER TABLE assets DROP CONSTRAINT assets_equipment_type_id_fkey,
    ADD CONSTRAINT assets_equipment_type_id_fkey FOREIGN KEY (equipment_type_id) REFERENCES equipment_types(equipment_type_id) ON DELETE SET NULL;
