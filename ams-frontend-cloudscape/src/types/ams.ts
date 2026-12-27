import type { WorkOrder } from "./maintenance";
export type Role = "SUPER_ADMIN" | ProductRole;
export type ProductKey = "AMS" | "HR_ADMIN";
export type ProductRole = "ADMIN" | "USER" | "VIEWER" | "CLIENT";
export type UserStatus = "ACTIVE" | "SUSPENDED";
export type ProjectStatus = "ACTIVE" | "ARCHIVED";
export type ProjectAccessStatus = "ACTIVE" | "SUSPENDED";
export type AssetStatus = "ACTIVE" | "INACTIVE";
export type AssetKind = "COMPONENTIZED" | "SINGLE_EQUIPMENT";
export type CertificateStatus = "VALID" | "EXPIRING_SOON" | "EXPIRED" | "PENDING";
export type SafetyCritical = "YES" | "NO";
export type ComponentKind = "NORMAL" | "SELF";
export type CompetentPersonType = "Internal" | "External";
export type HRAdminSubjectType = "PERSON" | "VEHICLE" | "COMPANY";
export type HRAdminCompanyKind =
  | "LEGAL_ENTITY"
  | "OFFICE"
  | "STAFF_HOUSING"
  | "WAREHOUSE"
  | "YARD"
  | "OTHER";
export type ComplianceRenewalBehavior = "RENEWABLE" | "ONE_TIME";
export type HRAdminRenewalQueueStatus = "EXPIRED" | "DUE_NOW" | "UPCOMING" | "OK";

export interface AuthSession {
  productKey?: ProductKey;
  products: ProductAccess[];
  userId: string;
  firstName: string;
  lastName: string;
	email: string;
	role: Role;
	status: UserStatus;
	expiresAt: string;
	canManageUserPasswords: boolean;
}

export interface ProductAccess {
  product_key: ProductKey;
  product_name: string;
  product_role: ProductRole;
  status: "ACTIVE" | "SUSPENDED";
  manageable_user_roles: Role[];
  can_change_product_access: boolean;
}

export interface PlatformProductsResponse {
  products: ProductAccess[];
}

