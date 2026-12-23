package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	controller "github.com/maisarasherif/asset-management-system/ams-server/controllers"
	"github.com/maisarasherif/asset-management-system/ams-server/maintenance"
	"github.com/maisarasherif/asset-management-system/ams-server/middleware"
	"github.com/riverqueue/river"
)

func SetupProtectedRoutes(router *gin.Engine, pool *pgxpool.Pool) {
	SetupProtectedRoutesWithJobs(router, pool, nil, nil)
}

func SetupProtectedRoutesWithJobs(router *gin.Engine, pool *pgxpool.Pool, riverUIHandler http.Handler, riverClient *river.Client[pgx.Tx]) {

	// ===================Admin-Protected Routes======================================================
	admin := router.Group("/v1")
	admin.Use(middleware.AuthMiddleware(), middleware.ActiveUserMiddleware(pool), middleware.ProductAccessMiddleware(controller.ProductAMS, "ADMIN"))

	// User Routes
	admin.POST("/user", controller.RegisterUser(pool, controller.ProductAMS))
	admin.PUT("/user/:user_id", controller.UpdateUser(pool, controller.ProductAMS))
	admin.PATCH("/user/:user_id", controller.PatchUser(pool, controller.ProductAMS))
	admin.PUT("/user/:user_id/password", controller.AdminUpdateUserPassword(pool, controller.ProductAMS))
	admin.DELETE("/user/:user_id", controller.DeleteUser(pool, controller.ProductAMS))
	admin.GET("/user-management-audit-logs", controller.GetUserManagementAuditLogs(pool, controller.ProductAMS))
	admin.GET("/projects/search", controller.SearchProjects(pool))
	admin.GET("/projects", controller.GetProjects(pool))
	admin.POST("/project", controller.AddProject(pool))
	admin.PUT("/project/:project_id", controller.UpdateProject(pool))
	admin.GET("/user-project-access/search", controller.SearchUserProjectAccess(pool))
	admin.GET("/user-project-access", controller.GetUserProjectAccess(pool))
	admin.POST("/user/:user_id/project-access", controller.UpsertUserProjectAccess(pool))
	admin.PUT("/user-project-access/:access_id", controller.UpdateUserProjectAccess(pool))
	admin.DELETE("/user-project-access/:access_id", controller.DeleteUserProjectAccess(pool))

	// Asset Routes
	admin.POST("/asset", controller.AddAsset(pool))
	admin.PUT("/asset/:asset_id", controller.UpdateAsset(pool))
	admin.PATCH("/asset/:asset_id", controller.PatchAsset(pool))
	admin.DELETE("/asset/:asset_id", controller.DeleteAsset(pool))

	// Component Routes
	admin.POST("/component", controller.AddComponent(pool))
	admin.PUT("/component/:component_id", controller.UpdateComponent(pool))
	admin.PATCH("/component/:component_id", controller.PatchComponent(pool))
	admin.DELETE("/component/:component_id", controller.DeleteComponent(pool))

	// Certificate Routes
	admin.POST("/certificate", controller.AddCertificate(pool))
	admin.PUT("/certificate/:certificate_id", controller.UpdateCertificate(pool))
	admin.PATCH("/certificate/:certificate_id", controller.PatchCertificate(pool))
	admin.DELETE("/certificate/:certificate_id", controller.DeleteCertificate(pool))
	admin.POST("/certificate/:certificate_id/archive", controller.ArchiveCertificate(pool))
	admin.POST("/certificate/:certificate_id/file", controller.UploadCertificateFile(pool))
	admin.POST("/certificate/:certificate_id/external-renewal", controller.RenewExternalCertificate(pool))

	// Main Category Routes
	admin.POST("/main-category", controller.AddMainCategory(pool))
	admin.PUT("/main-category/:main_category_id", controller.UpdateMainCategory(pool))
	admin.PATCH("/main-category/:main_category_id", controller.PatchMainCategory(pool))
	admin.DELETE("/main-category/:main_category_id", controller.DeleteMainCategory(pool))

	// Catalog Scope Routes
	admin.POST("/catalog-scope", controller.AddCatalogScope(pool))
	admin.PUT("/catalog-scope/:scope_id", controller.UpdateCatalogScope(pool))
	admin.POST("/catalog-scope/:scope_id/duplicate", controller.DuplicateCatalogScope(pool))
	admin.DELETE("/catalog-scope/:scope_id", controller.DeleteCatalogScope(pool))
	admin.POST("/catalog-scope/:scope_id/main-category", controller.AddCatalogScopeMainCategory(pool))
	admin.PUT("/catalog-scope-main-category/:scope_main_category_id", controller.UpdateCatalogScopeMainCategory(pool))
	admin.DELETE("/catalog-scope-main-category/:scope_main_category_id", controller.DeleteCatalogScopeMainCategory(pool))
	admin.POST("/catalog-scope/:scope_id/category", controller.AddCatalogScopeCategory(pool))
	admin.PUT("/catalog-scope-category/:scope_category_id", controller.UpdateCatalogScopeCategory(pool))
	admin.DELETE("/catalog-scope-category/:scope_category_id", controller.DeleteCatalogScopeCategory(pool))

	// Category Routes
	admin.POST("/category", controller.AddCategory(pool))
	admin.PUT("/category/:category_id", controller.UpdateCategory(pool))
	admin.PATCH("/category/:category_id", controller.PatchCategory(pool))
	admin.DELETE("/category/:category_id", controller.DeleteCategory(pool))

	// Test Type Routes
	admin.POST("/test-type", controller.AddTestType(pool))
	admin.PUT("/test-type/:test_id", controller.UpdateTestType(pool))
	admin.PATCH("/test-type/:test_id", controller.PatchTestType(pool))
	admin.DELETE("/test-type/:test_id", controller.DeleteTestType(pool))

	// Equipment Type Routes
	admin.POST("/equipment-type", controller.AddEquipmentType(pool))
	admin.PUT("/equipment-type/:equipment_type_id", controller.UpdateEquipmentType(pool))
	admin.PATCH("/equipment-type/:equipment_type_id", controller.PatchEquipmentType(pool))
	admin.DELETE("/equipment-type/:equipment_type_id", controller.DeleteEquipmentType(pool))

	// Competency Routes
	admin.GET("/competency-categories", controller.GetCompetencyCategories(pool))
	admin.POST("/competency-category", controller.AddCompetencyCategory(pool))
	admin.PUT("/competency-category/:competency_category_id", controller.UpdateCompetencyCategory(pool))
	admin.GET("/competent-persons", controller.GetCompetentPersons(pool))
	admin.POST("/competent-person", controller.AddCompetentPerson(pool))
	admin.PUT("/competent-person/:competent_person_id", controller.UpdateCompetentPerson(pool))

	// Template Routes
	admin.POST("/template", controller.AddTemplate(pool))
	admin.PUT("/template/:template_id", controller.UpdateTemplate(pool))
	admin.PUT("/template/:template_id/configuration", controller.ConfigureTemplate(pool))
	admin.DELETE("/template/:template_id", controller.DeleteTemplate(pool))

	// Template Component Routes
	admin.POST("/template/:template_id/component", controller.AddTemplateComponent(pool))
	admin.PUT("/template-component/:template_component_id", controller.UpdateTemplateComponent(pool))
	admin.DELETE("/template-component/:template_component_id", controller.DeleteTemplateComponent(pool))

	// Template Component Test Routes
	admin.POST("/template-component/:template_component_id/test", controller.AddTemplateComponentTest(pool))
	admin.DELETE("/template-component-test/:template_component_test_id", controller.DeleteTemplateComponentTest(pool))

	service := maintenance.Service{Pool: pool, River: riverClient}
	maintenanceAPI := controller.MaintenanceController{Service: service}

	// ===================Authenticated Account Routes======================================================
	account := router.Group("/v1")
	account.Use(middleware.AuthMiddleware(), middleware.ActiveUserMiddleware(pool))
	account.GET("/session", controller.GetSession())
	account.GET("/platform/products", controller.GetPlatformProducts())
	account.PUT("/account/password", controller.UpdatePassword(pool))
	amsAccount := account.Group("", middleware.ProductAccessMiddleware(controller.ProductAMS, "ADMIN", "USER"))
	amsAccount.GET("/account/signing-profile", controller.GetOwnSigningProfile(pool))
	amsAccount.PUT("/account/signing-profile", controller.UpdateOwnSigningProfile(pool))
	amsAccount.POST("/account/signing-profile/signature", controller.UploadOwnSignature(pool))
	amsAccount.GET("/account/signing-profile/signatures/:signature_id/file", controller.GetOwnSignatureImage(pool))
	amsAccount.GET("/competent-person/:competent_person_id/signing-profile", controller.GetCompetentSigningProfile(pool))
	amsAccount.POST("/competent-person/:competent_person_id/signing-profile/signature", controller.UploadCompetentSignature(pool))
	amsAccount.GET("/competent-person/:competent_person_id/signing-profile/signatures/:signature_id/file", controller.GetCompetentSignatureImage(pool))
	amsAccount.GET("/user/:user_id/signing-profile", controller.GetAdminSigningProfile(pool))
	amsAccount.PUT("/user/:user_id/signing-profile", controller.AssignAdminSigningCategory(pool))
	amsAccount.GET("/certificate/:certificate_id/generated-signers", controller.ListGeneratedSigners(pool))
	amsAccount.GET("/certificate/:certificate_id/generated-signers/search", controller.SearchGeneratedSigners(pool))
	amsAccount.POST("/certificate/:certificate_id/generated-signer", controller.ResolveGeneratedSigner(pool))
	amsAccount.POST("/certificate/:certificate_id/generated-preview", controller.PrepareCertificatePreview(pool))
	amsAccount.POST("/certificate/:certificate_id/generated-preview/validate", controller.ValidateCertificatePreview(pool))
	amsAccount.POST("/certificate/:certificate_id/generated-issuance", controller.ApproveGeneratedCertificate(pool))
	amsAccount.POST("/certificate/:certificate_id/issuances/:issuance_id/retry", controller.RecoverCertificateIssuance(pool, "retry"))
	amsAccount.POST("/certificate/:certificate_id/issuances/:issuance_id/abandon", controller.RecoverCertificateIssuance(pool, "abandon"))
	amsAccount.POST("/certificate/:certificate_id/issuances/:issuance_id/cleanup", controller.RecoverCertificateIssuance(pool, "cleanup"))
	account.POST("/logout", controller.LogoutUser(pool))

	platformAdmin := router.Group("/v1/platform")
	platformAdmin.Use(
		middleware.AuthMiddleware(),
		middleware.ActiveUserMiddleware(pool),
		middleware.SuperAdminMiddleware(),
	)
	platformAdmin.GET("/product-access", controller.GetProductAccess(pool))
	platformAdmin.POST("/product-access", controller.UpsertProductAccess(pool))
	platformAdmin.DELETE("/product-access/:access_id", controller.DeleteProductAccess(pool))

	// ===================Protected Staff Routes======================================================
	protected := router.Group("/v1")
	protected.Use(middleware.AuthMiddleware(), middleware.ActiveUserMiddleware(pool), middleware.ProductAccessMiddleware(controller.ProductAMS, "ADMIN", "USER"))

	amsAccount.PATCH("/asset/:asset_id/working-hours", controller.RequireMaintenanceRole(false), controller.UpdateAssetWorkingHours(service))
	work := amsAccount.Group("/maintenance", controller.RequireMaintenanceRole(false))
	work.GET("/work-orders", maintenanceAPI.WorkOrders)
	work.POST("/work-orders", maintenanceAPI.Raise)
	work.GET("/work-orders/:order_id", maintenanceAPI.WorkOrder)
	work.POST("/work-orders/:order_id/assign", maintenanceAPI.OrderAction("assign"))
	work.POST("/work-orders/:order_id/start", maintenanceAPI.OrderAction("start"))
	work.POST("/work-orders/:order_id/complete", maintenanceAPI.OrderAction("complete"))
	work.POST("/work-orders/:order_id/cancel", maintenanceAPI.OrderAction("cancel"))
	work.GET("/technicians", maintenanceAPI.Technicians)
	work.GET("/plans", maintenanceAPI.Plans)
	work.GET("/quarantine", maintenanceAPI.Quarantines)
	work.POST("/quarantine", maintenanceAPI.Tag)
	work.GET("/quarantine/:quarantine_id/blockers", maintenanceAPI.Blockers)
	work.GET("/quarantine/:quarantine_id/reports", maintenanceAPI.QuarantineReports)
	work.GET("/stores", maintenanceAPI.Stores)
	work.GET("/stores/:store_id/stock", maintenanceAPI.Stock)
	work.GET("/stores/:store_id/stock/:part_id/changes", maintenanceAPI.StockChanges)
	work.GET("/usage", maintenanceAPI.Usage)
	work.POST("/work-orders/:order_id/usage", maintenanceAPI.RecordUsage)
	work.PATCH("/usage/:usage_id", maintenanceAPI.CorrectUsage)

	settings := amsAccount.Group("/maintenance", controller.RequireMaintenanceRole(true))
	settings.POST("/plans", maintenanceAPI.SavePlan(false))
	settings.PUT("/plans/:plan_id", maintenanceAPI.SavePlan(true))
	settings.POST("/scan", maintenanceAPI.Scan)
	settings.POST("/quarantine/:quarantine_id/release", maintenanceAPI.Release)
	settings.POST("/stores", maintenanceAPI.AddStore)
	settings.POST("/parts", maintenanceAPI.AddPart)
	settings.PUT("/stores/:store_id/stock/:part_id", maintenanceAPI.SaveStock)

	// User Routes
	admin.GET("/users", controller.GetUsers(pool, controller.ProductAMS))
	admin.GET("/user/:user_id", controller.GetUser(pool, controller.ProductAMS))

	// Asset Routes
	protected.GET("/assets", controller.GetAssets(pool))
	protected.GET("/equipment-showcase/types", controller.GetEquipmentShowcaseTypes(pool))
	protected.GET("/equipment-showcase/overview", controller.GetEquipmentShowcaseOverview(pool))
	protected.GET("/asset/:asset_id", controller.GetAsset(pool))
	protected.GET("/asset/:asset_id/single-equipment", controller.GetSingleAssetEquipment(pool))
	protected.GET("/asset/:asset_id/certificate-summary", controller.GetAssetCertificateSummary(pool, false))
	protected.GET("/asset/:asset_id/component-categories", controller.SearchAssetComponentCategories(pool, false))
	protected.GET("/asset/:asset_id/component-certificate-sheet", controller.GetAssetComponentCertificateSheetPDF(pool))

	// Component Routes
	protected.GET("/components", controller.GetComponents(pool))
	protected.GET("/component/:component_id", controller.GetComponent(pool))
	protected.GET("/components/asset/:asset_id", controller.GetComponentsByAsset(pool))

	// Certificate Routes
	protected.GET("/certificates", controller.GetCertificates(pool))
	protected.GET("/certificate/:certificate_id", controller.GetCertificate(pool))
	protected.GET("/certificates/component/:component_id", controller.GetCertificatesByComponent(pool))
	protected.GET("/certificates/expiring", controller.GetExpiringCertificates(pool))
	protected.GET("/certificates/dashboard", controller.GetCertificatesWithContext(pool))
	protected.GET("/certificates/report", controller.GetCertificatesReportPDF(pool))
	protected.GET("/certificate/:certificate_id/file", controller.GetCertificateFile(pool))
	protected.GET("/certificate/:certificate_id/uploads", controller.GetCertificateUploadAudit(pool))
	protected.GET("/certificate/:certificate_id/issuances", controller.GetCertificateIssuances(pool))
	protected.GET("/certificate/:certificate_id/history", controller.GetCertificateHistory(pool))
	protected.GET("/certificate/:certificate_id/history/:history_id/file", controller.GetCertificateHistoryFile(pool))
	protected.GET("/certificate/:certificate_id/issuances/:issuance_id", controller.GetCertificateIssuance(pool))
	protected.GET("/certificate/:certificate_id/issuances/:issuance_id/file", controller.GetCertificateIssuanceFile(pool))
	protected.GET("/certificate/:certificate_id/uploads/:upload_id/file", controller.GetCertificateUploadFile(pool))

	// Main Category Routes
	protected.GET("/main-categories", controller.GetMainCategories(pool))
	protected.GET("/main-category/:main_category_id", controller.GetMainCategory(pool))

	// Catalog Scope Routes
	protected.GET("/catalog-scopes/search", controller.SearchCatalogScopes(pool))
	protected.GET("/catalog-scopes", controller.GetCatalogScopes(pool))
	protected.GET("/catalog-scopes/default", controller.GetDefaultCatalogScope(pool))
	protected.GET("/catalog-scope/:scope_id/main-categories", controller.GetCatalogScopeMainCategories(pool))
	protected.GET("/catalog-scope/:scope_id/categories", controller.GetCatalogScopeCategories(pool))

	// Category Routes
	protected.GET("/categories", controller.GetCategories(pool))
	protected.GET("/category/:category_id", controller.GetCategory(pool))
	protected.GET("/categories/main/:main_category_id", controller.GetCategoriesByMainCategory(pool))

	// Test Type Routes
	protected.GET("/test-types/search", controller.SearchTestTypes(pool))
	protected.GET("/test-types", controller.GetTestTypes(pool))

	// Equipment Type Routes
	protected.GET("/equipment-types", controller.GetEquipmentTypes(pool))
	protected.GET("/equipment-type/:equipment_type_id", controller.GetEquipmentType(pool))

	// Competency Routes
	protected.GET("/competency-categories/active", controller.GetActiveCompetencyCategories(pool))
	protected.GET("/competent-persons/active", controller.GetActiveCompetentPersons(pool))
	protected.GET("/competent-persons/active/search", controller.SearchActiveCompetentPersons(pool))

	// Template Routes
	protected.GET("/templates/search", controller.SearchAssetTemplates(pool))
	protected.GET("/templates", controller.GetTemplates(pool))
	protected.GET("/template/:template_id", controller.GetTemplate(pool))
	protected.GET("/template/:template_id/configuration", controller.GetTemplateConfiguration(pool))
	protected.GET("/template/:template_id/components", controller.GetTemplateComponents(pool))
	protected.GET("/template-component/:template_component_id/tests", controller.GetTemplateComponentTests(pool))

	// ===================Client Routes======================================================
	client := router.Group("/v1/client")
	client.Use(middleware.AuthMiddleware(), middleware.ActiveUserMiddleware(pool), middleware.ProductAccessMiddleware(controller.ProductAMS, "CLIENT"))

	client.GET("/assets", controller.GetClientAssets(pool))
	client.GET("/asset/:asset_id", controller.GetClientAsset(pool))
	client.GET("/asset/:asset_id/certificate-summary", controller.GetAssetCertificateSummary(pool, true))
	client.GET("/asset/:asset_id/component-categories", controller.SearchAssetComponentCategories(pool, true))
	client.GET("/asset/:asset_id/certificates", controller.SearchClientAssetCertificates(pool))
	client.GET("/asset/:asset_id/components", controller.SearchClientAssetComponents(pool))
	client.GET("/asset/:asset_id/certificate-types", controller.SearchClientAssetCertificateTypes(pool))
	client.GET("/certificate/:certificate_id/file", controller.GetClientCertificateFile(pool))

	scheduler := router.Group("/v1")
	scheduler.Use(
		middleware.AuthMiddleware(),
		middleware.ActiveUserMiddleware(pool),
		middleware.SuperAdminMiddleware(),
	)
	scheduler.GET("/scheduler/certificate-notifications", controller.GetCertificateNotificationTasks(pool))
	scheduler.GET("/scheduler/notification-failures", controller.GetCertificateNotificationFailures(pool))
	scheduler.POST("/scheduler/run", controller.RunCertificateExpiryScheduler(pool, riverClient))
	scheduler.POST("/scheduler/hr-admin/run", controller.RunHRAdminReminderScheduler(pool, riverClient))

	hrRead := router.Group("/v1/hr-admin")
	hrRead.Use(
		middleware.AuthMiddleware(),
		middleware.ActiveUserMiddleware(pool),
		middleware.ProductAccessMiddleware(controller.ProductHRAdmin, "ADMIN", "USER", "VIEWER"),
	)
	hrRead.GET("/persons", controller.GetHRAdminPersons(pool))
	hrRead.GET("/departments", controller.GetHRAdminDepartments(pool))
	hrRead.GET("/vehicles", controller.GetHRAdminVehicles(pool))
	hrRead.GET("/companies", controller.GetHRAdminCompanies(pool))
	hrRead.GET("/compliance-record-types", controller.GetComplianceRecordTypes(pool))
	hrRead.GET("/overview", controller.GetHRAdminOverview(pool))
	hrRead.GET("/renewal-queue", controller.GetHRAdminRenewalQueue(pool))
	hrRead.GET("/compliance-records", controller.GetComplianceRecords(pool))
	hrRead.GET("/compliance-records/:record_id/file", controller.GetComplianceRecordFile(pool))
	hrRead.GET("/compliance-records/:record_id/versions", controller.GetComplianceRecordVersions(pool))
	hrRead.GET("/notification-configuration", controller.GetHRAdminNotificationConfiguration(pool))

	hrWrite := router.Group("/v1/hr-admin")
	hrWrite.Use(
		middleware.AuthMiddleware(),
		middleware.ActiveUserMiddleware(pool),
		middleware.ProductAccessMiddleware(controller.ProductHRAdmin, "ADMIN", "USER"),
	)
	hrWrite.POST("/persons", controller.CreateHRAdminPerson(pool))
	hrWrite.PUT("/persons/:person_id", controller.UpdateHRAdminPerson(pool))
	hrWrite.POST("/vehicles", controller.CreateHRAdminVehicle(pool))
	hrWrite.PUT("/vehicles/:vehicle_id", controller.UpdateHRAdminVehicle(pool))
	hrWrite.POST("/companies", controller.CreateHRAdminCompany(pool))
	hrWrite.PUT("/companies/:company_id", controller.UpdateHRAdminCompany(pool))
	hrWrite.POST("/compliance-record-documents", controller.UploadComplianceRecordDocument(pool))
	hrWrite.POST("/compliance-records", controller.CreateComplianceRecord(pool, riverClient))
	hrWrite.POST("/compliance-records/:record_id/versions", controller.RenewComplianceRecord(pool, riverClient))
	hrWrite.GET("/compliance-records/:record_id/current-version", controller.GetComplianceVersionForEdit(pool))
	hrWrite.PUT("/compliance-records/:record_id/current-version", controller.SaveComplianceVersion(pool, riverClient))
	hrWrite.GET("/compliance-records/:record_id/document-number", controller.GetComplianceDocumentNumber(pool))
	hrWrite.PUT("/compliance-records/:record_id/versions/:version_id/document-number", controller.CorrectComplianceDocumentNumber(pool))
	hrWrite.GET("/training-matrix", controller.GetHRTrainingMatrixOptions(pool))
	hrWrite.POST("/training-matrix/preview", controller.PreviewHRTrainingMatrix(pool))

	hrAdmin := router.Group("/v1/hr-admin")
	hrAdmin.Use(
		middleware.AuthMiddleware(),
		middleware.ActiveUserMiddleware(pool),
		middleware.ProductAccessMiddleware(controller.ProductHRAdmin, "ADMIN"),
	)
	hrAdmin.GET("/users", controller.GetUsers(pool, controller.ProductHRAdmin))
	hrAdmin.POST("/users", controller.RegisterUser(pool, controller.ProductHRAdmin))
	hrAdmin.GET("/users/:user_id", controller.GetUser(pool, controller.ProductHRAdmin))
	hrAdmin.PUT("/users/:user_id", controller.UpdateUser(pool, controller.ProductHRAdmin))
	hrAdmin.PATCH("/users/:user_id", controller.PatchUser(pool, controller.ProductHRAdmin))
	hrAdmin.DELETE("/users/:user_id", controller.DeleteUser(pool, controller.ProductHRAdmin))
	hrAdmin.PUT("/users/:user_id/password", controller.AdminUpdateUserPassword(pool, controller.ProductHRAdmin))
	hrAdmin.GET("/user-management-audit-logs", controller.GetUserManagementAuditLogs(pool, controller.ProductHRAdmin))
	hrAdmin.PATCH("/persons/:person_id/archive", controller.ChangeHRAdminSubjectLifecycle(pool, "PERSON", "person_id", false))
	hrAdmin.PATCH("/vehicles/:vehicle_id/archive", controller.ChangeHRAdminSubjectLifecycle(pool, "VEHICLE", "vehicle_id", false))
	hrAdmin.PATCH("/companies/:company_id/archive", controller.ChangeHRAdminSubjectLifecycle(pool, "COMPANY", "company_id", false))
	hrAdmin.DELETE("/persons/:person_id", controller.ChangeHRAdminSubjectLifecycle(pool, "PERSON", "person_id", true))
	hrAdmin.DELETE("/vehicles/:vehicle_id", controller.ChangeHRAdminSubjectLifecycle(pool, "VEHICLE", "vehicle_id", true))
	hrAdmin.DELETE("/companies/:company_id", controller.ChangeHRAdminSubjectLifecycle(pool, "COMPANY", "company_id", true))
	hrAdmin.POST("/compliance-record-types", controller.CreateComplianceRecordType(pool))
	hrAdmin.PUT("/compliance-record-types/:record_type_id", controller.UpdateComplianceRecordType(pool))
	hrAdmin.PATCH("/compliance-records/:record_id/archive", controller.ArchiveComplianceRecord(pool))
	hrAdmin.DELETE("/compliance-records/:record_id", controller.DeleteArchivedComplianceRecord(pool, riverClient))
	hrAdmin.PUT("/notification-configuration", controller.UpdateHRAdminNotificationConfiguration(pool))
	hrAdmin.PUT("/reminder-policy", controller.UpdateHRAdminReminderPolicy(pool))
	hrAdmin.GET("/scheduler/notification-tasks", controller.GetHRAdminNotificationTasks(pool))
	hrAdmin.GET("/scheduler/notification-failures", controller.GetHRAdminNotificationFailures(pool))
	hrAdmin.POST("/scheduler/run", controller.RunHRAdminReminderScheduler(pool, riverClient))

	if riverUIHandler != nil {
		jobs := router.Group("/v1/admin/jobs")
		jobs.Use(
			middleware.AuthMiddleware(),
			middleware.ActiveUserMiddleware(pool),
			middleware.SuperAdminMiddleware(),
		)
		jobs.Any("", gin.WrapH(riverUIHandler))
		jobs.Any("/*path", gin.WrapH(riverUIHandler))
	}
}
