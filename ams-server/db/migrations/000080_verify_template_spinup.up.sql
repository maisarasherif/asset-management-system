CREATE OR REPLACE FUNCTION spin_up_asset_from_template(p_asset_id uuid, p_template_id uuid)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    inserted_components integer;
    missing_component text;
    missing_test text;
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

    -- Read stored membership independently of catalog display joins.
    SELECT tc.display_id INTO missing_component
    FROM template_components tc
    WHERE tc.template_id = p_template_id
      AND NOT EXISTS (
          SELECT 1
          FROM components c
          JOIN asset_component_template_positions pos USING (component_id)
          WHERE c.asset_id = p_asset_id AND c.template_component_id = tc.template_component_id
            AND pos.position = tc.position
      )
    ORDER BY tc.position, tc.template_component_id
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Could not copy template component %. Review its catalog placement before creating equipment.', missing_component
            USING ERRCODE = '23514', CONSTRAINT = 'template_spinup_incomplete';
    END IF;

    SELECT tct.display_id INTO missing_test
    FROM template_component_tests tct
    JOIN template_components tc USING (template_component_id)
    WHERE tc.template_id = p_template_id
      AND NOT EXISTS (
          SELECT 1
          FROM components c
          JOIN certificates cert USING (component_id)
          JOIN asset_certificate_template_positions pos USING (certificate_id)
          WHERE c.asset_id = p_asset_id AND c.template_component_id = tc.template_component_id
            AND cert.template_component_test_id = tct.template_component_test_id
            AND cert.test_id = tct.test_id AND pos.position = tct.position
      )
    ORDER BY tc.position, tct.position, tct.template_component_test_id
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Could not copy template test %. Review the template before creating equipment.', missing_test
            USING ERRCODE = '23514', CONSTRAINT = 'template_spinup_incomplete';
    END IF;

    RETURN inserted_components;
END;
$$;
