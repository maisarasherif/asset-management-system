DROP VIEW showcase_equipment_assets;
DROP VIEW showcase_equipment_types;

-- Retain the catalog type and any asset assignments made after the migration.
ALTER TABLE equipment_types DROP COLUMN directory_only;
