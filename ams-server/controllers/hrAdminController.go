package controllers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
	"github.com/riverqueue/river"
)

var (
	errHRAdminDepartmentRequired = errors.New("department is required")
	errHRAdminDepartmentInvalid  = errors.New("department must be selected from HR/Admin departments")
)

func int4Value(value *int32) pgtype.Int4 {
	if value == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: *value, Valid: true}
}

func defaultReminderPolicyDays(days []int32) []int32 {
	if len(days) == 0 {
		return []int32{30, 7, 1}
	}
	return days
}

func recordTypeReminderPolicyDays(days []int32) []int32 {
	if len(days) == 0 {
		return []int32{}
	}
	return days
}

func validateReminderPolicyDays(days []int32) error {
	for _, day := range days {
		if day < 0 || day > 3650 {
			return errors.New("reminder days must be between 0 and 3650")
		}
	}
	return nil
}

func validateHRAdminDepartment(ctx context.Context, queries *db.Queries, department string) error {
	if department == "" {
		return errHRAdminDepartmentRequired
	}
	if _, err := queries.GetActiveHRAdminDepartmentByName(ctx, department); err != nil {
		if err == pgx.ErrNoRows {
			return errHRAdminDepartmentInvalid
		}
		return err
	}
	return nil
}

func validateComplianceRecordTypeInput(input dto.ComplianceRecordTypeInput) error {
	if input.RenewalBehavior == "ONE_TIME" && input.DefaultValidityMonths != nil {
		return errors.New("default validity duration must be omitted for one-time compliance record types")
	}
	return nil
}

func validateComplianceVersionInput(recordType db.ComplianceRecordType, issueDate, expiryDate *time.Time, documentFile string) error {
	if recordType.RenewalBehavior == "RENEWABLE" && expiryDate == nil {
		return errors.New("expiry date is required for renewable compliance record types")
	}
	if recordType.RequiresDocument && documentFile == "" {
		return errors.New("document file is required for this compliance record type")
	}
	if issueDate != nil && expiryDate != nil && utils.DubaiDocumentDate(*expiryDate) <= utils.DubaiDocumentDate(*issueDate) {
		return errors.New("expiry date must be after issue date")
	}
	return nil
}

func validateActiveHRAdminSubject(ctx context.Context, queries *db.Queries, subjectType string, subjectID uuid.UUID) error {
	_, status, err := lockHRAdminSubject(ctx, queries, subjectType, subjectID)
	if err != nil {
		return err
	}
	if status != "ACTIVE" {
		return errors.New(strings.ToLower(subjectType) + " is archived")
	}
	return nil
}

func GetHRAdminPersons(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		status := filters.Enum("status", "ACTIVE", "ARCHIVED")
		facet := filters.Text("department")
		if !filters.Valid() {
			return
		}
		people, err := queries.GetHRAdminPersonsPaginated(ctx, db.GetHRAdminPersonsPaginatedParams{Search: search, StatusFilter: status, Facet: facet, PageLimit: limit, PageOffset: offset})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin persons"})
			return
		}
		total, err := queries.CountHRAdminPersons(ctx, db.CountHRAdminPersonsParams{Search: search, StatusFilter: status, Facet: facet})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count HR/Admin persons"})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: people, Meta: utils.BuildMeta(query, total)})
	}
}

func GetHRAdminDepartments(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		departments, err := db.New(pool).GetHRAdminDepartments(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin departments"})
			return
		}
		c.JSON(http.StatusOK, dto.NormalizeListData(departments))
	}
}

