CREATE VIEW client_visible_assets AS
SELECT upa.user_id, p.project_name, a.asset_id, a.display_id, a.name, a.photo, a.datasheet,
       a.description, a.status, a.asset_kind, a.location, a.working_hours, a.working_hours_note,
       a.template_id, a.created_at, a.updated_at
FROM user_project_access upa
JOIN ams_accounts u ON u.user_id = upa.user_id
JOIN projects p ON p.project_id = upa.project_id
JOIN assets a ON a.assigned_project_id = p.project_id
WHERE upa.status = 'ACTIVE'
  AND u.status = 'ACTIVE'
  AND u.product_status = 'ACTIVE'
  AND u.role = 'CLIENT'
  AND p.status = 'ACTIVE';
