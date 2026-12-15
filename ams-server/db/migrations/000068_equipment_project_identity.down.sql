CREATE OR REPLACE FUNCTION spin_up_asset_from_template(
    p_asset_id UUID,
    p_template_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_asset_row RECORD;
    v_template_row RECORD;
    v_existing_components INTEGER := 0;
    v_inserted_components INTEGER := 0;
BEGIN
    SELECT a.asset_id, a.template_id
    INTO v_asset_row
    FROM assets a
    WHERE a.asset_id = p_asset_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'asset % not found', p_asset_id;
    END IF;

    SELECT at.template_id
    INTO v_template_row
    FROM asset_templates at
    WHERE at.template_id = p_template_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'template % not found', p_template_id;
    END IF;

    IF v_asset_row.template_id IS DISTINCT FROM v_template_row.template_id THEN
        RAISE EXCEPTION 'asset % with template % not found', p_asset_id, p_template_id;
    END IF;

    SELECT COUNT(*)
    INTO v_existing_components
    FROM components c
    WHERE c.asset_id = p_asset_id;

    IF v_existing_components > 0 THEN
        RAISE EXCEPTION 'asset % already has components', p_asset_id;
    END IF;

    INSERT INTO components (
        display_id,
        asset_id,
        category_id,
        scope_category_id,
        template_component_id,
        name,
        serial_number,
        manufacturer,
        description,
        location,
        assigned_project,
        equipment_type,
        structure,
        model,
        class,
        class_code,
        safety_critical,
        created_at,
        updated_at
    )
    SELECT
        allocate_display_id('components.display_id', 'components'::REGCLASS),
        v_asset_row.asset_id,
        tc.category_id,
        tc.scope_category_id,
        tc.template_component_id,
        tc.name,
        tc.serial_number,
        tc.manufacturer,
        tc.description,
        tc.location,
        tc.assigned_project,
        tc.equipment_type,
        tc.structure,
        tc.model,
        tc.class,
        tc.class_code,
        tc.safety_critical,
        NOW(),
        NOW()
    FROM template_components tc
    JOIN catalog_scope_categories csc
      ON csc.scope_category_id = tc.scope_category_id
    JOIN catalog_scope_main_categories csmc
      ON csmc.scope_id = csc.scope_id
     AND csmc.main_category_id = csc.main_category_id
    WHERE tc.template_id = v_template_row.template_id
    ORDER BY
        csmc.sort_order ASC,
        csc.sort_order ASC,
        tc.position ASC,
        tc.template_component_id ASC;

    GET DIAGNOSTICS v_inserted_components = ROW_COUNT;

    INSERT INTO certificates (
        display_id,
        component_id,
        certificate_name,
        certificate_file,
        issuing_authority,
        status,
        test_id,
        imca_ref,
        imca_d018,
        maintenance_notes,
        template_component_test_id,
        created_at,
        updated_at
    )
    SELECT
        allocate_display_id('certificates.display_id', 'certificates'::REGCLASS),
        c.component_id,
        tt.test_name,
        '',
        '',
        'PENDING',
        tct.test_id,
        '',
        '',
        '',
        tct.template_component_test_id,
        NOW(),
        NOW()
    FROM template_component_tests tct
    JOIN template_components tc
      ON tc.template_component_id = tct.template_component_id
    JOIN catalog_scope_categories csc
      ON csc.scope_category_id = tc.scope_category_id
    JOIN catalog_scope_main_categories csmc
      ON csmc.scope_id = csc.scope_id
     AND csmc.main_category_id = csc.main_category_id
    JOIN test_types tt
      ON tt.test_id = tct.test_id
    JOIN components c
      ON c.template_component_id = tc.template_component_id
     AND c.asset_id = v_asset_row.asset_id
    WHERE tc.template_id = v_template_row.template_id
    ORDER BY
        csmc.sort_order ASC,
        csc.sort_order ASC,
        tc.position ASC,
        tct.position ASC,
        tct.template_component_test_id ASC;

    INSERT INTO certificate_competency_categories (
        certificate_id,
        competency_category_id
    )
    SELECT
        cert.certificate_id,
        tctcc.competency_category_id
    FROM certificates cert
    JOIN template_component_test_competency_categories tctcc
      ON tctcc.template_component_test_id = cert.template_component_test_id
    JOIN components c
      ON c.component_id = cert.component_id
    WHERE c.asset_id = v_asset_row.asset_id
      AND cert.template_component_test_id IS NOT NULL
    ON CONFLICT DO NOTHING;

    RETURN v_inserted_components;
END;
$$;

DROP TRIGGER guard_asset_deployment ON assets;
DROP TRIGGER guard_component_deployment ON components;
CREATE OR REPLACE FUNCTION guard_quarantined_deployment() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    parent_id UUID;
    target_component_id UUID;
BEGIN
    IF trim(NEW.assigned_project) = '' THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND lower(trim(NEW.assigned_project)) = lower(trim(OLD.assigned_project)) THEN
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'components' THEN
        parent_id := NEW.asset_id;
        target_component_id := NEW.component_id;
        -- Serialize component deployment with whole-asset and component tag changes.
        PERFORM 1 FROM assets WHERE asset_id = parent_id FOR UPDATE;
    ELSE
        parent_id := NEW.asset_id;
    END IF;

    IF EXISTS (
        SELECT 1 FROM maintenance_quarantines
        WHERE asset_id = parent_id AND released_at IS NULL
          AND (component_id IS NULL OR component_id = target_component_id)
    ) THEN
        RAISE EXCEPTION 'Quarantined equipment cannot be assigned to a new project'
            USING ERRCODE = '23514', CONSTRAINT = 'quarantined_deployment';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER guard_asset_deployment BEFORE UPDATE OF assigned_project ON assets
FOR EACH ROW EXECUTE FUNCTION guard_quarantined_deployment();
CREATE TRIGGER guard_component_deployment BEFORE INSERT OR UPDATE OF assigned_project ON components
FOR EACH ROW EXECUTE FUNCTION guard_quarantined_deployment();

DROP VIEW asset_register;
DROP FUNCTION project_assignment_label(uuid, text);
ALTER TABLE template_components DROP COLUMN assigned_project_id;
ALTER TABLE components DROP COLUMN assigned_project_id;
ALTER TABLE assets DROP COLUMN assigned_project_id;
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