func CreateHRAdminPerson(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.HRAdminPersonInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		queries := db.New(pool)
		if err := validateHRAdminDepartment(ctx, queries, input.Department); err != nil {
			if errors.Is(err, errHRAdminDepartmentRequired) || errors.Is(err, errHRAdminDepartmentInvalid) {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate HR/Admin department"})
			return
		}
		person, err := queries.CreateHRAdminPerson(ctx, db.CreateHRAdminPersonParams{
			PersonCode: input.PersonCode,
			FullName:   input.FullName,
			Department: input.Department,
			RoleTitle:  input.RoleTitle,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "person code is already in use"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create HR/Admin person"})
			return
		}
		c.JSON(http.StatusCreated, person)
	}
}

func UpdateHRAdminPerson(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		personID, ok := utils.ParseUUIDParam(c, "person_id")
		if !ok {
			return
		}
		var input dto.HRAdminPersonInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		queries := db.New(pool)
		if err := validateHRAdminDepartment(ctx, queries, input.Department); err != nil {
			if errors.Is(err, errHRAdminDepartmentRequired) || errors.Is(err, errHRAdminDepartmentInvalid) {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate HR/Admin department"})
			return
		}
		if input.UpdatedAt.IsZero() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Missing update timestamp. Reopen the form and try again."})
			return
		}
		rows, err := queries.UpdateHRAdminPerson(ctx, db.UpdateHRAdminPersonParams{ExpectedUpdatedAt: input.UpdatedAt,
			PersonCode: input.PersonCode,
			FullName:   input.FullName,
			Department: input.Department,
			RoleTitle:  input.RoleTitle,
			PersonID:   personID,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "person code is already in use"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update HR/Admin person"})
			return
		}
		if rows == 0 {
			current, readErr := db.New(pool).GetHRAdminPersonByID(ctx, personID)
			if errors.Is(readErr, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "HR/Admin person not found"})
				return
			}
			if readErr != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not check record status."})
				return
			}
			if current.Status != "ACTIVE" {
				c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This person is archived and read-only."})
				return
			}
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "HR/Admin person updated successfully"})
	}
}

func GetHRAdminVehicles(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		status := filters.Enum("status", "ACTIVE", "ARCHIVED")
		facet := filters.Text("make")
		if !filters.Valid() {
			return
		}
		vehicles, err := queries.GetHRAdminVehiclesPaginated(ctx, db.GetHRAdminVehiclesPaginatedParams{Search: search, StatusFilter: status, Facet: facet, PageLimit: limit, PageOffset: offset})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin vehicles"})
			return
		}
		total, err := queries.CountHRAdminVehicles(ctx, db.CountHRAdminVehiclesParams{Search: search, StatusFilter: status, Facet: facet})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count HR/Admin vehicles"})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: vehicles, Meta: utils.BuildMeta(query, total)})
	}
}

func CreateHRAdminVehicle(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.HRAdminVehicleInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		vehicle, err := db.New(pool).CreateHRAdminVehicle(ctx, db.CreateHRAdminVehicleParams{
			PlateNumber: input.PlateNumber,
			Make:        input.Make,
			Model:       input.Model,
			VehicleYear: int4Value(input.VehicleYear),
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "plate number is already in use"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create HR/Admin vehicle"})
			return
		}
		c.JSON(http.StatusCreated, vehicle)
	}
}

func UpdateHRAdminVehicle(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		vehicleID, ok := utils.ParseUUIDParam(c, "vehicle_id")
		if !ok {
			return
		}
		var input dto.HRAdminVehicleInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		if input.UpdatedAt.IsZero() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Missing update timestamp. Reopen the form and try again."})
			return
		}
		rows, err := db.New(pool).UpdateHRAdminVehicle(ctx, db.UpdateHRAdminVehicleParams{ExpectedUpdatedAt: input.UpdatedAt,
			PlateNumber: input.PlateNumber,
			Make:        input.Make,
			Model:       input.Model,
			VehicleYear: int4Value(input.VehicleYear),
			VehicleID:   vehicleID,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "plate number is already in use"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update HR/Admin vehicle"})
			return
		}
		if rows == 0 {
			current, readErr := db.New(pool).GetHRAdminVehicleByID(ctx, vehicleID)
			if errors.Is(readErr, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "HR/Admin vehicle not found"})
				return
			}
			if readErr != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not check record status."})
				return
			}
			if current.Status != "ACTIVE" {
				c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This vehicle is archived and read-only."})
				return
			}
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "HR/Admin vehicle updated successfully"})
	}
}