export interface ProductNotificationConfiguration {
  product_key: ProductKey;
  email_recipients: string;
  clickup_list_id: string;
  clickup_assignee_ids: string;
  default_reminder_days: number[];
  updated_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

export interface ProductNotificationConfigurationInput {
  email_recipients: string;
  clickup_list_id: string;
  clickup_assignee_ids: string;
}

export type HRAdminSubjectStatus = "ACTIVE" | "ARCHIVED";

export interface HRAdminDepartment {
  department_id: string;
  department_name: string;
  sort_order: number;
  active: boolean;
  created_at: unknown;
  updated_at: unknown;
}

export interface HRAdminPerson {
  person_id: string;
  display_id: string;
  person_code: string;
  full_name: string;
  department: string;
  role_title: string;
  status: HRAdminSubjectStatus;
  archive_reason: string;
  archived_at: unknown;
  archived_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

export interface HRAdminPersonInput {
  updated_at?: string;
  person_code: string;
  full_name: string;
  department: string;
  role_title: string;
}

export interface HRTrainingMatrixOptions {
  people: Pick<HRAdminPerson, "person_id" | "full_name" | "person_code" | "department">[];
  record_types: Pick<ComplianceRecordType, "record_type_id" | "type_name">[];
}

export interface HRTrainingMatrixSelection {
  person_ids: string[];
  record_type_ids: string[];
}

export interface HRTrainingMatrixRow {
  person_id: string;
  full_name: string;
  role_title: string;
  record_type_id: string;
  expiry_date: string;
  document_number: string;
}

export interface ComplianceDocumentNumber {
  updated_at: string;
  version_id: string;
  document_number: string | null;
}

export interface ComplianceVersionForEdit extends ComplianceDocumentNumber {
  updated_at: string;
  issue_date: string | null;
  expiry_date: string | null;
  document_file: string;
  issuing_authority: string;
  notes: string;
}

export interface HRAdminVehicle {
  vehicle_id: string;
  display_id: string;
  plate_number: string;
  make: string;
  model: string;
  vehicle_year: number | { Int32?: number; Valid?: boolean } | null;
  status: HRAdminSubjectStatus;
  archive_reason: string;
  archived_at: unknown;
  archived_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

export interface HRAdminVehicleInput {
  updated_at?: string;
  plate_number: string;
  make: string;
  model: string;
  vehicle_year: number | null;
}

export interface HRAdminCompany {
  company_id: string;
  display_id: string;
  company_code: string;
  company_name: string;
  company_kind: HRAdminCompanyKind;
  location: string;
  status: HRAdminSubjectStatus;
  archive_reason: string;
  archived_at: unknown;
  archived_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

export interface HRAdminCompanyInput {
  updated_at?: string;
  company_code: string;
  company_name: string;
  company_kind: HRAdminCompanyKind;
  location: string;
}

export interface ComplianceRecordType {
  record_type_id: string;
  display_id: string;
  subject_type: HRAdminSubjectType;
  type_name: string;
  renewal_behavior: ComplianceRenewalBehavior;
  in_use?: boolean;
  default_validity_months: number | { Int32?: number; Valid?: boolean } | null;
  reminder_policy_days: number[] | null;
  requires_document: boolean;
  active: boolean;
  description: string;
  created_at: unknown;
  updated_at: unknown;
}

export interface ComplianceRecordTypeInput {
  subject_type: HRAdminSubjectType;
  type_name: string;
  renewal_behavior: ComplianceRenewalBehavior;
  default_validity_months: number | null;
  reminder_policy_days: number[];
  requires_document: boolean;
  active: boolean;
  description: string;
}

export interface HRAdminOverviewGroup {
  subject_type: HRAdminSubjectType;
  subject_count: number;
  valid_count: number;
  expiring_soon_count: number;
  expired_count: number;
}

export interface ComplianceRecord {
  expiry_status: HRAdminRenewalQueueStatus | "ARCHIVED" | "NO_EXPIRY" | "MISSING_EXPIRY" | "UNTRACKED";
  subject_status: HRAdminSubjectStatus;
  requires_document: boolean;
  default_validity_months: ComplianceRecordType["default_validity_months"];
  record_id: string;
  display_id: string;
  subject_type: HRAdminSubjectType;
  subject_id: string;
  subject_name: string;
  record_type_id: string;
  record_type_display_id: string;
  type_name: string;
  renewal_behavior: ComplianceRenewalBehavior;
  status: HRAdminSubjectStatus;
  archive_reason: string;
  archived_at: unknown;
  archived_by: string | null;
  version_id: string | null;
  version_display_id: string | { String?: string; Valid?: boolean } | null;
  version_number: number | { Int32?: number; Valid?: boolean } | null;
  issue_date: unknown;
  expiry_date: unknown;
  document_file: string | { String?: string; Valid?: boolean } | null;
  issuing_authority: string | { String?: string; Valid?: boolean } | null;
  notes: string | { String?: string; Valid?: boolean } | null;
  created_at: unknown;
  updated_at: unknown;
}

export interface HRAdminRenewalQueueItem {
  record_id: string;
  record_display_id: string;
  subject_type: HRAdminSubjectType;
  subject_id: string;
  subject_name: string;
  record_type_id: string;
  type_name: string;
  version_id: string;
  expiry_date: unknown;
  days_until_expiry: number;
  queue_status: HRAdminRenewalQueueStatus;
  effective_reminder_days: number[];
  reminder_policy_source: "RECORD_TYPE" | "PRODUCT_DEFAULT";
  max_reminder_days: number;
}

export interface ComplianceRecordVersion {
  version_id: string;
  display_id: string;
  record_id: string;
  version_number: number;
  issue_date: unknown;
  expiry_date: unknown;
  document_file: string;
  issuing_authority: string;
  notes: string;
  is_current: boolean;
  superseded_at: unknown;
  created_at: unknown;
  updated_at: unknown;
}

export interface ComplianceRecordInput {
  subject_type: HRAdminSubjectType;
  subject_id: string;
  record_type_id: string;
  issue_date: string | null;
  expiry_date: string | null;
  document_file: string;
  document_number?: string;
  issuing_authority: string;
  notes: string;
}

export type ComplianceRecordVersionInput = Omit<
  ComplianceRecordInput,
  "subject_type" | "subject_id" | "record_type_id"
>;

export interface LoginResponse {
  product_key?: ProductKey;
  products: ProductAccess[];
  user_id: string;
  first_name: string;
  last_name: string;
	email: string;
	role: Role;
	status: UserStatus;
	token?: string;
	expires_at: string;
	can_manage_user_passwords?: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface MessageResponse {
  message: string;
}

export interface Asset {
  equipment_component_id?: string | null;
  register_scope?: "SHOWCASE" | "DIVING_SYSTEMS" | "UNCLASSIFIED";
  serial_numbers?: string;
  system_class?: string;
  manufacturer?: string;
  model?: string;
  quarantined: boolean;
  asset_id: string;
  display_id: string;
  name: string;
  photo: string;
  datasheet: string;
  description: string;
  status: AssetStatus;
  asset_kind: AssetKind;
  equipment_type_id?: string | null;
  location: string;
  assigned_project: string;
  assigned_project_id?: string | null;
  working_hours: number;
  working_hours_note: string;
  template_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ComponentRecord {
  quarantined?: boolean;
  component_id: string;
  display_id: string;
  asset_id: string;
  category_id: string | null;
  scope_category_id: string | null;
  component_kind: ComponentKind;
  single_asset_equipment_id: string | null;
  name: string;
  serial_number: string;
  manufacturer: string;
  description: string;
  equipment_type: string;
  structure: string;
  model: string;
  class: string;
  class_code: string;
  safety_critical: SafetyCritical;
  location: string;
  assigned_project: string;
  assigned_project_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Certificate {
  archived_at?: string | null;
  archive_reason?: string;
  external_number?: string;
  certificate_id: string;
  display_id: string;
  component_id: string;
  certificate_name: string;
  issue_date: string | null;
  expiry_date: string | null;
  certificate_file: string;
  issuing_authority: string;
  status: CertificateStatus;
  test_id: string;
  imca_ref: string;
  imca_d018: string;
  maintenance_notes: string;
  competency_category_ids: string[];
  allowed_competency_categories: CompetencyCategoryRule[];
  created_at: string;
  updated_at: string;
}

export interface CertificateWithContext {
  archived_at?: string | null;
  certificate_id: string;
  certificate_display_id: string;
  certificate_name: string;
  issue_date: string | null;
  expiry_date: string | null;
  status: CertificateStatus;
  issuing_authority: string;
  test_id: string;
  imca_ref: string;
  imca_d018: string;
  maintenance_notes: string;
  certificate_file: string;
  component_id: string;
  component_display_id: string;
  component_name: string;
  asset_id: string;
  asset_display_id: string;
  asset_name: string;
}

export type NotificationChannel = "EMAIL" | "CLICKUP";
export type NotificationSourceType = "certificate_expiry" | "routine_maintenance" | "hr_admin_compliance_expiry";
export type NotificationTier = "" | "expired" | "1d" | "7d" | "30d";
export type NotificationStatus = "PENDING" | "SENT" | "FAILED" | "SKIPPED";

export interface CertificateNotificationTask {
  task_id: string;
  display_id: string;
  source_type: NotificationSourceType;
  source_id: string;
  source_display_id: string;
  source_name: string;
  certificate_id: string;
  certificate_display_id: string;
  certificate_name: string;
  expiry_date: string | null;
  component_id: string;
  component_display_id: string;
  component_name: string;
  asset_id: string;
  asset_display_id: string;
  asset_name: string;
  type: NotificationChannel;
  tier: NotificationTier;
  status: NotificationStatus;
  external_task_id: string;
  idempotency_key: string;
  sent_at: string;
}

export interface CertificateNotificationFailure {
  id: string;
  source_type: NotificationSourceType;
  source_id: string;
  source_display_id: string;
  source_name: string;
  certificate_id: string;
  certificate_display_id: string;
  certificate_name: string;
  expiry_date: string | null;
  component_id: string;
  component_display_id: string;
  component_name: string;
  asset_id: string;
  asset_display_id: string;
  asset_name: string;
  idempotency_key: string;
  channel: NotificationChannel;
  tier: NotificationTier;
  error_message: string;
  failed_at: string;
}

export interface ScanResult {
  eligible: number;
  queued: number;
  skipped: number;
  failed: number;
  unconfirmed: number;
  incomplete: boolean;
}

export interface SchedulerRunResponse extends MessageResponse {
  summary: ScanResult;
  processed_certificates: number;
}

export interface HRAdminSchedulerRunResponse extends MessageResponse {
  summary: ScanResult;
  processed_records: number;
}

export interface Category {
  category_id: string;
  display_id: string;
  main_category_id: string | null;
  sort_order: number;
  category_name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface MainCategory {
  main_category_id: string;
  display_id: string;
  sort_order: number;
  main_category_name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface CatalogScope {
  scope_id: string;
  display_id: string;
  scope_name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface CatalogScopeMainCategory {
  scope_main_category_id: string;
  display_id: string;
  scope_id: string;
  main_category_id: string;
  sort_order: number;
  main_category_display_id: string;
  main_category_name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface CatalogScopeCategory {
  scope_category_id: string;
  display_id: string;
  scope_id: string;
  main_category_id: string;
  main_category_display_id: string;
  main_category_name: string;
  category_id: string;
  category_display_id: string;
  category_name: string;
  sort_order: number;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface TestType {
  test_id: string;
  display_id: string;
  test_name: string;
  validity_duration: number | null;
  requires_renewal: boolean;
  in_use?: boolean;
  description: string;
}

export interface CompetencyCategoryRule {
  competency_category_id: string;
  category_code: string;
  category_name: string;
  description: string;
  active: boolean;
}

export interface EquipmentType {
  directory_only: boolean;
  equipment_type_id: string;
  display_id: string;
  sort_order: number;
  equipment_type_name: string;
  description: string;
  cover_image_url: string;
  created_at: string;
  updated_at: string;
}

export interface SingleAssetEquipment {
  single_asset_equipment_id: string;
  display_id: string;
  asset_id: string;
  equipment_type_id: string;
  equipment_type_display_id: string;
  equipment_type_name: string;
  equipment_type_description: string;
  self_component_id: string;
  self_component_display_id: string;
  created_at: string;
  updated_at: string;
}

export interface AssetTemplate {
  template_id: string;
  display_id: string;
  template_name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface TemplateComponent {
  template_component_id: string;
  display_id: string;
  template_id: string;
  category_id: string;
  scope_category_id: string;
  position: number;
  name: string;
  description: string;
  serial_number: string;
  manufacturer: string;
  equipment_type: string;
  structure: string;
  model: string;
  class: string;
  class_code: string;
  safety_critical: SafetyCritical;
  location: string;
  assigned_project: string;
  assigned_project_id?: string | null;
  created_at: string;
}

export interface TemplateComponentTest {
  template_component_test_id: string;
  template_component_test_display_id: string;
  template_component_id: string;
  test_id: string;
  position: number;
  created_at: string;
  test_name: string;
  validity_duration: number | null;
  requires_renewal: boolean;
  description: string;
  competency_category_ids: string[];
  allowed_competency_categories: CompetencyCategoryRule[];
}

export interface CertificateUploadAudit {
  uuid: string;
  certificate_id: string;
  file_key: string;
  file_name: string;
  uploaded_by_name: string;
  uploaded_at: string | null;
  competent_person_id: string | null;
  competent_person_name: string;
  competent_person_type: CompetentPersonType | "";
  competency_category_id: string | null;
  competency_category_code: string;
  competency_category_name: string;
  competency_category_description: string;
}

export interface CompetencyCategory {
  competency_category_id: string;
  category_code: string;
  category_name: string;
  description: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompetencyCategoryInput {
  category_code: string;
  category_name: string;
  description: string;
  active: boolean;
}

export interface CompetentPerson {
  competent_person_id: string;
  full_name: string;
  person_type: CompetentPersonType;
  organization: string;
  competency_category_id: string;
  competency_category_code: string;
  competency_category_name: string;
  competency_category_description: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompetentPersonInput {
  full_name: string;
  person_type: CompetentPersonType;
  organization: string;
  competency_category_id: string;
  active: boolean;
}

export interface AssetInput {
  serial_numbers?: string;
  system_class?: string;
  manufacturer?: string;
  model?: string;
  name: string;
  photo: string;
  datasheet: string;
  description: string;
  status: AssetStatus;
  asset_kind: AssetKind;
  equipment_type_id?: string;
  location: string;
  assigned_project?: string;
  assigned_project_id?: string;
  expected_assigned_project_id?: string;
  template_id: string | null;
  single_equipment?: {
    equipment_type_id: string;
    test_type_ids: string[];
  };
}

export interface AssetWorkingHoursInput {
  working_hours: number;
  note: string;
}

export interface AssetMaintenanceUpdateResponse {
  asset: Asset;
  work_orders: WorkOrder[];
}

export interface ComponentInput {
  updated_at?: string;
  asset_id: string;
  category_id: string;
  scope_category_id?: string;
  name: string;
  serial_number: string;
  manufacturer: string;
  description: string;
  location: string;
  assigned_project?: string;
  assigned_project_id?: string;
  expected_assigned_project_id?: string;
  equipment_type: string;
  structure: string;
  model: string;
  class: string;
  class_code: string;
  safety_critical: SafetyCritical;
}

export interface CertificateInput {
  external_number?: string;
  component_id: string;
  certificate_name: string;
  issue_date: string;
  expiry_date: string | null;
  issuing_authority: string;
  test_id: string;
  imca_ref: string;
  imca_d018: string;
  maintenance_notes: string;
  competency_category_ids: string[];
}

export interface PatchCertificateInput {
  expected_renewal_version?: number;
  external_number?: string;
  component_id?: string;
  certificate_name?: string;
  issue_date?: string;
  expiry_date?: string | null;
  issuing_authority?: string;
  test_id?: string;
  imca_ref?: string;
  imca_d018?: string;
  maintenance_notes?: string;
}

export interface UpdatePasswordInput {
  current_password: string;
  new_password: string;
}

export interface AdminUpdateUserPasswordInput {
  new_password: string;
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ResetPasswordInput {
  token: string;
  new_password: string;
}

export interface CreateUserInput {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  role: Role;
  status: UserStatus;
}

export interface UpdateUserInput {
  first_name: string;
  last_name: string;
  email: string;
  role: Role;
  status: UserStatus;
  product_status?: UserStatus;
}

export interface UserAccount {
  product_status?: "ACTIVE" | "SUSPENDED" | "REVOKED";
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: Role;
  status: UserStatus;
  created_at: string;
  updated_at: string;
}

export interface UserManagementAuditLog {
  audit_id: string;
  actor_user_id: string;
  actor_email: string;
  action: string;
  target_user_id: string;
  target_email: string;
  target_role_before: string;
  target_role_after: string;
  details: string;
  ip_address: string;
  created_at: string;
}

export interface Project {
  project_id: string;
  project_name: string;
  description: string;
  status: ProjectStatus;
  created_at: string;
  updated_at: string;
}

export interface ProjectInput {
  updated_at?: string;
  project_name: string;
  description: string;
  status: ProjectStatus;
}

export interface UserProjectAccess {
  access_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  user_role: Role;
  user_status: UserStatus;
  project_id: string;
  project_name: string;
  project_status: ProjectStatus;
  status: ProjectAccessStatus;
  created_at: string;
  updated_at: string;
}

export interface UserProjectAccessInput {
  project_id: string;
  status: ProjectAccessStatus;
}

export interface AssetTemplateInput {
  template_name: string;
  description: string;
}

export interface TemplateComponentInput {
  category_id: string;
  scope_category_id?: string;
  name: string;
  description: string;
  serial_number: string;
  manufacturer: string;
  location: string;
  assigned_project?: string;
  assigned_project_id?: string;
  expected_assigned_project_id?: string;
  equipment_type: string;
  structure: string;
  model: string;
  class: string;
  class_code: string;
  safety_critical: SafetyCritical;
}

export interface ConfigureTemplateComponentItem extends TemplateComponentInput {
  template_component_id?: string;
  test_ids?: string[];
  tests: Array<{
    test_id: string;
    competency_category_ids: string[];
  }>;
}

export interface ConfigureTemplateInput {
  version: number;
  components: ConfigureTemplateComponentItem[];
}

export interface TemplateConfigurationComponent extends TemplateComponent {
  tests: TemplateComponentTest[];
}

export interface MainCategoryInput {
  main_category_name: string;
  description: string;
  sort_order: number;
}

export interface CatalogScopeInput {
  scope_name: string;
  description: string;
}

export interface CatalogScopeMainCategoryInput {
  main_category_name: string;
  description: string;
  sort_order: number;
}

export interface CatalogScopeCategoryInput {
  main_category_id: string;
  category_name: string;
  description: string;
  sort_order: number;
}

export interface CategoryInput {
  main_category_id: string;
  category_name: string;
  description: string;
  sort_order: number;
}

export interface TestTypeInput {
  test_name: string;
  validity_duration: number | null;
  requires_renewal: boolean;
  description: string;
}

export interface EquipmentTypeInput {
  equipment_type_name: string;
  description: string;
  sort_order: number;
  cover_image_url?: string;
}

export interface AssetDashboardData {
  asset: Asset;
  components: ComponentRecord[];
  certificates: Array<Certificate & { component_name: string }>;
  statusCounts: {
    expired: number;
    expiringSoon: number;
    valid: number;
    pending: number;
  };
  urgentCertificates: Array<Certificate & { component_name: string }>;
  latestCertificates: Array<Certificate & { component_name: string }>;
}

export interface ClientCertificate {
  certificate_id: string;
  display_id: string;
  component_id: string;
  certificate_name: string;
  issue_date: string | null;
  expiry_date: string | null;
  issuing_authority: string;
  status: CertificateStatus;
  test_id: string;
  test_name: string;
  test_period_months: number | null;
  test_requires_renewal: boolean;
  imca_ref: string;
  imca_d018: string;
  maintenance_notes: string;
  has_file: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClientComponent {
  quarantined?: boolean;
  component_id: string;
  display_id: string;
  asset_id: string;
  category_id: string | null;
  component_kind: ComponentKind;
  single_asset_equipment_id: string | null;
  main_category_name: string;
  category_name: string;
  name: string;
  serial_number: string;
  manufacturer: string;
  description: string;
  equipment_type: string;
  structure: string;
  model: string;
  class: string;
  class_code: string;
  safety_critical: SafetyCritical;
  location: string;
  assigned_project: string;
  created_at: string;
  updated_at: string;
}

export interface ClientAssetDetail {
  asset: Asset;
  components: ClientComponent[];
  certificates: ClientCertificate[];
}
