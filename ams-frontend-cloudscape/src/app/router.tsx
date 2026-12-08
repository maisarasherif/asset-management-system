import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import { RouteErrorPage } from "../components/shared/RouteErrorPage";
import { trainingMatrixPrototypePath } from "../features/hr-admin/training-matrix-prototype/path";
import { trainingMatrixPath } from "../features/hr-admin/training-matrix/path";
import { MaintenanceAccess } from "../features/maintenance/shared";
import { LoginPage } from "../features/auth/LoginPage";
import {
  AccountPage,
  AdministrationPage,
  AppChrome,
  AssetFormPage,
  WorkOrdersPage,
  WorkOrderDetailPage,
  RoutinePlansPage,
  QuarantineZonePage,
  SparePartsPage,
  PartsUsagePage,
  AssetWorkspacePage,
  AssetsDirectoryPage,
  CatalogPage,
  CertificateDetailPage,
  CertificateFormPage,
  ClientAccessPage,
  ClientAssetViewPage,
  ClientAssetsPage,
  ComponentFormPage,
  DashboardPage,
  ForgotPasswordPage,
  GuestOnly,
  HRAdminNotificationConfigPage,
  HRAdminCompaniesPage,
  HRAdminOverviewPage,
  HRAdminPersonsPage,
  HRAdminRecordTypesPage,
  HRAdminRecordsPage,
  HRAdminReminderPolicyPage,
  HRAdminSchedulerPage,
  HRTrainingMatrixPage,
  HRAdminVehiclesPage,
  RequireHRAdminAdmin,
  RequireAdmin,
  RequireAuth,
  RequireProductAccess,
  RequireSuperAdmin,
  RouteSuspense,
  ResetPasswordPage,
  SchedulerManagementPage,
  TemplateConfigurePage,
  TemplateCreatePage,
  TemplateDetailPage,
  TemplatesPage,
} from "./route-components";

const TrainingMatrixPrototype = import.meta.env.DEV
  ? lazy(() => import("../features/hr-admin/training-matrix-prototype/TrainingMatrixPrototype"))
  : null;
