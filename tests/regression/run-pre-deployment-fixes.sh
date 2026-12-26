#!/usr/bin/env bash
# Focused pre-deployment audit checks. TestPredeploymentUpgrade77And78
# exercises both migrations with populated tables in the disposable database.
set -euo pipefail
cd "$(dirname "$0")/../.."

export RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1
export GO_TEST_RUN='Test(Predeployment|ProjectIdentity|MaintenanceInventory|MaintenanceComponent|HRAdmin|HRTrainingMatrix|CatalogScope|TemplateConfiguration|CertificateDubai|ComputeCertificateStatus|GeneratedRenewalSignerEligibility|SingleAssetEquipment|AssetWorkspaceCatalog|ScanResult|SchedulerRoutes|CertificateNotification|AMSOverview|NotificationDeliveries)'
collections=(
  tests/regression/api/admin-surface-regression.postman_collection.json
  tests/regression/api/client-asset-certificates.postman_collection.json
  tests/regression/api/hr-admin-product.postman_collection.json
  tests/regression/api/system-api-smoke.postman_collection.json
  tests/regression/api/single-asset-equipment.postman_collection.json
  tests/regression/api/template-catalog.postman_collection.json
  tests/regression/api/spare-parts-inventory.postman_collection.json
)
specs=(
  ../tests/regression/e2e/client-asset-certificates.spec.ts
  ../tests/regression/e2e/hr-admin-product.spec.ts
  ../tests/regression/e2e/template-catalog.spec.ts
  ../tests/regression/e2e/scheduler-management.spec.ts
  ../tests/regression/e2e/spare-parts-inventory.spec.ts
  '--grep=staff.can.save|client.can.view|scheduler.audit|admin.completes.the.HR|HR.writer.renews|sets.worksite.stock|admin.can.create.catalog|workspace.groups|stale.directory.renewal|month.end'
)
export NEWMAN_COLLECTIONS="${collections[*]}"
export E2E_SPECS="${specs[*]}"
exec bash tests/regression/run-vps-isolated-tests.sh