func GetHRAdminCompanies(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		status := filters.Enum("status", "ACTIVE", "ARCHIVED")
		facet := filters.Enum("company_kind", "LEGAL_ENTITY", "OFFICE", "STAFF_HOUSING", "WAREHOUSE", "YARD", "OTHER")
		if !filters.Valid() {
			return
		}
		companies, err := queries.GetHRAdminCompaniesPaginated(ctx, db.GetHRAdminCompaniesPaginatedParams{Search: search, StatusFilter: status, Facet: facet, PageLimit: limit, PageOffset: offset})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin companies"})
			return
		}
		total, err := queries.CountHRAdminCompanies(ctx, db.CountHRAdminCompaniesParams{Search: search, StatusFilter: status, Facet: facet})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count HR/Admin companies"})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: companies, Meta: utils.BuildMeta(query, total)})
	}
}

func CreateHRAdminCompany(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.HRAdminCompanyInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		company, err := db.New(pool).CreateHRAdminCompany(ctx, db.CreateHRAdminCompanyParams{
			CompanyCode: input.CompanyCode,
			CompanyName: input.CompanyName,
			CompanyKind: input.CompanyKind,
			Location:    input.Location,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "company code is already in use"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create HR/Admin company"})
			return
		}
		c.JSON(http.StatusCreated, company)
	}
}

func UpdateHRAdminCompany(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		companyID, ok := utils.ParseUUIDParam(c, "company_id")
		if !ok {
			return
		}
		var input dto.HRAdminCompanyInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		if input.UpdatedAt.IsZero() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Missing update timestamp. Reopen the form and try again."})
			return
		}
		rows, err := db.New(pool).UpdateHRAdminCompany(ctx, db.UpdateHRAdminCompanyParams{ExpectedUpdatedAt: input.UpdatedAt,
			CompanyCode: input.CompanyCode,
			CompanyName: input.CompanyName,
			CompanyKind: input.CompanyKind,
			Location:    input.Location,
			CompanyID:   companyID,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "company code is already in use"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update HR/Admin company"})
			return
		}
		if rows == 0 {
			current, readErr := db.New(pool).GetHRAdminCompanyByID(ctx, companyID)
			if errors.Is(readErr, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "HR/Admin company not found"})
				return
			}
			if readErr != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not check record status."})
				return
			}
			if current.Status != "ACTIVE" {
				c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This company is archived and read-only."})
				return
			}
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "HR/Admin company updated successfully"})
	}
}

func GetComplianceRecordTypes(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		subjectType := filters.Enum("subject_type", "PERSON", "VEHICLE", "COMPANY")
		status := filters.Enum("status", "ACTIVE", "INACTIVE")
		recordTypeID := filters.UUID("record_type_id")
		if !filters.Valid() {
			return
		}
		recordTypes, err := queries.GetComplianceRecordTypesPaginated(ctx, db.GetComplianceRecordTypesPaginatedParams{
			Search: search, SubjectTypeFilter: subjectType, StatusFilter: status, RecordTypeFilter: recordTypeID, PageLimit: limit, PageOffset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance record types"})
			return
		}
		total, err := queries.CountComplianceRecordTypes(ctx, db.CountComplianceRecordTypesParams{Search: search, SubjectTypeFilter: subjectType, StatusFilter: status, RecordTypeFilter: recordTypeID})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count compliance record types"})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: recordTypes, Meta: utils.BuildMeta(query, total)})
	}
}

