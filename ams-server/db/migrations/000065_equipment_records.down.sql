DROP VIEW asset_register;
-- Preserve machine-level identifiers and certificates when rolling back the application.
-- Only restore the stricter constraint when there are no machine-level records to orphan.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM components WHERE component_kind = 'SELF' AND single_asset_equipment_id IS NULL) THEN
        ALTER TABLE components DROP CONSTRAINT components_kind_assignment_check;
        ALTER TABLE components ADD CONSTRAINT components_kind_assignment_check CHECK (
            (component_kind = 'NORMAL' AND category_id IS NOT NULL AND scope_category_id IS NOT NULL
                AND single_asset_equipment_id IS NULL)
            OR (component_kind = 'SELF' AND category_id IS NULL AND scope_category_id IS NULL
                AND single_asset_equipment_id IS NOT NULL)
        );
    END IF;
END $$;

ALTER TABLE certificates DROP COLUMN external_number;
