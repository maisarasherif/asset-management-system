
-- Disposable database at migration 000056.
INSERT INTO assets (asset_id, display_id, name, status, working_hours, working_hours_note,
    maintenance_interval_hours, next_maintenance_due_hours, maintenance_required_at)
VALUES
    ('ea000000-0000-4000-8000-000000000001', '9001', 'Due service fixture', 'MAINTENANCE', 110, 'Meter at cutover', 100, 105, '2026-01-01T00:00:00Z'),
    ('ea000000-0000-4000-8000-000000000002', '9002', 'Manual hold fixture', 'MAINTENANCE', 23, '', 0, 0, NULL),
    ('ea000000-0000-4000-8000-000000000003', '9003', 'Future service fixture', 'ACTIVE', 40, '', 100, 170, NULL);

INSERT INTO asset_maintenance_events (maintenance_event_id, display_id, asset_id, due_at_hours, triggered_at_hours,
    previous_asset_status, status, completion_notes)
VALUES
    ('eb000000-0000-4000-8000-000000000001', '9001', 'ea000000-0000-4000-8000-000000000001', 105, 110, 'INACTIVE', 'REQUIRED', ''),
    ('eb000000-0000-4000-8000-000000000002', '9002', 'ea000000-0000-4000-8000-000000000001', 5, 5, 'ACTIVE', 'COMPLETED', 'Test event'),
    ('eb000000-0000-4000-8000-000000000003', '9003', 'ea000000-0000-4000-8000-000000000003', 100, 100, 'ACTIVE', 'CANCELLED', '');

INSERT INTO notification_deliveries (source_type, source_id, channel, idempotency_key)
VALUES
    ('routine_maintenance', 'eb000000-0000-4000-8000-000000000001', 'EMAIL', 'upgrade-test-maintenance'),
    ('certificate_expiry', 'eb000000-0000-4000-8000-000000000001', 'EMAIL', 'upgrade-test-certificate'),
    ('hr_admin_compliance_expiry', 'eb000000-0000-4000-8000-000000000001', 'CLICKUP', 'upgrade-test-hr');

-- Queue rows share worker kinds. Use the payload columns the cleanup migration reads.
CREATE TABLE river_job (id BIGINT PRIMARY KEY, kind TEXT NOT NULL, args JSONB NOT NULL);
INSERT INTO river_job VALUES
    (1, 'notification_email', '{"source_type":"routine_maintenance","source_id":"eb000000-0000-4000-8000-000000000001"}'),
    (2, 'notification_email', '{"source_type":"certificate_expiry","source_id":"eb000000-0000-4000-8000-000000000001"}'),
    (3, 'notification_clickup', '{"source_type":"hr_admin_compliance_expiry","source_id":"eb000000-0000-4000-8000-000000000001"}');

INSERT INTO main_categories (main_category_id, display_id, main_category_name, sort_order)
VALUES ('ed000000-0000-4000-8000-000000000001', '9901', 'Upgrade inspection', 9901);
INSERT INTO categories (category_id, display_id, main_category_id, category_name, sort_order)
VALUES ('ed000000-0000-4000-8000-000000000002', '9901', 'ed000000-0000-4000-8000-000000000001', 'Upgrade component type', 9901);
INSERT INTO test_types (test_id, display_id, test_name, validity_duration)
VALUES ('ed000000-0000-4000-8000-000000000003', '9901', 'Upgrade inspection test', 12);
INSERT INTO catalog_scopes (scope_id, display_id, scope_name)
VALUES ('ed000000-0000-4000-8000-000000000007', '9901', 'Archive upgrade scope');
INSERT INTO catalog_scope_main_categories (display_id, scope_id, main_category_id, sort_order)
VALUES ('9901', 'ed000000-0000-4000-8000-000000000007', 'ed000000-0000-4000-8000-000000000001', 9901);
INSERT INTO catalog_scope_categories (scope_category_id, display_id, scope_id, main_category_id, category_id, sort_order)
VALUES ('ed000000-0000-4000-8000-000000000008', '9901', 'ed000000-0000-4000-8000-000000000007',
        'ed000000-0000-4000-8000-000000000001', 'ed000000-0000-4000-8000-000000000002', 9901);
INSERT INTO components (component_id, display_id, asset_id, category_id, scope_category_id, name, safety_critical)
VALUES ('ed000000-0000-4000-8000-000000000004', '9901', 'ea000000-0000-4000-8000-000000000003',
        'ed000000-0000-4000-8000-000000000002', 'ed000000-0000-4000-8000-000000000008', 'Original upgrade component', 'NO');
INSERT INTO certificates (certificate_id, display_id, component_id, certificate_name, issue_date, expiry_date, status, test_id)
VALUES ('ed000000-0000-4000-8000-000000000005', '9901', 'ed000000-0000-4000-8000-000000000004',
        'Archive upgrade certificate', now() - interval '1 day', now() + interval '5 days', 'EXPIRING_SOON',
        'ed000000-0000-4000-8000-000000000003');
