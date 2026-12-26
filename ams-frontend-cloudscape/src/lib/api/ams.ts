import type {
  ClientCertificate,
  ClientComponent,
  Asset,
  AssetInput,
  AssetMaintenanceUpdateResponse,
  AssetWorkingHoursInput,
  AssetTemplateInput,
  AdminUpdateUserPasswordInput,
  AssetTemplate,
  CatalogScope,
  CatalogScopeInput,
  CatalogScopeCategory,
  CatalogScopeCategoryInput,
  CatalogScopeMainCategory,
  CatalogScopeMainCategoryInput,
  CategoryInput,
  Category,
  Certificate,
  CertificateInput,
  CertificateNotificationFailure,
  CertificateNotificationTask,
  CertificateUploadAudit,
  CertificateWithContext,
  ClientAssetDetail,
  ComplianceRecord,
  ComplianceDocumentNumber,
  ComplianceVersionForEdit,
  HRTrainingMatrixOptions,
  HRTrainingMatrixRow,
  HRTrainingMatrixSelection,
  ComplianceRecordInput,
  ComplianceRecordType,
  ComplianceRecordTypeInput,
  ComplianceRecordVersion,
  ComplianceRecordVersionInput,
  CompetencyCategory,
  CompetencyCategoryInput,
	  CompetentPerson,
	  CompetentPersonInput,
	  EquipmentType,
	  EquipmentTypeInput,
	  PatchCertificateInput,
  ConfigureTemplateInput,
  ComponentInput,
  CreateUserInput,
  Project,
  ProjectInput,
  MainCategoryInput,
  ComponentRecord,
  ForgotPasswordInput,
  HRAdminCompany,
  HRAdminCompanyInput,
  HRAdminDepartment,
  HRAdminPerson,
  HRAdminPersonInput,
  HRAdminRenewalQueueItem,
  HRAdminOverviewGroup,
  HRAdminSubjectType,
  HRAdminSchedulerRunResponse,
  HRAdminVehicle,
  HRAdminVehicleInput,
  LoginResponse,
  MainCategory,
  MessageResponse,
  PaginatedResponse,
  PlatformProductsResponse,
  ProductKey,
  ProductNotificationConfiguration,
  ProductNotificationConfigurationInput,
  TemplateConfigurationComponent,
  TemplateComponent,
  TemplateComponentInput,
  TemplateComponentTest,
	  TestTypeInput,
	  TestType,
  SingleAssetEquipment,
  SchedulerRunResponse,
  ResetPasswordInput,
  UpdatePasswordInput,
  UpdateUserInput,
  UserAccount,
  UserManagementAuditLog,
  UserProjectAccess,
  UserProjectAccessInput,
} from "../../types/ams";
import { apiRequest } from "./client";
import { listQueryString, type ListQuery } from "./list-query";

interface LoginPayload {
  email: string;
  password: string;
}

function normalizeCollection<T>(data: T[] | null | undefined): T[] {
  if (!Array.isArray(data)) {
    return [];
  }

  return data.filter((item): item is T => item != null);
}

type TemplateConfigurationComponentApi = Omit<TemplateConfigurationComponent, "tests"> & {
  tests?: TemplateConfigurationComponent["tests"] | null;
};

async function fetchAllPages<T>(
  loader: (page: number) => Promise<PaginatedResponse<T>>
): Promise<T[]> {
  const firstPage = await loader(1);
  const pages = Array.from(
    { length: Math.max(firstPage.meta.total_pages - 1, 0) },
    (_, index) => index + 2
  );
  const remaining = await Promise.all(pages.map((page) => loader(page)));
  return [firstPage, ...remaining].flatMap((page) => normalizeCollection(page.data));
}

export function login(payload: LoginPayload) {
	return apiRequest<LoginResponse>(
    "/v1/login",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { auth: false }
	);
}

export function getSession() {
	return apiRequest<LoginResponse>("/v1/session");
}

export function logoutRequest() {
	return apiRequest<MessageResponse>("/v1/logout", { method: "POST" });
}

export function listPlatformProducts() {
  return apiRequest<PlatformProductsResponse>("/v1/platform/products");
}

export function forgotPassword(payload: ForgotPasswordInput) {
  return apiRequest<MessageResponse>(
    "/v1/forgot-password",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { auth: false }
  );
}

export function checkPasswordResetLink(token: string, signal?: AbortSignal) {
  return apiRequest<void>("/v1/reset-password/check", {
    method: "POST",
    body: JSON.stringify({ token }),
    signal,
  }, { auth: false, responseMode: "void" });
}