export const router = createBrowserRouter([
  ...(TrainingMatrixPrototype ? [{
    path: trainingMatrixPrototypePath,
    errorElement: <RouteErrorPage />,
    element: <RouteSuspense><TrainingMatrixPrototype /></RouteSuspense>,
  }] : []),
  {
    path: "/login",
    errorElement: <RouteErrorPage />,
    element: (
      <GuestOnly>
        <RouteSuspense>
          <LoginPage />
        </RouteSuspense>
      </GuestOnly>
    ),
  },
  {
    path: "/forgot-password",
    errorElement: <RouteErrorPage />,
    element: (
      <GuestOnly>
        <RouteSuspense>
          <ForgotPasswordPage />
        </RouteSuspense>
      </GuestOnly>
    ),
  },
  {
    path: "/reset-password",
    errorElement: <RouteErrorPage />,
    element: (
      <GuestOnly>
        <RouteSuspense>
          <ResetPasswordPage />
        </RouteSuspense>
      </GuestOnly>
    ),
  },
  {
    path: "/",
    errorElement: <RouteErrorPage />,
    element: (
      <RequireAuth>
        <RouteSuspense>
          <AppChrome />
        </RouteSuspense>
      </RequireAuth>
    ),
    children: [
      {
        index: true,
        element: <Navigate replace to="/dashboard" />,
      },
      {
        path: "client/assets",
        element: (
          <RouteSuspense>
            <ClientAssetsPage />
          </RouteSuspense>
        ),
      },
      {
        path: "client/assets/:assetId",
        element: (
          <RouteSuspense>
            <ClientAssetViewPage />
          </RouteSuspense>
        ),
      },
      {
        path: "dashboard",
        element: (
          <RouteSuspense>
            <DashboardPage />
          </RouteSuspense>
        ),
      },
      {
        path: "assets",
        element: (
          <RouteSuspense>
            <AssetsDirectoryPage />
          </RouteSuspense>
        ),
      },
      {
        path: "assets/new",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <AssetFormPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "assets/:assetId",
        element: (
          <RouteSuspense>
            <AssetWorkspacePage />
          </RouteSuspense>
        ),
      },
      {
        path: "work-orders",
        element: <MaintenanceAccess />,
        children: [
          { index: true, element: <RouteSuspense><WorkOrdersPage /></RouteSuspense> },
          { path: ":orderId", element: <RouteSuspense><WorkOrderDetailPage /></RouteSuspense> },
        ],
      },
      {
        path: "maintenance",
        element: <MaintenanceAccess />,
        children: [
          { index: true, element: <RouteSuspense><WorkOrdersPage /></RouteSuspense> },
          { path: "work-orders/:orderId", element: <RouteSuspense><WorkOrderDetailPage /></RouteSuspense> },
          { path: "plans", element: <RouteSuspense><RoutinePlansPage /></RouteSuspense> },
          { path: "quarantine", element: <RouteSuspense><QuarantineZonePage /></RouteSuspense> },
          { path: "inventory", element: <RouteSuspense><SparePartsPage /></RouteSuspense> },
          { path: "usage", element: <RouteSuspense><PartsUsagePage /></RouteSuspense> },
        ],
      },
      {
        path: "assets/:assetId/edit",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <AssetFormPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "assets/:assetId/components/new",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <ComponentFormPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "assets/:assetId/components/:componentId/edit",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <ComponentFormPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "assets/:assetId/components/:componentId/certificates/new",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <CertificateFormPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "assets/:assetId/components/:componentId/certificates/:certificateId",
        element: (
          <RouteSuspense>
            <CertificateDetailPage />
          </RouteSuspense>
        ),
      },
      {
        path: "assets/:assetId/components/:componentId/certificates/:certificateId/edit",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <CertificateFormPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "templates",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <TemplatesPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "templates/new",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <TemplateCreatePage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "templates/:templateId",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <TemplateDetailPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "templates/:templateId/configure",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <TemplateConfigurePage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "catalog",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <CatalogPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "administration",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <AdministrationPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "client-access",
        element: (
          <RequireAdmin>
            <RouteSuspense>
              <ClientAccessPage />
            </RouteSuspense>
          </RequireAdmin>
        ),
      },
      {
        path: "scheduler",
        element: (
          <RequireSuperAdmin>
            <RouteSuspense>
              <SchedulerManagementPage />
            </RouteSuspense>
          </RequireSuperAdmin>
        ),
      },
      {
        path: "hr-admin",
        element: (
          <RequireProductAccess>
            <RouteSuspense>
              <HRAdminOverviewPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: "hr-admin/persons",
        element: (
          <RequireProductAccess>
            <RouteSuspense>
              <HRAdminPersonsPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: trainingMatrixPath,
        element: (
          <RequireProductAccess roles={["ADMIN", "USER"]}>
            <RouteSuspense>
              <HRTrainingMatrixPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: "hr-admin/vehicles",
        element: (
          <RequireProductAccess>
            <RouteSuspense>
              <HRAdminVehiclesPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: "hr-admin/companies",
        element: (
          <RequireProductAccess>
            <RouteSuspense>
              <HRAdminCompaniesPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: "hr-admin/records",
        element: (
          <RequireProductAccess>
            <RouteSuspense>
              <HRAdminRecordsPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: "hr-admin/record-types",
        element: (
          <RequireHRAdminAdmin>
            <RouteSuspense>
              <HRAdminRecordTypesPage />
            </RouteSuspense>
          </RequireHRAdminAdmin>
        ),
      },
      {
        path: "hr-admin/reminder-policy",
        element: (
          <RequireHRAdminAdmin>
            <RouteSuspense>
              <HRAdminReminderPolicyPage />
            </RouteSuspense>
          </RequireHRAdminAdmin>
        ),
      },
      {
        path: "hr-admin/notification-config",
        element: (
          <RequireHRAdminAdmin>
            <RouteSuspense>
              <HRAdminNotificationConfigPage />
            </RouteSuspense>
          </RequireHRAdminAdmin>
        ),
      },
      {
        path: "hr-admin/scheduler",
        element: (
          <RequireHRAdminAdmin>
            <RouteSuspense>
              <HRAdminSchedulerPage />
            </RouteSuspense>
          </RequireHRAdminAdmin>
        ),
      },
      {
        path: "hr-admin/:section",
        element: (
          <RequireProductAccess>
            <RouteSuspense>
              <HRAdminOverviewPage />
            </RouteSuspense>
          </RequireProductAccess>
        ),
      },
      {
        path: "account",
        element: (
          <RouteSuspense>
            <AccountPage />
          </RouteSuspense>
        ),
      },
    ],
  },
]);
