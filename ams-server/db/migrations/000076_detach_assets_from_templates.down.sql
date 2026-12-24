BEGIN;

DROP FUNCTION spin_up_asset_from_template(uuid, uuid);
ALTER FUNCTION copy_asset_template_configuration(uuid, uuid) RENAME TO spin_up_asset_from_template;
DROP TABLE asset_certificate_template_positions;
DROP TABLE asset_component_template_positions;

-- Templates may have been deleted after detachment. Retain those historical
-- IDs and enforce the old links for new writes on the downgraded schema.
ALTER TABLE assets ADD CONSTRAINT assets_template_uuid_fkey
    FOREIGN KEY (template_id) REFERENCES asset_templates(template_id) ON DELETE SET NULL NOT VALID;
ALTER TABLE components ADD CONSTRAINT components_template_component_uuid_fkey
    FOREIGN KEY (template_component_id) REFERENCES template_components(template_component_id) ON DELETE SET NULL NOT VALID;
ALTER TABLE certificates ADD CONSTRAINT certificates_template_component_test_uuid_fkey
    FOREIGN KEY (template_component_test_id) REFERENCES template_component_tests(template_component_test_id) ON DELETE SET NULL NOT VALID;

COMMIT;