func CreateComplianceRecordType(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.ComplianceRecordTypeInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		if err := validateComplianceRecordTypeInput(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		recordType, err := db.New(pool).CreateComplianceRecordType(ctx, db.CreateComplianceRecordTypeParams{
			SubjectType:           input.SubjectType,
			TypeName:              input.TypeName,
			RenewalBehavior:       input.RenewalBehavior,
			DefaultValidityMonths: int4Value(input.DefaultValidityMonths),
			ReminderPolicyDays:    recordTypeReminderPolicyDays(input.ReminderPolicyDays),
			RequiresDocument:      input.RequiresDocument,
			Active:                input.Active,
			Description:           input.Description,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "compliance record type is already in use for this subject type"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create compliance record type"})
			return
		}
		c.JSON(http.StatusCreated, recordType)
	}
}

func UpdateComplianceRecordType(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		recordTypeID, ok := utils.ParseUUIDParam(c, "record_type_id")
		if !ok {
			return
		}
		var input dto.ComplianceRecordTypeInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		if err := validateComplianceRecordTypeInput(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin compliance record type update"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)
		// Serialize the rule check with records being assigned to this type.
		existing, err := queries.GetComplianceRecordTypeForUpdate(ctx, recordTypeID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "compliance record type not found"})
			} else {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load compliance record type"})
			}
			return
		}
		subjectChanged := existing.SubjectType != input.SubjectType
		if subjectChanged || existing.RenewalBehavior != input.RenewalBehavior {
			inUse, err := queries.ComplianceRecordTypeIsInUse(ctx, recordTypeID)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to check whether the compliance record type is in use"})
				return
			}
			if inUse {
				message := "This record type is in use. Create a new type to change its renewal behavior."
				if subjectChanged {
					message = "This record type is in use. Create a new type to change its subject type."
				}
				c.JSON(http.StatusConflict, gin.H{"error": message})
				return
			}
		}
		_, err = queries.UpdateComplianceRecordType(ctx, db.UpdateComplianceRecordTypeParams{
			RecordTypeID:          recordTypeID,
			SubjectType:           input.SubjectType,
			TypeName:              input.TypeName,
			RenewalBehavior:       input.RenewalBehavior,
			DefaultValidityMonths: int4Value(input.DefaultValidityMonths),
			ReminderPolicyDays:    recordTypeReminderPolicyDays(input.ReminderPolicyDays),
			RequiresDocument:      input.RequiresDocument,
			Active:                input.Active,
			Description:           input.Description,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "compliance record type is already in use for this subject type"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update compliance record type"})
			return
		}
		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit compliance record type update"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "compliance record type updated successfully"})
	}
}

func GetComplianceRecords(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)
		filters := utils.ReadListFilters(c)
		subjectType := filters.Enum("subject_type", "PERSON", "VEHICLE", "COMPANY")
		subjectID := filters.UUID("subject_id")
		recordTypeID := filters.UUID("record_type_id")
		status := filters.Enum("status", "ACTIVE", "ARCHIVED")
		expiry := filters.Enum("expiry_status", "EXPIRED", "DUE_NOW", "UPCOMING", "OK", "ARCHIVED", "NO_EXPIRY", "MISSING_EXPIRY", "UNTRACKED")
		search := filters.Text("search")
		if !filters.Valid() {
			return
		}
		if subjectID != uuid.Nil && subjectType == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "The subject_id filter requires subject_type."})
			return
		}
		records, err := queries.GetComplianceRecordsPaginated(ctx, db.GetComplianceRecordsPaginatedParams{
			FilterType: subjectType, FilterID: subjectID, RecordTypeFilter: recordTypeID,
			StatusFilter: status, ExpiryFilter: expiry, Search: search, PageLimit: limit, PageOffset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance records"})
			return
		}
		total, err := queries.CountComplianceRecords(ctx, db.CountComplianceRecordsParams{
			FilterType: subjectType, FilterID: subjectID, RecordTypeFilter: recordTypeID, StatusFilter: status, ExpiryFilter: expiry, Search: search,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count compliance records"})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: records, Meta: utils.BuildMeta(query, total)})
	}
}

func GetHRAdminOverview(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		// Dubai midnight is 20:00 UTC. Send a duration so viewer clock skew
		// cannot postpone the next business-day refresh.
		now := time.Now().UTC()
		next := time.Date(now.Year(), now.Month(), now.Day(), 20, 0, 0, 0, time.UTC)
		if !next.After(now) {
			next = next.AddDate(0, 0, 1)
		}
		groups, err := db.New(pool).GetHRAdminOverview(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load HR/Admin overview"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"groups": groups, "refresh_after_ms": max(int64(1), time.Until(next).Milliseconds())})
	}
}

func GetHRAdminRenewalQueue(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queue, err := db.New(pool).GetHRAdminRenewalQueue(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin renewal queue"})
			return
		}

		c.JSON(http.StatusOK, dto.NormalizeListData(queue))
	}
}