export function resetPassword(payload: ResetPasswordInput) {
  return apiRequest<MessageResponse>(
    "/v1/reset-password",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { auth: false }
  );
}

export function updatePassword(payload: UpdatePasswordInput) {
  return apiRequest<MessageResponse>("/v1/account/password", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function listHRAdminPersons(page = 1, limit = 100, filters: ListQuery | string = {}) {
  const query = listQueryString({ page, limit, ...(typeof filters === "string" ? { search: filters } : filters) });
  return apiRequest<PaginatedResponse<HRAdminPerson>>(`/v1/hr-admin/persons?${query}`);
}

export function listHRAdminDepartments() {
  return apiRequest<HRAdminDepartment[]>("/v1/hr-admin/departments");
}

export function getHRTrainingMatrixOptions(signal: AbortSignal) {
  return apiRequest<HRTrainingMatrixOptions>("/v1/hr-admin/training-matrix", { signal });
}

export function previewHRTrainingMatrix(selection: HRTrainingMatrixSelection, signal: AbortSignal) {
  return apiRequest<HRTrainingMatrixRow[]>("/v1/hr-admin/training-matrix/preview", {
    method: "POST",
    body: JSON.stringify(selection),
    signal,
  });
}

export function getComplianceDocumentNumber(recordId: string, signal: AbortSignal) {
  return apiRequest<ComplianceDocumentNumber>(`/v1/hr-admin/compliance-records/${recordId}/document-number`, { signal });
}

export function correctComplianceDocumentNumber(recordId: string, versionId: string, documentNumber: string, updated_at: string) {
  return apiRequest<void>(`/v1/hr-admin/compliance-records/${recordId}/versions/${versionId}/document-number`, {
    method: "PUT",
    body: JSON.stringify({ document_number: documentNumber, updated_at }),
  }, { responseMode: "void" });
}

export function getComplianceVersionForEdit(recordId: string, signal: AbortSignal) {
  return apiRequest<ComplianceVersionForEdit>(`/v1/hr-admin/compliance-records/${recordId}/current-version`, { signal });
}

export function saveComplianceVersion(recordId: string, versionId: string, updatedAt: string, payload: ComplianceRecordVersionInput) {
  return apiRequest<void>(`/v1/hr-admin/compliance-records/${recordId}/current-version`, {
    method: "PUT",
    body: JSON.stringify({ ...payload, version_id: versionId, updated_at: updatedAt }),
  }, { responseMode: "void" });
}

export function createHRAdminPerson(payload: HRAdminPersonInput) {
  return apiRequest<HRAdminPerson>("/v1/hr-admin/persons", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateHRAdminPerson(personId: string, payload: HRAdminPersonInput) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/persons/${personId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function archiveHRAdminPerson(personId: string, archiveReason: string) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/persons/${personId}/archive`, {
    method: "PATCH",
    body: JSON.stringify({ archive_reason: archiveReason }),
  });
}

export function listHRAdminVehicles(page = 1, limit = 100, filters: ListQuery | string = {}) {
  const query = listQueryString({ page, limit, ...(typeof filters === "string" ? { search: filters } : filters) });
  return apiRequest<PaginatedResponse<HRAdminVehicle>>(`/v1/hr-admin/vehicles?${query}`);
}

export function createHRAdminVehicle(payload: HRAdminVehicleInput) {
  return apiRequest<HRAdminVehicle>("/v1/hr-admin/vehicles", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateHRAdminVehicle(vehicleId: string, payload: HRAdminVehicleInput) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/vehicles/${vehicleId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function archiveHRAdminVehicle(vehicleId: string, archiveReason: string) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/vehicles/${vehicleId}/archive`, {
    method: "PATCH",
    body: JSON.stringify({ archive_reason: archiveReason }),
  });
}

export function listHRAdminCompanies(page = 1, limit = 100, filters: ListQuery | string = {}) {
  const query = listQueryString({ page, limit, ...(typeof filters === "string" ? { search: filters } : filters) });
  return apiRequest<PaginatedResponse<HRAdminCompany>>(`/v1/hr-admin/companies?${query}`);
}

export function createHRAdminCompany(payload: HRAdminCompanyInput) {
  return apiRequest<HRAdminCompany>("/v1/hr-admin/companies", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateHRAdminCompany(companyId: string, payload: HRAdminCompanyInput) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/companies/${companyId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function archiveHRAdminCompany(companyId: string, archiveReason: string) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/companies/${companyId}/archive`, {
    method: "PATCH",
    body: JSON.stringify({ archive_reason: archiveReason }),
  });
}

export function listComplianceRecordTypes(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<ComplianceRecordType>>(
    `/v1/hr-admin/compliance-record-types?${listQueryString({ page, limit, ...filters })}`
  );
}

export function createComplianceRecordType(payload: ComplianceRecordTypeInput) {
  return apiRequest<ComplianceRecordType>("/v1/hr-admin/compliance-record-types", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateComplianceRecordType(recordTypeId: string, payload: ComplianceRecordTypeInput) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/compliance-record-types/${recordTypeId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function getHRAdminNotificationConfiguration() {
  return apiRequest<ProductNotificationConfiguration>("/v1/hr-admin/notification-configuration");
}

export function updateHRAdminNotificationConfiguration(payload: ProductNotificationConfigurationInput) {
  return apiRequest<ProductNotificationConfiguration>("/v1/hr-admin/notification-configuration", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function updateHRAdminReminderPolicy(defaultReminderDays: number[]) {
  return apiRequest<ProductNotificationConfiguration>("/v1/hr-admin/reminder-policy", {
    method: "PUT",
    body: JSON.stringify({ default_reminder_days: defaultReminderDays }),
  });
}

export function listHRAdminRenewalQueue() {
  return apiRequest<HRAdminRenewalQueueItem[]>("/v1/hr-admin/renewal-queue");
}

export function getHRAdminOverview() {
  return apiRequest<{ groups: HRAdminOverviewGroup[]; refresh_after_ms: number }>("/v1/hr-admin/overview");
}

export function listComplianceRecords(
  page = 1,
  limit = 100,
  subject?: { type: HRAdminSubjectType; id: string },
  filters: ListQuery = {}
) {
  const query = listQueryString({
    page, limit, ...filters, ...(subject && { subject_type: subject.type, subject_id: subject.id }),
  });
  return apiRequest<PaginatedResponse<ComplianceRecord>>(`/v1/hr-admin/compliance-records?${query}`);
}

export function createComplianceRecord(payload: ComplianceRecordInput) {
  return apiRequest<{ record: ComplianceRecord; current_version: ComplianceRecordVersion }>(
    "/v1/hr-admin/compliance-records",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export function renewComplianceRecord(recordId: string, versionId: string, updatedAt: string, payload: ComplianceRecordVersionInput) {
  return apiRequest<ComplianceRecordVersion>(`/v1/hr-admin/compliance-records/${recordId}/versions`, {
    method: "POST",
    body: JSON.stringify({ ...payload, version_id: versionId, updated_at: updatedAt }),
  });
}

export function archiveComplianceRecord(recordId: string, archiveReason: string) {
  return apiRequest<MessageResponse>(`/v1/hr-admin/compliance-records/${recordId}/archive`, {
    method: "PATCH",
    body: JSON.stringify({ archive_reason: archiveReason }),
  });
}

const hrAdminDeletionPaths = {
  PERSON: "persons",
  VEHICLE: "vehicles",
  COMPANY: "companies",
  COMPLIANCE_RECORD: "compliance-records",
} as const;

export type HRAdminDeletableKind = keyof typeof hrAdminDeletionPaths;

export function permanentlyDeleteHRAdminItem(kind: HRAdminDeletableKind, id: string, reason: string) {
  return apiRequest<{
    message: string;
    queued_document_count?: number;
    retained_legacy_document_count?: number;
  }>(`/v1/hr-admin/${hrAdminDeletionPaths[kind]}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: JSON.stringify({ reason }),
  });
}

export function uploadComplianceRecordDocument(file: File) {
  const formData = new FormData();
  formData.append("file", file);

  return apiRequest<{ document_file: string; file_name: string }>(
    "/v1/hr-admin/compliance-record-documents",
    {
      method: "POST",
      body: formData,
    }
  );
}

export function getComplianceRecordDownloadUrl(recordId: string) {
  return apiRequest<{ url: string }>(`/v1/hr-admin/compliance-records/${recordId}/file`);
}

export function listComplianceRecordVersions(recordId: string) {
  return apiRequest<ComplianceRecordVersion[]>(`/v1/hr-admin/compliance-records/${recordId}/versions`);
}

function userDirectoryPath(product: ProductKey) {
  return product === "HR_ADMIN" ? "/v1/hr-admin/users" : "/v1/users";
}

function userAccountPath(product: ProductKey) {
  return product === "HR_ADMIN" ? "/v1/hr-admin/users" : "/v1/user";
}

export function createUser(payload: CreateUserInput, product: ProductKey = "AMS") {
  return apiRequest<UserAccount>(userAccountPath(product), {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listProjects() {
  return apiRequest<Project[]>("/v1/projects");
}

export function createProject(payload: ProjectInput) {
  return apiRequest<Project>("/v1/project", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateProject(projectId: string, payload: ProjectInput) {
  return apiRequest<MessageResponse>(`/v1/project/${projectId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function listUserProjectAccess() {
  return apiRequest<UserProjectAccess[]>("/v1/user-project-access");
}

export function upsertUserProjectAccess(userId: string, payload: UserProjectAccessInput) {
  return apiRequest<UserProjectAccess>(`/v1/user/${userId}/project-access`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateUserProjectAccess(accessId: string, payload: UserProjectAccessInput) {
  return apiRequest<MessageResponse>(`/v1/user-project-access/${accessId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteUserProjectAccess(accessId: string) {
  return apiRequest<MessageResponse>(`/v1/user-project-access/${accessId}`, {
    method: "DELETE",
  });
}

export function listUsers(page = 1, limit = 100, filters: ListQuery = {}, product: ProductKey = "AMS") {
  return apiRequest<PaginatedResponse<UserAccount>>(`${userDirectoryPath(product)}?${listQueryString({ page, limit, ...filters })}`);
}

export function listAllUsers() {
  return fetchAllPages((page) => listUsers(page));
}

export function updateUser(userId: string, payload: UpdateUserInput, product: ProductKey = "AMS") {
  return apiRequest<MessageResponse>(`${userAccountPath(product)}/${userId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function updateUserPassword(userId: string, payload: AdminUpdateUserPasswordInput, product: ProductKey = "AMS") {
  return apiRequest<MessageResponse>(`${userAccountPath(product)}/${userId}/password`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteUser(userId: string, product: ProductKey = "AMS") {
  return apiRequest<MessageResponse>(`${userAccountPath(product)}/${userId}`, {
    method: "DELETE",
  });
}

export function listUserManagementAuditLogs(page = 1, limit = 100, filters: ListQuery = {}, product: ProductKey = "AMS") {
  const base = product === "HR_ADMIN" ? "/v1/hr-admin" : "/v1";
  return apiRequest<PaginatedResponse<UserManagementAuditLog>>(
    `${base}/user-management-audit-logs?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllUserManagementAuditLogs() {
  return fetchAllPages((page) => listUserManagementAuditLogs(page));
}

export function listCompetencyCategories(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CompetencyCategory>>(
    `/v1/competency-categories?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCompetencyCategories() {
  return fetchAllPages((page) => listCompetencyCategories(page));
}

export function listActiveCompetencyCategories() {
  return apiRequest<CompetencyCategory[]>("/v1/competency-categories/active");
}

export function createCompetencyCategory(payload: CompetencyCategoryInput) {
  return apiRequest<CompetencyCategory>("/v1/competency-category", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCompetencyCategory(
  competencyCategoryId: string,
  payload: CompetencyCategoryInput
) {
  return apiRequest<MessageResponse>(`/v1/competency-category/${competencyCategoryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function listCompetentPersons(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CompetentPerson>>(
    `/v1/competent-persons?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCompetentPersons() {
  return fetchAllPages((page) => listCompetentPersons(page));
}

export function listActiveCompetentPersons() {
  return apiRequest<CompetentPerson[]>("/v1/competent-persons/active");
}

export function createCompetentPerson(payload: CompetentPersonInput) {
  return apiRequest<CompetentPerson>("/v1/competent-person", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCompetentPerson(competentPersonId: string, payload: CompetentPersonInput) {
  return apiRequest<MessageResponse>(`/v1/competent-person/${competentPersonId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function listAssets(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<Asset>>(`/v1/assets?${listQueryString({ page, limit, ...filters })}`);
}

export function listAllAssets() {
  return fetchAllPages((page) => listAssets(page));
}

export function listClientAssets(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<Asset>>(`/v1/client/assets?${listQueryString({ page, limit, ...filters })}`);
}

export function listAllClientAssets() {
  return fetchAllPages((page) => listClientAssets(page));
}

export function getClientAsset(assetId: string, includeCertificates = true, includeComponents = true) {
  return apiRequest<ClientAssetDetail>(`/v1/client/asset/${assetId}${includeCertificates ? "" : "?include_certificates=false" + (includeComponents ? "" : "&include_components=false")}`);
}

export function getClientCertificateDownloadUrl(certificateId: string) {
  return apiRequest<{ url: string }>(`/v1/client/certificate/${certificateId}/file`);
}

export function getAsset(assetId: string) {
  return apiRequest<Asset>(`/v1/asset/${assetId}`);
}

export function getAssetComponentCertificateSheet(assetId: string) {
  return apiRequest<Blob>(
    `/v1/asset/${assetId}/component-certificate-sheet`,
    {},
    { responseMode: "blob" }
  );
}

export function createAsset(payload: AssetInput) {
  return apiRequest<Asset>("/v1/asset", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAsset(assetId: string, payload: AssetInput) {
  return apiRequest<MessageResponse>(`/v1/asset/${assetId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function assignEquipmentType(assetId: string, typeId: string) {
  return apiRequest<MessageResponse>("/v1/asset/" + assetId, {
    method: "PATCH",
    body: JSON.stringify({ equipment_type_id: typeId }),
  });
}

export function deleteAsset(assetId: string) {
  return apiRequest<MessageResponse>(`/v1/asset/${assetId}`, {
    method: "DELETE",
  });
}

export function updateAssetWorkingHours(assetId: string, payload: AssetWorkingHoursInput) {
  return apiRequest<AssetMaintenanceUpdateResponse>(`/v1/asset/${assetId}/working-hours`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// Standalone equipment is classified on its equipment record, not the parent asset.
export async function getAssetShowcaseTypeId(asset: Asset) {
  if (asset.register_scope !== "SHOWCASE") return null;
  if (asset.asset_kind === "SINGLE_EQUIPMENT") {
    return (await getSingleAssetEquipment(asset.asset_id)).equipment_type_id;
  }
  return asset.equipment_type_id ?? null;
}

export function getSingleAssetEquipment(assetId: string) {
  return apiRequest<SingleAssetEquipment>(`/v1/asset/${assetId}/single-equipment`);
}

export function listComponentsByAsset(assetId: string, page = 1, limit = 100, filters: ListQuery = {}, signal?: AbortSignal) {
  return apiRequest<PaginatedResponse<ComponentRecord>>(
    `/v1/components/asset/${assetId}?${listQueryString({ page, limit, ...filters })}`,
    { signal }
  );
}

export function listAllComponentsByAsset(assetId: string, filters: ListQuery = {}, signal?: AbortSignal) {
  return fetchAllPages((page) => listComponentsByAsset(assetId, page, 100, filters, signal));
}

export function getComponent(componentId: string) {
  return apiRequest<ComponentRecord>(`/v1/component/${componentId}`);
}

export function createComponent(payload: ComponentInput) {
  return apiRequest<ComponentRecord>("/v1/component", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateComponent(componentId: string, payload: ComponentInput) {
  return apiRequest<MessageResponse>(`/v1/component/${componentId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function listCategories(page = 1, limit = 100) {
  return apiRequest<PaginatedResponse<Category>>(
    `/v1/categories?page=${page}&limit=${limit}`
  );
}

export function listAllCategories() {
  return fetchAllPages((page) => listCategories(page));
}

export function createCategory(payload: CategoryInput) {
  return apiRequest<Category>("/v1/category", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCategory(categoryId: string, payload: CategoryInput) {
  return apiRequest<MessageResponse>(`/v1/category/${categoryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteCategory(categoryId: string) {
  return apiRequest<MessageResponse>(`/v1/category/${categoryId}`, {
    method: "DELETE",
  });
}

export function listMainCategories(page = 1, limit = 100) {
  return apiRequest<PaginatedResponse<MainCategory>>(
    `/v1/main-categories?page=${page}&limit=${limit}`
  );
}

export function listAllMainCategories() {
  return fetchAllPages((page) => listMainCategories(page));
}

export function listCatalogScopes() {
  return apiRequest<CatalogScope[]>("/v1/catalog-scopes");
}

export function getDefaultCatalogScope() {
  return apiRequest<CatalogScope>("/v1/catalog-scopes/default");
}

export function createCatalogScope(payload: CatalogScopeInput) {
  return apiRequest<CatalogScope>("/v1/catalog-scope", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCatalogScope(scopeId: string, payload: CatalogScopeInput) {
  return apiRequest<MessageResponse>(`/v1/catalog-scope/${scopeId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function duplicateCatalogScope(scopeId: string, payload: CatalogScopeInput) {
  return apiRequest<CatalogScope>(`/v1/catalog-scope/${scopeId}/duplicate`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteCatalogScope(scopeId: string) {
  return apiRequest<MessageResponse>(`/v1/catalog-scope/${scopeId}`, {
    method: "DELETE",
  });
}

export function listCatalogScopeMainCategories(scopeId: string, page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CatalogScopeMainCategory>>(
    `/v1/catalog-scope/${scopeId}/main-categories?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCatalogScopeMainCategories(scopeId: string) {
  return fetchAllPages((page) => listCatalogScopeMainCategories(scopeId, page));
}

export function createCatalogScopeMainCategory(
  scopeId: string,
  payload: CatalogScopeMainCategoryInput
) {
  return apiRequest<CatalogScopeMainCategory>(`/v1/catalog-scope/${scopeId}/main-category`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCatalogScopeMainCategory(
  scopeMainCategoryId: string,
  payload: CatalogScopeMainCategoryInput
) {
  return apiRequest<MessageResponse>(`/v1/catalog-scope-main-category/${scopeMainCategoryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteCatalogScopeMainCategory(scopeMainCategoryId: string) {
  return apiRequest<MessageResponse>(`/v1/catalog-scope-main-category/${scopeMainCategoryId}`, {
    method: "DELETE",
  });
}

export function listCatalogScopeCategories(scopeId: string, page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CatalogScopeCategory>>(
    `/v1/catalog-scope/${scopeId}/categories?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCatalogScopeCategories(scopeId: string) {
  return fetchAllPages((page) => listCatalogScopeCategories(scopeId, page));
}

export function createCatalogScopeCategory(scopeId: string, payload: CatalogScopeCategoryInput) {
  return apiRequest<CatalogScopeCategory>(`/v1/catalog-scope/${scopeId}/category`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCatalogScopeCategory(
  scopeCategoryId: string,
  payload: CatalogScopeCategoryInput
) {
  return apiRequest<MessageResponse>(`/v1/catalog-scope-category/${scopeCategoryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteCatalogScopeCategory(scopeCategoryId: string) {
  return apiRequest<MessageResponse>(`/v1/catalog-scope-category/${scopeCategoryId}`, {
    method: "DELETE",
  });
}

export function createMainCategory(payload: MainCategoryInput) {
  return apiRequest<MainCategory>("/v1/main-category", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateMainCategory(
  mainCategoryId: string,
  payload: MainCategoryInput
) {
  return apiRequest<MessageResponse>(`/v1/main-category/${mainCategoryId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteMainCategory(mainCategoryId: string) {
  return apiRequest<MessageResponse>(`/v1/main-category/${mainCategoryId}`, {
    method: "DELETE",
  });
}

export function listTestTypes() {
  return apiRequest<TestType[]>("/v1/test-types");
}

export function createTestType(payload: TestTypeInput) {
  return apiRequest<TestType>("/v1/test-type", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTestType(testId: string, payload: TestTypeInput) {
  return apiRequest<MessageResponse>(`/v1/test-type/${testId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteTestType(testId: string) {
  return apiRequest<MessageResponse>(`/v1/test-type/${testId}`, {
    method: "DELETE",
  });
}

export function listEquipmentTypes(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<EquipmentType>>(
    `/v1/equipment-types?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllEquipmentTypes() {
  return fetchAllPages((page) => listEquipmentTypes(page));
}

export function getEquipmentType(equipmentTypeId: string) {
  return apiRequest<EquipmentType>(`/v1/equipment-type/${equipmentTypeId}`);
}

export function listEquipmentShowcaseTypes() {
  return apiRequest<Array<Pick<EquipmentType, "equipment_type_id" | "equipment_type_name"> & { photo: string }>>("/v1/equipment-showcase/types");
}

export function getEquipmentShowcaseOverview(equipmentTypeId: string) {
  return apiRequest<{ total: number; available: number; quarantined: number; inactive: number; certificate_attention: number }>(
    `/v1/equipment-showcase/overview?${listQueryString({ equipment_type_id: equipmentTypeId })}`
  );
}

export function createEquipmentType(payload: EquipmentTypeInput) {
  return apiRequest<EquipmentType>("/v1/equipment-type", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateEquipmentType(equipmentTypeId: string, payload: EquipmentTypeInput) {
  return apiRequest<MessageResponse>(`/v1/equipment-type/${equipmentTypeId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteEquipmentType(equipmentTypeId: string) {
  return apiRequest<MessageResponse>(`/v1/equipment-type/${equipmentTypeId}`, {
    method: "DELETE",
  });
}

export function listTemplates() {
  return apiRequest<AssetTemplate[]>("/v1/templates");
}

export function getTemplate(templateId: string) {
  return apiRequest<AssetTemplate>(`/v1/template/${templateId}`);
}

export function createTemplate(payload: AssetTemplateInput) {
  return apiRequest<AssetTemplate>("/v1/template", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTemplate(templateId: string, payload: AssetTemplateInput) {
  return apiRequest<MessageResponse>(`/v1/template/${templateId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteTemplate(templateId: string) {
  return apiRequest<MessageResponse>(`/v1/template/${templateId}`, {
    method: "DELETE",
  });
}

export function configureTemplate(templateId: string, payload: ConfigureTemplateInput) {
  return apiRequest<MessageResponse>(`/v1/template/${templateId}/configuration`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function listTemplateComponents(templateId: string) {
  return apiRequest<TemplateComponent[]>(`/v1/template/${templateId}/components`);
}

export function createTemplateComponent(templateId: string, payload: TemplateComponentInput) {
  return apiRequest<TemplateComponent>(`/v1/template/${templateId}/component`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTemplateComponent(
  templateComponentId: string,
  payload: TemplateComponentInput
) {
  return apiRequest<MessageResponse>(`/v1/template-component/${templateComponentId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteTemplateComponent(templateComponentId: string) {
  return apiRequest<MessageResponse>(`/v1/template-component/${templateComponentId}`, {
    method: "DELETE",
  });
}

export function listTemplateComponentTests(templateComponentId: string) {
  return apiRequest<TemplateComponentTest[]>(
    `/v1/template-component/${templateComponentId}/tests`
  );
}

export function addTemplateComponentTest(
  templateComponentId: string,
  testId: string,
  competencyCategoryIds: string[] = []
) {
  return apiRequest<TemplateComponentTest>(`/v1/template-component/${templateComponentId}/test`, {
    method: "POST",
    body: JSON.stringify({ test_id: testId, competency_category_ids: competencyCategoryIds }),
  });
}

export function deleteTemplateComponentTest(templateComponentTestId: string) {
  return apiRequest<MessageResponse>(`/v1/template-component-test/${templateComponentTestId}`, {
    method: "DELETE",
  });
}

export async function getTemplateConfiguration(
  templateId: string
): Promise<TemplateConfigurationComponent[]> {
  const components = normalizeCollection(
    await apiRequest<TemplateConfigurationComponentApi[]>(`/v1/template/${templateId}/configuration`)
  );

  return components.map((component) => ({
    ...component,
    tests: component.tests ?? [],
  }));
}

export async function getVersionedTemplateConfiguration(templateId: string) {
  const { version, components } = await apiRequest<{
    version: number;
    components: TemplateConfigurationComponentApi[];
  }>(`/v1/template/${templateId}/configuration?include_version=true`);
  return {
    version,
    components: components.map((component) => ({ ...component, tests: component.tests ?? [] })),
  };
}

export async function getTemplatePreview(templateId: string) {
  const components = await getTemplateConfiguration(templateId);

  return {
    components,
    totalComponents: components.length,
    totalTests: components.reduce((count, component) => count + (component.tests ?? []).length, 0),
    testsByComponent: components.map((component) => ({
      componentId: component.template_component_id,
      count: (component.tests ?? []).length,
    })),
  };
}

export function listCertificatesByComponent(
  componentId: string,
  page = 1,
  limit = 100, filters: ListQuery = {}
) {
  return apiRequest<PaginatedResponse<Certificate>>(
    `/v1/certificates/component/${componentId}?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCertificatesByComponent(componentId: string) {
  return fetchAllPages((page) => listCertificatesByComponent(componentId, page));
}

export function listCertificatesWithContext(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CertificateWithContext>>(
    `/v1/certificates/dashboard?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCertificatesWithContext() {
  return fetchAllPages((page) => listCertificatesWithContext(page));
}

export function listCertificateNotificationTasks(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CertificateNotificationTask>>(
    `/v1/scheduler/certificate-notifications?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCertificateNotificationTasks() {
  return fetchAllPages((page) => listCertificateNotificationTasks(page));
}

export function listCertificateNotificationFailures(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CertificateNotificationFailure>>(
    `/v1/scheduler/notification-failures?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllCertificateNotificationFailures() {
  return fetchAllPages((page) => listCertificateNotificationFailures(page));
}

export function listHRAdminNotificationTasks(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CertificateNotificationTask>>(
    `/v1/hr-admin/scheduler/notification-tasks?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllHRAdminNotificationTasks() {
  return fetchAllPages((page) => listHRAdminNotificationTasks(page));
}

export function listHRAdminNotificationFailures(page = 1, limit = 100, filters: ListQuery = {}) {
  return apiRequest<PaginatedResponse<CertificateNotificationFailure>>(
    `/v1/hr-admin/scheduler/notification-failures?${listQueryString({ page, limit, ...filters })}`
  );
}

export function listAllHRAdminNotificationFailures() {
  return fetchAllPages((page) => listHRAdminNotificationFailures(page));
}

export function runCertificateExpiryScheduler() {
  return apiRequest<SchedulerRunResponse>("/v1/scheduler/run", {
    method: "POST",
  });
}

export function runHRAdminReminderScheduler() {
  return apiRequest<HRAdminSchedulerRunResponse>("/v1/hr-admin/scheduler/run", {
    method: "POST",
  });
}

export function getCertificate(certificateId: string) {
  return apiRequest<Certificate & { renewal_version: number }>(`/v1/certificate/${certificateId}`);
}

export function archiveCertificate(certificateId: string, reason: string) {
  return apiRequest<MessageResponse>(`/v1/certificate/${certificateId}/archive`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function createCertificate(payload: CertificateInput) {
  return apiRequest<Certificate & { renewal_version: number }>("/v1/certificate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCertificate(certificateId: string, payload: CertificateInput & { expected_renewal_version: number }) {
  return apiRequest<MessageResponse>(`/v1/certificate/${certificateId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function patchCertificate(certificateId: string, payload: PatchCertificateInput) {
  return apiRequest<MessageResponse>(`/v1/certificate/${certificateId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function uploadCertificateFile(
  certificateId: string,
  file: File,
  competentPersonId: string,
  expectedRenewalVersion: number,
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("competent_person_id", competentPersonId);
  formData.append("expected_renewal_version", String(expectedRenewalVersion));

  return apiRequest<MessageResponse>(
    `/v1/certificate/${certificateId}/file`,
    {
      method: "POST",
      body: formData,
    }
  );
}

export function getCertificateDownloadUrl(certificateId: string) {
  return apiRequest<{ url: string }>(`/v1/certificate/${certificateId}/file`);
}

export function listCertificateUploads(certificateId: string, page = 1, limit = 20) {
  return apiRequest<PaginatedResponse<CertificateUploadAudit>>(
    `/v1/certificate/${certificateId}/uploads?page=${page}&limit=${limit}`
  );
}

export function getCertificateUploadDownloadUrl(certificateId: string, uploadId: string) {
  return apiRequest<{ url: string }>(
    `/v1/certificate/${certificateId}/uploads/${uploadId}/file`
  );
}

export interface AssetCertificateSummary {
  component_count: number;
  all_components: number;
  certificate_count: number;
  valid: number;
  expiring_soon: number;
  expired: number;
}

export function getAssetCertificateSummary(assetId: string, client = false) {
  return apiRequest<AssetCertificateSummary>(`/v1/${client ? "client/" : ""}asset/${assetId}/certificate-summary`);
}

export function searchTemplates(query: ListQuery) {
  return apiRequest<PaginatedResponse<AssetTemplate>>(`/v1/templates/search?${listQueryString(query)}`);
}

export function searchTestTypes(query: ListQuery) {
  return apiRequest<PaginatedResponse<TestType>>(`/v1/test-types/search?${listQueryString(query)}`);
}

export function searchCatalogScopes(query: ListQuery) {
  return apiRequest<PaginatedResponse<CatalogScope>>(`/v1/catalog-scopes/search?${listQueryString(query)}`);
}

export function searchProjects(query: ListQuery) {
  return apiRequest<PaginatedResponse<Project>>(`/v1/projects/search?${listQueryString(query)}`);
}

export function searchUserProjectAccess(query: ListQuery) {
  return apiRequest<PaginatedResponse<UserProjectAccess>>(`/v1/user-project-access/search?${listQueryString(query)}`);
}

export function listClientAssetCertificates(assetId: string, query: ListQuery) {
  return apiRequest<PaginatedResponse<ClientCertificate>>(`/v1/client/asset/${assetId}/certificates?${listQueryString(query)}`);
}

export function listClientAssetComponents(assetId: string, query: ListQuery) {
  return apiRequest<PaginatedResponse<ClientComponent>>(`/v1/client/asset/${assetId}/components?${listQueryString(query)}`);
}

export function listClientAssetCertificateTypes(assetId: string, query: ListQuery) {
  return apiRequest<PaginatedResponse<Pick<TestType, "test_id" | "test_name">>>(`/v1/client/asset/${assetId}/certificate-types?${listQueryString(query)}`);
}


export function listAssetComponentCategories(assetId: string, query: ListQuery, client = false, signal?: AbortSignal) {
  return apiRequest<PaginatedResponse<{ category_id: string; category_name: string }>>(
    `/v1/${client ? "client/" : ""}asset/${assetId}/component-categories?${listQueryString(query)}`,
    { signal }
  );
}

export function listAllAssetComponentCategories(assetId: string, signal?: AbortSignal) {
  return fetchAllPages((page) => listAssetComponentCategories(assetId, { page, limit: 100, sort: "CATALOG" }, false, signal));
}

export function searchActiveCompetentPersons(query: ListQuery) {
  return apiRequest<PaginatedResponse<CompetentPerson>>(`/v1/competent-persons/active/search?${listQueryString(query)}`);
}
