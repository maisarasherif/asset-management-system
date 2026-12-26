# Protect equipment classification and verify whole-equipment identity

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Decide how project assignments survive renames and name reuse](./02-project-identity.md)

## Question

How should the asset, protected SELF component and equipment type relate after edits, deletion attempts and maintenance selection?

Current [PUT](../../../ams-server/controllers/assetController.go#L507) and [PATCH](../../../ams-server/controllers/assetController.go#L665) both call saveEquipmentRecord. [Its SQL](../../../ams-server/db/queries/assets.sql#L211) now copies name, description, location and project. What regression evidence would establish coverage for new edits? Check both standalone and classified componentized equipment. If a referenced type disappears, a templated asset can [fall into Diving Systems](../../../ams-server/db/migrations/000067_diving_system_details.up.sql#L16) and another can become unclassified. Which transitions need explicit action?

**Proposed phase 1 regression check**

Rename, relocate and reassign through PUT and PATCH. Compare current asset, component, certificate and client displays while preserving issued snapshots. Try deleting an in-use type and selecting SELF in maintenance. Verify both real component and whole-equipment choices.

**Planning references**

- [Editing standalone equipment leaves its certificate identity behind](../../../docs/audits/bug-audit.md#L212) · Medium (A3)
- [Deleting an equipment type silently clears componentized classifications](../../../docs/audits/bug-audit.md#L230) · Medium (A4)
- [Maintenance picker shows an internal SELF component as a separate target](../../../docs/audits/bug-audit.md#L634) · Low (W6)

## Comments

### 13 December 2026 · Resolution

The owner confirmed that an equipment type cannot be deleted while equipment still references it. The whole-equipment certificate record stays visible as a separate picker choice. Selecting it applies the work to the whole machine.

#### Classification and equipment identity

- Block type deletion for references from both standalone and componentized equipment, including retained archived records. Show how many records use the type and preserve their classifications. Reclassification uses an explicit, supported action. Enforce the delete restriction in PostgreSQL so an assignment racing deletion cannot clear the classification. A rejected delete must leave equipment in its existing register and showcase filters. [Delete handler](../../../ams-server/controllers/equipmentTypeController.go#L254), [standalone reference](../../../ams-server/db/migrations/000029_single_asset_equipment.up.sql#L25), [componentized reference](../../../ams-server/db/migrations/000062_asset_equipment_type.up.sql#L2)
- Verify the synchronization already present in the asset PUT and PATCH paths before proposing additional code for it. Rename, relocate and change the project for both equipment kinds. Verify that the existing whole-equipment certificate record keeps its identity and shows the current equipment details. Check staff, client and certificate views while preserving issued snapshots. Record any regression gap and leave retrospective repair outside this effort. [PUT synchronization](../../../ams-server/controllers/assetController.go#L507), [PATCH synchronization](../../../ams-server/controllers/assetController.go#L665), [equipment record update](../../../ams-server/db/queries/assets.sql#L211)

#### Maintenance selection

- Use the documented component filter for real parts. Include the whole-equipment certificate record deliberately when it exists, label it separately and explain that the work applies to the whole machine. Apply the same behavior when creating a plan, work order or hold. Validate that a submitted component belongs to the selected asset. Keep the existing API normalization for older clients that submit the protected component ID. Both whole-machine choices resolve to the same target for scheduling and quarantine. Selecting a real part continues to target that part. [Current picker](../../../ams-frontend-cloudscape/src/features/maintenance/shared.tsx#L92), [component filter](../../../ams-server/controllers/componentController.go#L100), [target normalization](../../../ams-server/maintenance/work_orders.go#L45)

#### Rollout and regression evidence

1. Install the type deletion restriction before enabling the updated catalog message. Keep its database guarantee during fallback, even if an older UI can only show a generic error. Retain the older maintenance payload contract and update the picker to distinguish the displayed choice from the saved target.
2. In Go and PostgreSQL, cover type deletion for each equipment kind, unused types and a concurrent assignment. Verify PUT and PATCH synchronization, inspection and issuance identity, and the same maintenance target for both whole-machine choices. Confirm that reporting the same fault through either choice does not create a duplicate hold and that real-part holds remain scoped. [Equipment integration suite](../../../ams-server/equipment_showcase_integration_test.go), [maintenance integration suite](../../../ams-server/maintenance_integration_test.go)
3. In Newman and Playwright, verify the in-use conflict and unchanged classification, both whole-machine labels and a real part. Extend the [showcase API suite](../../../tests/regression/api/equipment-showcase.postman_collection.json), [showcase browser suite](../../../tests/regression/e2e/equipment-showcase.spec.ts) and [maintenance browser suite](../../../tests/regression/e2e/routine-maintenance.spec.ts).

#### Effect on other decisions

The [project assignment decision](./02-project-identity.md) defines the project's permanent identity. The [archive decision](./04-inspection-history.md) preserves issued evidence and historical equipment associations. The [quarantine reporting decision](./10-maintenance-writes.md) still keeps one open hold per target and preserves every report.
