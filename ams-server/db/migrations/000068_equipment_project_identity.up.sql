-- Keep legacy text for review; permission checks use only the stored project ID.
ALTER TABLE assets ADD COLUMN assigned_project_id uuid REFERENCES projects(project_id) ON DELETE RESTRICT;
ALTER TABLE components ADD COLUMN assigned_project_id uuid REFERENCES projects(project_id) ON DELETE RESTRICT;
ALTER TABLE template_components ADD COLUMN assigned_project_id uuid REFERENCES projects(project_id) ON DELETE RESTRICT;

CREATE INDEX assets_assigned_project_id_idx ON assets(assigned_project_id);
CREATE INDEX components_assigned_project_id_idx ON components(assigned_project_id);
CREATE INDEX template_components_assigned_project_id_idx ON template_components(assigned_project_id);

-- A project created after a record cannot establish its original assignment.
-- Leave those and unmatched names for staff review, including pre-project records.
UPDATE assets a SET assigned_project_id = p.project_id
FROM projects p
WHERE a.assigned_project_id IS NULL AND a.assigned_project ~ '[^[:space:]]'
  AND lower(btrim(a.assigned_project)) = lower(btrim(p.project_name))
  AND p.created_at <= a.created_at;

UPDATE components c SET assigned_project_id = p.project_id
FROM projects p
WHERE c.component_kind <> 'SELF' AND c.assigned_project_id IS NULL AND c.assigned_project ~ '[^[:space:]]'
  AND lower(btrim(c.assigned_project)) = lower(btrim(p.project_name))
  AND p.created_at <= c.created_at;

UPDATE components c
SET assigned_project_id = a.assigned_project_id
FROM assets a WHERE c.asset_id = a.asset_id AND c.component_kind = 'SELF'
  AND c.assigned_project_id IS DISTINCT FROM a.assigned_project_id;

UPDATE template_components tc SET assigned_project_id = p.project_id
FROM projects p
WHERE tc.assigned_project_id IS NULL AND tc.assigned_project ~ '[^[:space:]]'
  AND lower(btrim(tc.assigned_project)) = lower(btrim(p.project_name))
  AND p.created_at <= tc.created_at;

CREATE FUNCTION project_assignment_label(project uuid, legacy_label text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT p.project_name FROM projects p WHERE p.project_id = project), legacy_label)
$$;

DROP VIEW asset_register;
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

DROP TRIGGER guard_asset_deployment ON assets;
DROP TRIGGER guard_component_deployment ON components;
CREATE OR REPLACE FUNCTION guard_quarantined_deployment() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    parent_id UUID;
    target_component_id UUID;
BEGIN
    IF NEW.assigned_project_id IS NULL AND trim(NEW.assigned_project) = '' THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.assigned_project_id IS NOT DISTINCT FROM OLD.assigned_project_id
       AND (NEW.assigned_project_id IS NOT NULL OR NEW.assigned_project IS NOT DISTINCT FROM OLD.assigned_project) THEN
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

CREATE TRIGGER guard_asset_deployment BEFORE UPDATE OF assigned_project, assigned_project_id ON assets
FOR EACH ROW EXECUTE FUNCTION guard_quarantined_deployment();
CREATE TRIGGER guard_component_deployment BEFORE INSERT OR UPDATE OF assigned_project, assigned_project_id ON components
FOR EACH ROW EXECUTE FUNCTION guard_quarantined_deployment();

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
        assigned_project_id,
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
        CASE WHEN tc.assigned_project_id IS NULL THEN '' ELSE project_assignment_label(tc.assigned_project_id, tc.assigned_project) END,
        tc.assigned_project_id,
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
