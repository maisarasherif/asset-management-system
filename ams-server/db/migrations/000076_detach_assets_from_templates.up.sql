BEGIN;

-- Keep the original IDs as provenance without allowing template deletes to
-- change existing assets, components or certificates.
ALTER TABLE assets DROP CONSTRAINT assets_template_uuid_fkey;
ALTER TABLE components DROP CONSTRAINT components_template_component_uuid_fkey;
ALTER TABLE certificates DROP CONSTRAINT certificates_template_component_test_uuid_fkey;

CREATE TABLE asset_component_template_positions (
    component_id uuid PRIMARY KEY REFERENCES components(component_id) ON DELETE CASCADE,
    position integer NOT NULL
);

CREATE TABLE asset_certificate_template_positions (
    certificate_id uuid PRIMARY KEY REFERENCES certificates(certificate_id) ON DELETE CASCADE,
    position integer NOT NULL
);

-- Copy the positions without touching certificate rows or their renewal versions.
INSERT INTO asset_component_template_positions (component_id, position)
SELECT c.component_id, tc.position
FROM components c
JOIN template_components tc ON tc.template_component_id = c.template_component_id;

INSERT INTO asset_certificate_template_positions (certificate_id, position)
SELECT cert.certificate_id, tct.position
FROM certificates cert
JOIN template_component_tests tct ON tct.template_component_test_id = cert.template_component_test_id;

ALTER FUNCTION spin_up_asset_from_template(uuid, uuid) RENAME TO copy_asset_template_configuration;

CREATE OR REPLACE FUNCTION spin_up_asset_from_template(p_asset_id uuid, p_template_id uuid)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    inserted_components integer;
BEGIN
    inserted_components := copy_asset_template_configuration(p_asset_id, p_template_id);

    INSERT INTO asset_component_template_positions (component_id, position)
    SELECT c.component_id, tc.position
    FROM components c
    JOIN template_components tc ON tc.template_component_id = c.template_component_id
    WHERE c.asset_id = p_asset_id;

    INSERT INTO asset_certificate_template_positions (certificate_id, position)
    SELECT cert.certificate_id, tct.position
    FROM certificates cert
    JOIN components c ON c.component_id = cert.component_id
    JOIN template_component_tests tct ON tct.template_component_test_id = cert.template_component_test_id
    WHERE c.asset_id = p_asset_id;

    RETURN inserted_components;
END;
$$;

COMMIT;