func CreateComplianceRecord(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		var input dto.ComplianceRecordInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		subjectID, err := utils.ParseUUID(input.SubjectID, "subject_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		recordTypeID, err := utils.ParseUUID(input.RecordTypeID, "record_type_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		documentNumber, err := parseComplianceDocumentNumber(input.DocumentNumber)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin compliance record transaction"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)

		recordType, err := queries.GetComplianceRecordTypeForAssignment(ctx, recordTypeID)
		if err != nil {
			if err == pgx.ErrNoRows {
				c.JSON(http.StatusNotFound, gin.H{"error": "compliance record type not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate compliance record type"})
			return
		}
		if !recordType.Active {
			c.JSON(http.StatusBadRequest, gin.H{"error": "compliance record type is inactive"})
			return
		}
		if recordType.SubjectType != input.SubjectType {
			c.JSON(http.StatusBadRequest, gin.H{"error": "subject type does not match compliance record type"})
			return
		}
		if err := validateActiveHRAdminSubject(ctx, queries, input.SubjectType, subjectID); err != nil {
			if err == pgx.ErrNoRows {
				c.JSON(http.StatusNotFound, gin.H{"error": "compliance subject not found"})
				return
			}
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if err := validateComplianceVersionInput(recordType, input.IssueDate, input.ExpiryDate, input.DocumentFile); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if !checkHRAdminDocumentForAttachment(c, ctx, queries, input.DocumentFile) {
			return
		}

		record, err := queries.CreateComplianceRecord(ctx, db.CreateComplianceRecordParams{
			SubjectType:  input.SubjectType,
			SubjectID:    subjectID,
			RecordTypeID: recordTypeID,
		})
		if err != nil {
			if isUniqueViolation(err) {
				c.JSON(http.StatusConflict, gin.H{"error": "active compliance record already exists for this subject and type"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create compliance record"})
			return
		}

		version, err := queries.CreateComplianceRecordVersion(ctx, db.CreateComplianceRecordVersionParams{
			RecordID:         record.RecordID,
			IssueDate:        input.IssueDate,
			ExpiryDate:       input.ExpiryDate,
			DocumentFile:     input.DocumentFile,
			DocumentNumber:   documentNumber,
			IssuingAuthority: input.IssuingAuthority,
			Notes:            input.Notes,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create compliance record version"})
			return
		}
		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit compliance record"})
			return
		}
		triggerHRAdminRecordReminderCheck(c.Request.Context(), pool, riverClient, record.RecordID)
		c.JSON(http.StatusCreated, gin.H{"record": record, "current_version": version})
	}
}

func RenewComplianceRecord(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		var input complianceVersionWriteInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input.ComplianceRecordVersionInput); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		documentNumber, err := parseComplianceDocumentNumber(input.DocumentNumber)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin compliance record renewal"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)

		record, err := queries.LockComplianceRecord(ctx, recordID)
		if err != nil {
			if err == pgx.ErrNoRows {
				c.JSON(http.StatusNotFound, gin.H{"error": "compliance record not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance record"})
			return
		}
		if record.Status != "ACTIVE" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "archived compliance records cannot be renewed"})
			return
		}
		if input.VersionID == uuid.Nil || input.UpdatedAt.IsZero() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "reopen the record to load the current version and try again"})
			return
		}
		current, err := queries.GetCurrentComplianceVersionForEdit(ctx, recordID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch the current compliance record version"})
			return
		}
		if errors.Is(err, pgx.ErrNoRows) || current.VersionID != input.VersionID || !current.UpdatedAt.Equal(input.UpdatedAt) {
			c.JSON(http.StatusConflict, gin.H{"error": "the record changed. Reopen the editor and try again."})
			return
		}
		if input.DocumentNumber == nil && current.DocumentNumber.Valid {
			c.JSON(http.StatusBadRequest, gin.H{"error": "confirm the document number for the new version or explicitly leave it blank"})
			return
		}
		recordType, err := queries.GetComplianceRecordTypeByID(ctx, record.RecordTypeID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance record type"})
			return
		}
		if err := validateActiveHRAdminSubject(ctx, queries, record.SubjectType, record.SubjectID); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if err := validateComplianceVersionInput(recordType, input.IssueDate, input.ExpiryDate, input.DocumentFile); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if !checkHRAdminDocumentForAttachment(c, ctx, queries, input.DocumentFile) {
			return
		}

		version, err := createNextComplianceVersion(ctx, queries, recordID, input.ComplianceRecordVersionInput, documentNumber)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create compliance record version"})
			return
		}
		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit compliance record renewal"})
			return
		}
		triggerHRAdminRecordReminderCheck(c.Request.Context(), pool, riverClient, recordID)
		c.JSON(http.StatusCreated, version)
	}
}

func triggerHRAdminRecordReminderCheck(ctx context.Context, pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx], recordID uuid.UUID) {
	if _, err := utils.RunHRAdminReminderCheckForRecord(ctx, pool, riverClient, recordID); err != nil {
		logger.Log.Error().Err(err).Str("record_id", recordID.String()).Msg("failed to run HR/Admin reminder check for compliance record")
	}
}

func UploadComplianceRecordDocument(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
		defer cancel()

		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxCertificateUploadRequestSize)
		file, header, err := c.Request.FormFile("file")
		if err != nil {
			var maxBytesError *http.MaxBytesError
			if errors.As(err, &maxBytesError) {
				c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "file too large, maximum size is 10MB"})
				return
			}
			c.JSON(http.StatusBadRequest, gin.H{"error": "file is required"})
			return
		}
		defer file.Close()

		if header.Size > maxCertificateFileSize {
			c.JSON(http.StatusBadRequest, gin.H{"error": "file too large, maximum size is 10MB"})
			return
		}

		allowedTypes := map[string]bool{
			"application/pdf": true,
			"image/jpeg":      true,
			"image/png":       true,
			"image/webp":      true,
		}
		contentType := header.Header.Get("Content-Type")
		if !allowedTypes[contentType] {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid file type, only PDF, JPEG, PNG, and WEBP are allowed"})
			return
		}

		key, err := utils.UploadHRAdminDocument(ctx, file, header)
		if err != nil {
			logger.Log.Error().Err(err).Msg("failed to upload HR/Admin compliance record document")
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to upload file"})
			return
		}

		if err := db.New(pool).RegisterHRAdminDocument(ctx, key); err != nil {
			logger.Log.Error().Err(err).Str("file_key", key).Msg("failed to register HR/Admin document upload")
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to register document upload"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Info().
			Str("file_key", key).
			Str("uploaded_by", userID).
			Msg("HR/Admin compliance record document uploaded")

		c.JSON(http.StatusOK, gin.H{
			"document_file": key,
			"file_name":     header.Filename,
		})
	}
}

func GetComplianceRecordFile(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)
		record, err := queries.GetComplianceRecordByID(ctx, recordID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "compliance record not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance record"})
			return
		}

		versions, err := queries.GetComplianceRecordVersions(ctx, recordID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance record versions"})
			return
		}

		documentFile := ""
		for _, version := range versions {
			if version.IsCurrent {
				documentFile = version.DocumentFile
				break
			}
		}
		if documentFile == "" {
			c.JSON(http.StatusNotFound, gin.H{"error": "no document uploaded for this compliance record"})
			return
		}

		signedURL, err := utils.GenerateSignedURL(ctx, documentFile, record.DisplayID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate download URL"})
			return
		}

		c.JSON(http.StatusOK, gin.H{"url": signedURL})
	}
}

func ArchiveComplianceRecord(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		var input dto.ArchiveInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		rows, err := db.New(pool).ArchiveComplianceRecord(ctx, db.ArchiveComplianceRecordParams{
			RecordID:      recordID,
			ArchiveReason: input.ArchiveReason,
			ArchivedBy:    actorUUID(c),
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to archive compliance record"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "active compliance record not found"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "compliance record archived successfully"})
	}
}

func GetComplianceRecordVersions(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		versions, err := db.New(pool).GetComplianceRecordVersions(ctx, recordID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch compliance record versions"})
			return
		}
		c.JSON(http.StatusOK, dto.NormalizeListData(versions))
	}
}

func GetHRAdminNotificationConfiguration(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		config, err := db.New(pool).GetProductNotificationConfiguration(ctx, ProductHRAdmin)
		if err != nil {
			if err == pgx.ErrNoRows {
				c.JSON(http.StatusOK, gin.H{
					"product_key":           ProductHRAdmin,
					"email_recipients":      "",
					"clickup_list_id":       "",
					"clickup_assignee_ids":  "",
					"default_reminder_days": defaultReminderPolicyDays(nil),
				})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin notification configuration"})
			return
		}
		c.JSON(http.StatusOK, config)
	}
}

func UpdateHRAdminNotificationConfiguration(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input struct {
			EmailRecipients     *string         `json:"email_recipients"`
			ClickUpListID       *string         `json:"clickup_list_id"`
			ClickUpAssigneeID   *string         `json:"clickup_assignee_ids"`
			DefaultReminderDays json.RawMessage `json:"default_reminder_days"`
		}
		if err := c.ShouldBindJSON(&input); err != nil || input.EmailRecipients == nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if input.DefaultReminderDays != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Reload the page to save notification destinations and reminder timing separately."})
			return
		}
		if _, err := utils.ParseHRAdminEmailRecipients(*input.EmailRecipients); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		var listID, assignees pgtype.Text
		if input.ClickUpListID != nil {
			listID = pgtype.Text{String: *input.ClickUpListID, Valid: true}
		}
		if input.ClickUpAssigneeID != nil {
			assignees = pgtype.Text{String: *input.ClickUpAssigneeID, Valid: true}
		}
		config, err := db.New(pool).UpsertProductNotificationDestinations(ctx, db.UpsertProductNotificationDestinationsParams{
			ProductKey:         ProductHRAdmin,
			EmailRecipients:    *input.EmailRecipients,
			ClickupListID:      listID,
			ClickupAssigneeIds: assignees,
			UpdatedBy:          actorUUID(c),
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update HR/Admin notification configuration"})
			return
		}
		c.JSON(http.StatusOK, config)
	}
}

func UpdateHRAdminReminderPolicy(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input struct {
			DefaultReminderDays []int32 `json:"default_reminder_days"`
		}
		if err := c.ShouldBindJSON(&input); err != nil || input.DefaultReminderDays == nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "provide default reminder days"})
			return
		}
		defaultReminderDays := defaultReminderPolicyDays(input.DefaultReminderDays)
		if err := validateReminderPolicyDays(defaultReminderDays); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "default " + err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		config, err := db.New(pool).UpsertProductReminderDays(ctx, db.UpsertProductReminderDaysParams{
			ProductKey:          ProductHRAdmin,
			DefaultReminderDays: defaultReminderDays,
			UpdatedBy:           actorUUID(c),
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update HR/Admin reminder policy"})
			return
		}
		c.JSON(http.StatusOK, config)
	}
}
