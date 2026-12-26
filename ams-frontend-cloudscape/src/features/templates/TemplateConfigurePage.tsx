import { ProjectAssignmentField } from "../../components/shared/ProjectAssignmentField";
import { PagedMultiselect, PagedSelect } from "../../components/shared/PagedSelect";
import { useTemplateComponentFilters, type TemplateCategoryParent } from "./templateFilters";
import {
  Alert,
  Badge,
  Box,
  Button,
  ColumnLayout,
  Container,
  ContentLayout,
  FormField,
  Header,
  Input,
  Modal,
  SpaceBetween,
  Table,
  Textarea,
  type MultiselectProps,
  type SelectProps,
  type TableProps,
} from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Multiselect, Select } from "../../components/shared/OptimizedSelect";
import { PageEmpty, PageError, PageLoading } from "../../components/shared/PageStates";
import { TableCellText } from "../../components/shared/TableCells";
import {
  configureTemplate,
  getTemplate,
  getVersionedTemplateConfiguration,
  listAllCatalogScopeCategories,
  listCatalogScopeCategories,
  searchCatalogScopes,
  searchTestTypes,
  listActiveCompetencyCategories,
  listCatalogScopes,
  listTestTypes,
} from "../../lib/api/ams";
import { ApiError } from "../../lib/api/client";
import { useFlashbar } from "../../providers/flashbar-context";
import type {
  AssetTemplate,
  CatalogScope,
  CatalogScopeCategory,
  CompetencyCategory,
  SafetyCritical,
  TemplateComponentInput,
  TemplateConfigurationComponent,
} from "../../types/ams";
import { formatRenewalDuration, humanizeEnum } from "../../utils/format";

type EditorMode = "create" | "edit";

type TemplateTestRequirementDraft = {
  test_id: string;
  competency_category_ids: string[];
  inactiveNames?: Record<string, string>;
};

interface TemplateComponentFormState extends TemplateComponentInput {
  projectChanged?: boolean;
  tests: TemplateTestRequirementDraft[];
}

type CategorySelectOption = SelectProps.Option & { categoryId?: string };

function findCategoryScopeId(
  categoriesByScope: CatalogScopeCategory[][],
  scopeCategoryId?: string
) {
  if (!scopeCategoryId) {
    return "";
  }
  for (const categories of categoriesByScope) {
    const match = categories.find((category) => category.scope_category_id === scopeCategoryId);
    if (match) {
      return match.scope_id;
    }
  }
  return "";
}

type TemplateConfigureViewProps = {
  categoryMap: ReadonlyMap<string, string>;
  categoryOptions: CategorySelectOption[];
  categoryParents: ReadonlyMap<string, TemplateCategoryParent>;
  componentColumns: TableProps<TemplateConfigurationComponent>["columnDefinitions"];
  configuredComponents: TemplateConfigurationComponent[];
  deletingComponent: TemplateConfigurationComponent | null;
  deletePending: boolean;
  draft: TemplateComponentFormState;
  editorMode: EditorMode;
  editorVisible: boolean;
  formError: string;
  navigate: ReturnType<typeof useNavigate>;
  onDelete: () => void;
  onDeleteDismiss: () => void;
  onEditorDismiss: () => void;
  onOpenCreate: () => void;
  onSave: (draft: TemplateComponentFormState) => void;
  onScopeChange: (scopeId: string) => void;
  savePending: boolean;
  selectedCatalogScope: SelectProps.Option | null;
  selectedSafetyOption: SelectProps.Option | null;
  template: AssetTemplate;
  templateId: string;
  competencyCategoryOptions: MultiselectProps.Option[];
  testOptions: MultiselectProps.Option[];
  totalTests: number;
};

const SAFETY_OPTIONS: SelectProps.Option[] = [
  { label: "Yes", value: "YES" },
  { label: "No", value: "NO" },
];

function createEmptyDraft(): TemplateComponentFormState {
  return {
    category_id: "",
    scope_category_id: "",
    name: "",
    description: "",
    serial_number: "",
    manufacturer: "",
    location: "",
    assigned_project: "",
    equipment_type: "",
    structure: "",
    model: "",
    class: "",
    class_code: "",
    safety_critical: "NO",
    tests: [],
  };
}

function toDraft(component: TemplateConfigurationComponent): TemplateComponentFormState {
  return {
    category_id: component.category_id,
    scope_category_id: component.scope_category_id,
    name: component.name,
    description: component.description || "",
    serial_number: component.serial_number || "",
    manufacturer: component.manufacturer || "",
    location: component.location || "",
    assigned_project: component.assigned_project || "",
    assigned_project_id: component.assigned_project_id ?? "",
    expected_assigned_project_id: component.assigned_project_id ?? "",
    equipment_type: component.equipment_type || "",
    structure: component.structure || "",
    model: component.model || "",
    class: component.class || "",
    class_code: component.class_code || "",
    safety_critical: component.safety_critical,
    tests: (component.tests ?? []).map((test) => ({
      test_id: test.test_id,
      competency_category_ids: test.competency_category_ids ?? [],
      inactiveNames: Object.fromEntries((test.allowed_competency_categories ?? []).filter(c => !c.active).map(c => [c.competency_category_id, c.category_name])),
    })),
  };
}

function buildPayload(draft: TemplateComponentFormState): TemplateComponentInput {
  return {
    category_id: draft.category_id,
    scope_category_id: draft.scope_category_id,
    name: draft.name.trim(),
    description: draft.description.trim(),
    serial_number: draft.serial_number.trim(),
    manufacturer: draft.manufacturer.trim(),
    location: draft.location.trim(),
    assigned_project_id: draft.projectChanged ? draft.assigned_project_id : undefined,
    expected_assigned_project_id: draft.projectChanged ? draft.expected_assigned_project_id : undefined,
    equipment_type: draft.equipment_type.trim(),
    structure: draft.structure.trim(),
    model: draft.model.trim(),
    class: draft.class.trim(),
    class_code: draft.class_code.trim(),
    safety_critical: draft.safety_critical,
  };
}

function toConfigurationPayload(
  component: TemplateConfigurationComponent,
  draft?: TemplateComponentFormState
) {
  const source = draft ?? toDraft(component);
  return {
    template_component_id: component.template_component_id,
    ...buildPayload(source),
    tests: source.tests.map(({ test_id, competency_category_ids, inactiveNames }) => ({
      test_id,
      competency_category_ids,
      removed_inactive_ids: Object.keys(inactiveNames ?? {}).filter(id => !competency_category_ids.includes(id)),
    })),
  };
}

function buildNextConfiguration(
  configuration: TemplateConfigurationComponent[],
  draft: TemplateComponentFormState,
  editingComponentId: string | null
) {
  if (!editingComponentId) {
    return [
      ...configuration.map((component) => toConfigurationPayload(component)),
      {
        ...buildPayload(draft),
        tests: draft.tests,
      },
    ];
  }

  return configuration.map((component) =>
    component.template_component_id === editingComponentId
      ? toConfigurationPayload(component, draft)
      : toConfigurationPayload(component)
  );
}

function validateDraft(draft: TemplateComponentFormState) {
  if (!draft.category_id) {
    return "Choose a category.";
  }
  if (draft.name.trim().length < 2) {
    return "Component name must be at least 2 characters.";
  }
  if (draft.tests.length === 0) {
    return "Assign at least one test type.";
  }
  return "";
}

type UseTemplateComponentColumnsOptions = {
  categoryMap: Map<string, string>;
  onDeleteComponent: (component: TemplateConfigurationComponent) => void;
  onEditComponent: (component: TemplateConfigurationComponent) => void;
};

function useTemplateConfigureData(templateId: string | undefined, requestedScopeId: string) {
  const templateQuery = useQuery({
    queryKey: ["template", templateId],
    queryFn: () => getTemplate(templateId!),
    enabled: Boolean(templateId),
  });

  const configurationQuery = useQuery({
    queryKey: ["template-configuration", templateId, "versioned"],
    queryFn: () => getVersionedTemplateConfiguration(templateId!),
    enabled: Boolean(templateId),
  });

  const catalogScopesQuery = useQuery({
    queryKey: ["catalog-scopes"],
    queryFn: listCatalogScopes,
  });

  const scopeIds = catalogScopesQuery.data?.map((scope) => scope.scope_id) ?? [];
  const selectedScopeId = requestedScopeId || scopeIds[0] || "";

  const allScopeCategoriesQuery = useQuery({
    queryKey: ["catalog-scope-categories", "template-configure", "all-scopes", scopeIds],
    queryFn: () => Promise.all(scopeIds.map(listAllCatalogScopeCategories)),
    enabled: scopeIds.length > 0,
  });

  const testTypesQuery = useQuery({
    queryKey: ["test-types"],
    queryFn: listTestTypes,
  });

  const competencyCategoriesQuery = useQuery({
    queryKey: ["competency-categories", "active"],
    queryFn: listActiveCompetencyCategories,
  });

  const { categoryMap, categoryParents } = useMemo(
    () => {
      const labels = new Map<string, string>();
      const parents = new Map<string, TemplateCategoryParent>();
      for (const category of (allScopeCategoriesQuery.data || []).flat()) {
        const label = `${category.main_category_name} > ${category.category_name}`;
        labels.set(category.scope_category_id, label);
        parents.set(category.scope_category_id, category);
        if (!labels.has(category.category_id)) {
          labels.set(category.category_id, label);
          parents.set(category.category_id, category);
        }
      }
      return { categoryMap: labels, categoryParents: parents };
    },
    [allScopeCategoriesQuery.data]
  );

  const categoriesInSelectedScope = allScopeCategoriesQuery.data?.[scopeIds.indexOf(selectedScopeId)];
  const categoryOptions = useMemo<CategorySelectOption[]>(
    () => (categoriesInSelectedScope ?? []).map((category) => ({
      label: `${category.main_category_name} > ${category.category_name}`,
      value: category.scope_category_id,
      description: category.category_display_id,
      categoryId: category.category_id,
    })),
    [categoriesInSelectedScope]
  );

  const testOptions = useMemo<MultiselectProps.Option[]>(
    () =>
      (testTypesQuery.data || []).map((testType) => ({
        label: testType.test_name,
        value: testType.test_id,
        description: formatRenewalDuration(testType.requires_renewal, testType.validity_duration),
      })),
    [testTypesQuery.data]
  );

  const competencyCategoryOptions = useMemo<MultiselectProps.Option[]>(
    () =>
      (competencyCategoriesQuery.data || []).map((category: CompetencyCategory) => ({
        label: category.category_name,
        value: category.competency_category_id,
        description: category.description || undefined,
      })),
    [competencyCategoriesQuery.data]
  );

  return {
    allScopeCategoriesQuery,
    catalogScopesQuery,
    competencyCategoriesQuery,
    competencyCategoryOptions,
    categoryMap,
    categoryOptions,
    categoryParents,
    configurationQuery,
    selectedScopeId,
    templateQuery,
    testOptions,
    testTypesQuery,
  };
}

function useTemplateComponentColumns({
  categoryMap,
  onDeleteComponent,
  onEditComponent,
}: UseTemplateComponentColumnsOptions) {
  return useMemo<TableProps<TemplateConfigurationComponent>["columnDefinitions"]>(
    () => [
      {
        id: "component",
        header: "Component",
        width: "28%",
        minWidth: 220,
        cell: (item) => (
          <SpaceBetween direction="vertical" size="xxs">
            <TableCellText title={item.name}>
              <Box fontWeight="bold">{item.name}</Box>
            </TableCellText>
            <TableCellText title={item.display_id}>
              <Box color="text-body-secondary">{item.display_id}</Box>
            </TableCellText>
          </SpaceBetween>
        ),
      },
      {
        id: "category",
        header: "Category",
        width: "22%",
        minWidth: 170,
        cell: (item) => (
          <TableCellText
            title={
              (item.scope_category_id && categoryMap.get(item.scope_category_id)) ||
              categoryMap.get(item.category_id) ||
              item.category_id
            }
          >
            {(item.scope_category_id && categoryMap.get(item.scope_category_id)) ||
              categoryMap.get(item.category_id) ||
              item.category_id}
          </TableCellText>
        ),
      },
      {
        id: "tests",
        header: "Tests",
        width: 110,
        minWidth: 90,
        cell: (item) => (item.tests ?? []).length,
      },
      {
        id: "safety",
        header: "Safety critical",
        width: 150,
        minWidth: 140,
        cell: (item) => humanizeEnum(item.safety_critical),
      },
      {
        id: "actions",
        header: "Actions",
        width: 220,
        minWidth: 220,
        cell: (item) => (
          <div className="catalog-table__actions">
            <Button onClick={() => onEditComponent(item)}>Edit</Button>
            <Button onClick={() => onDeleteComponent(item)}>Delete</Button>
          </div>
        ),
      },
    ],
    [categoryMap, onDeleteComponent, onEditComponent]
  );
}

type UseTemplateComponentMutationsOptions = {
  configuration: Awaited<ReturnType<typeof getVersionedTemplateConfiguration>> | undefined;
  deletingComponent: TemplateConfigurationComponent | null;
  editingComponentId: string | null;
  editorMode: EditorMode;
  onDeleteClose: () => void;
  onEditorClose: () => void;
  onSaveError: (message: string) => void;
  templateId: string | undefined;
};

function useTemplateComponentMutations({
  configuration,
  deletingComponent,
  editingComponentId,
  editorMode,
  onDeleteClose,
  onEditorClose,
  onSaveError,
  templateId,
}: UseTemplateComponentMutationsOptions) {
  const queryClient = useQueryClient();
  const { error, success } = useFlashbar();

  const saveMutation = useMutation({
    mutationFn: async (draft: TemplateComponentFormState) => {
      const nextFormError = validateDraft(draft);
      if (nextFormError) {
        throw new Error(nextFormError);
      }

      if (editorMode === "edit" && !editingComponentId) {
        throw new Error("The selected component could not be found.");
      }

      if (!configuration) {
        throw new Error("Reopen the template to load its current version and try again.");
      }
      const nextConfiguration = buildNextConfiguration(configuration.components, draft, editingComponentId);

      await configureTemplate(templateId!, { version: configuration.version, components: nextConfiguration });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["template-configuration", templateId] });
      onEditorClose();
      success(
        editorMode === "create" ? "Template component added" : "Template component updated",
        "The template component list has been refreshed."
      );
    },
    onError: async (mutationError: Error) => {
      if (mutationError instanceof ApiError && mutationError.status === 409) {
        await queryClient.invalidateQueries({ queryKey: ["template-configuration", templateId] });
        onEditorClose();
      } else {
        onSaveError(mutationError.message);
      }
      error("Template component save failed", mutationError.message);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!configuration) {
        throw new Error("Reopen the template to load its current version and try again.");
      }
      return configureTemplate(templateId!, {
        version: configuration.version,
        components: configuration.components
          .filter(
            (component) =>
              component.template_component_id !== deletingComponent!.template_component_id
          )
          .map((component) => toConfigurationPayload(component)),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["template-configuration", templateId] });
      onDeleteClose();
      success("Template component deleted", "The component was removed from this template.");
    },
    onError: async (mutationError: Error) => {
      if (mutationError instanceof ApiError && mutationError.status === 409) {
        await queryClient.invalidateQueries({ queryKey: ["template-configuration", templateId] });
        onDeleteClose();
      }
      error("Template component delete failed", mutationError.message);
    },
  });

  return { deleteMutation, saveMutation };
}

export function TemplateConfigurePage() {
  const navigate = useNavigate();
  const { templateId } = useParams();

  const [editorVisible, setEditorVisible] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>("create");
  const [editingComponentId, setEditingComponentId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TemplateComponentFormState>(createEmptyDraft);
  const [selectedScopeId, setSelectedScopeId] = useState("");
  const [formError, setFormError] = useState("");
  const [deletingComponent, setDeletingComponent] = useState<TemplateConfigurationComponent | null>(null);
  const [actionConfiguration, setActionConfiguration] = useState<
    Awaited<ReturnType<typeof getVersionedTemplateConfiguration>>
  >();

  const {
    allScopeCategoriesQuery,
    catalogScopesQuery,
    categoryMap,
    categoryOptions,
    categoryParents,
    competencyCategoriesQuery,
    competencyCategoryOptions,
    configurationQuery,
    selectedScopeId: activeScopeId,
    templateQuery,
    testOptions,
    testTypesQuery,
  } = useTemplateConfigureData(templateId, selectedScopeId);

  const openEditEditor = (component: TemplateConfigurationComponent) => {
    setActionConfiguration(configurationQuery.data);
    setEditorMode("edit");
    setEditingComponentId(component.template_component_id);
    setDraft(toDraft(component));
    const scopeId = findCategoryScopeId(allScopeCategoriesQuery.data || [], component.scope_category_id);
    if (scopeId) {
      setSelectedScopeId(scopeId);
    }
    setFormError("");
    setEditorVisible(true);
  };

  const componentColumns = useTemplateComponentColumns({
    categoryMap,
    onDeleteComponent: (component) => {
      setActionConfiguration(configurationQuery.data);
      setDeletingComponent(component);
    },
    onEditComponent: openEditEditor,
  });

  const { deleteMutation, saveMutation } = useTemplateComponentMutations({
    configuration: actionConfiguration,
    deletingComponent,
    editingComponentId,
    editorMode,
    onDeleteClose: () => setDeletingComponent(null),
    onSaveError: setFormError,
    onEditorClose: () => {
      setEditorVisible(false);
      setEditingComponentId(null);
      setDraft(createEmptyDraft());
      setFormError("");
    },
    templateId,
  });

  const selectedSafetyOption =
    SAFETY_OPTIONS.find((option) => option.value === draft.safety_critical) ?? null;
  const catalogScopeOptions = useMemo<SelectProps.Option[]>(
    () =>
      (catalogScopesQuery.data || []).map((scope: CatalogScope) => ({
        label: scope.scope_name,
        value: scope.scope_id,
        description: scope.description || scope.display_id,
      })),
    [catalogScopesQuery.data]
  );
  const selectedCatalogScope =
    catalogScopeOptions.find((option) => option.value === activeScopeId) ?? null;

  if (!templateId) {
    return <PageError description="The template route is missing." title="Invalid route" />;
  }

  if (
    templateQuery.isLoading ||
    configurationQuery.isLoading ||
    catalogScopesQuery.isLoading ||
    allScopeCategoriesQuery.isLoading ||
    testTypesQuery.isLoading ||
    competencyCategoriesQuery.isLoading
  ) {
    return <PageLoading>{"Loading the template configuration workspace\u2026"}</PageLoading>;
  }

  if (
    templateQuery.isError ||
    configurationQuery.isError ||
    catalogScopesQuery.isError ||
    allScopeCategoriesQuery.isError ||
    testTypesQuery.isError ||
    competencyCategoriesQuery.isError ||
    !templateQuery.data ||
    !configurationQuery.data ||
    !catalogScopesQuery.data ||
    !testTypesQuery.data ||
    !competencyCategoriesQuery.data
  ) {
    return (
      <PageError
        description="The template configuration workspace could not be loaded."
        onRetry={() => {
          void templateQuery.refetch();
          void configurationQuery.refetch();
          void catalogScopesQuery.refetch();
          if (catalogScopesQuery.data?.length) void allScopeCategoriesQuery.refetch();
          void testTypesQuery.refetch();
          void competencyCategoriesQuery.refetch();
        }}
      />
    );
  }

  const allScopedCategoryCount = (allScopeCategoriesQuery.data || []).flat().length;
  if (allScopedCategoryCount === 0 || testTypesQuery.data.length === 0) {
    return (
      <PageEmpty
        action={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => navigate(`/templates/${templateId}`)}>Back to template</Button>
            <Button variant="primary" onClick={() => navigate("/catalog")}>
              Open catalog
            </Button>
          </SpaceBetween>
        }
        description="Template components need at least one category and one test type. Add those in the catalog first, then return here."
        title="Catalog setup required"
      />
    );
  }

  const template = templateQuery.data;
  const configuredComponents = configurationQuery.data.components;
  const totalTests = configuredComponents.reduce(
    (count, component) => count + (component.tests ?? []).length,
    0
  );
  const openCreateEditor = () => {
    setActionConfiguration(configurationQuery.data);
    setEditorMode("create");
    setEditingComponentId(null);
    setDraft(createEmptyDraft());
    setFormError("");
    setEditorVisible(true);
  };
  const dismissEditor = () => {
    setEditorVisible(false);
    setFormError("");
  };
  const updateScope = (scopeId: string) => {
    setSelectedScopeId(scopeId);
  };

  return (
    <TemplateConfigureView
      categoryMap={categoryMap}
      categoryOptions={categoryOptions}
      categoryParents={categoryParents}
      componentColumns={componentColumns}
      configuredComponents={configuredComponents}
      deletingComponent={deletingComponent}
      deletePending={deleteMutation.isPending}
      draft={draft}
      editorMode={editorMode}
      editorVisible={editorVisible}
      formError={formError}
      navigate={navigate}
      onDelete={() => deleteMutation.mutate()}
      onDeleteDismiss={() => setDeletingComponent(null)}
      onEditorDismiss={dismissEditor}
      onOpenCreate={openCreateEditor}
      onSave={(nextDraft) => saveMutation.mutate(nextDraft)}
      onScopeChange={updateScope}
      savePending={saveMutation.isPending}
      selectedCatalogScope={selectedCatalogScope}
      selectedSafetyOption={selectedSafetyOption}
      template={template}
      templateId={templateId}
      competencyCategoryOptions={competencyCategoryOptions}
      testOptions={testOptions}
      totalTests={totalTests}
    />
  );
}

function TemplateConfigureView({
  categoryMap,
  categoryOptions,
  categoryParents,
  componentColumns,
  configuredComponents,
  deletingComponent,
  deletePending,
  draft,
  editorMode,
  editorVisible,
  formError,
  navigate,
  onDelete,
  onDeleteDismiss,
  onEditorDismiss,
  onOpenCreate,
  onSave,
  onScopeChange,
  savePending,
  selectedCatalogScope,
  selectedSafetyOption,
  template,
  templateId,
  competencyCategoryOptions,
  testOptions,
  totalTests,
}: TemplateConfigureViewProps) {
  return (
    <ContentLayout
      header={
        <TemplateConfigureHeader
          onBackToTemplate={() => navigate(`/templates/${templateId}`)}
          onOpenCatalog={() => navigate("/catalog")}
          templateName={template.template_name}
        />
      }
    >
      <SpaceBetween size="l">
        <Alert type="info">
          Each component becomes part of the reusable template blueprint and can carry one or more
          required test types.
        </Alert>

        <TemplateSummaryCards
          componentCount={configuredComponents.length}
          template={template}
          totalTests={totalTests}
        />

        <TemplateComponentsPanel
          columnDefinitions={componentColumns}
          categoryLabels={categoryMap}
          categoryParents={categoryParents}
          components={configuredComponents}
          onOpenCreate={onOpenCreate}
        />
      </SpaceBetween>

      <TemplateComponentEditorModal
        categoryOptions={categoryOptions}
        draft={draft}
        editorMode={editorMode}
        formError={formError}
        onDismiss={onEditorDismiss}
        onSave={onSave}
        onScopeChange={onScopeChange}
        savePending={savePending}
        selectedCatalogScope={selectedCatalogScope}
        selectedSafetyOption={selectedSafetyOption}
        competencyCategoryOptions={competencyCategoryOptions}
        testOptions={testOptions}
        visible={editorVisible}
      />

      <DeleteTemplateComponentModal
        component={deletingComponent}
        deletePending={deletePending}
        onDelete={onDelete}
        onDismiss={onDeleteDismiss}
      />
    </ContentLayout>
  );
}

type TemplateConfigureHeaderProps = {
  onBackToTemplate: () => void;
  onOpenCatalog: () => void;
  templateName: string;
};

function TemplateConfigureHeader({
  onBackToTemplate,
  onOpenCatalog,
  templateName,
}: TemplateConfigureHeaderProps) {
  return (
    <Header
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button onClick={onBackToTemplate}>Back to template</Button>
          <Button onClick={onOpenCatalog}>Open catalog</Button>
        </SpaceBetween>
      }
      description="Build the component and test blueprint used when this template is applied to assets."
      variant="h1"
    >
      Configure {templateName}
    </Header>
  );
}

type TemplateSummaryCardsProps = {
  componentCount: number;
  template: AssetTemplate;
  totalTests: number;
};

function TemplateSummaryCards({ componentCount, template, totalTests }: TemplateSummaryCardsProps) {
  return (
    <ColumnLayout columns={3} variant="text-grid">
      <Container header={<Header variant="h2">Template</Header>}>
        <SpaceBetween size="xs">
          <Box fontWeight="bold">{template.template_name}</Box>
          <Box color="text-body-secondary">{template.display_id}</Box>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Blueprint</Header>}>
        <SpaceBetween size="xs">
          <Box fontSize="display-l">{componentCount}</Box>
          <Box color="text-body-secondary">components</Box>
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Status</Header>}>
        <SpaceBetween size="xs">
          <Badge color={componentCount > 0 ? "green" : "grey"}>
            {componentCount > 0 ? "Configured" : "Draft"}
          </Badge>
          <Box color="text-body-secondary">{totalTests} assigned tests</Box>
        </SpaceBetween>
      </Container>
    </ColumnLayout>
  );
}

type TemplateComponentsPanelProps = {
  columnDefinitions: TableProps<TemplateConfigurationComponent>["columnDefinitions"];
  components: TemplateConfigurationComponent[];
  categoryLabels: ReadonlyMap<string, string>;
  categoryParents: ReadonlyMap<string, TemplateCategoryParent>;
  onOpenCreate: () => void;
};

function TemplateComponentsPanel({
  columnDefinitions,
  components,
  categoryLabels,
  categoryParents,
  onOpenCreate,
}: TemplateComponentsPanelProps) {
  const filtered = useTemplateComponentFilters(components, categoryLabels, categoryParents);
  const emptyState = components.length ? <Box>No configured components match this view.</Box> : <TemplateComponentsEmptyState />;
  const tableHeader = useMemo(
    () => <TemplateComponentsHeader count={filtered.total} onOpenCreate={onOpenCreate} />,
    [filtered.total, onOpenCreate]
  );

  return (
    <Table
      columnDefinitions={columnDefinitions}
      empty={emptyState}
      header={tableHeader}
      items={filtered.items}
      filter={filtered.filter}
      pagination={filtered.pagination}
      trackBy="template_component_id"
    />
  );
}

type TemplateComponentsActionProps = {
  onOpenCreate: () => void;
};

function TemplateComponentsEmptyState() {
  return (
    <PageEmpty
      description="Add the first component to define what assets created from this template should contain."
      title="No components configured"
    />
  );
}

type TemplateComponentsHeaderProps = TemplateComponentsActionProps & {
  count: number;
};

function TemplateComponentsHeader({ count, onOpenCreate }: TemplateComponentsHeaderProps) {
  return (
    <Header
      actions={
        <Button variant="primary" onClick={onOpenCreate}>
          Add component
        </Button>
      }
      counter={`(${count})`}
    >
      Template components
    </Header>
  );
}

type TemplateComponentEditorModalProps = {
  categoryOptions: CategorySelectOption[];
  draft: TemplateComponentFormState;
  editorMode: EditorMode;
  formError: string;
  onDismiss: () => void;
  onSave: (draft: TemplateComponentFormState) => void;
  onScopeChange: (scopeId: string) => void;
  savePending: boolean;
  selectedCatalogScope: SelectProps.Option | null;
  selectedSafetyOption: SelectProps.Option | null;
  competencyCategoryOptions: MultiselectProps.Option[];
  testOptions: MultiselectProps.Option[];
  visible: boolean;
};

function TemplateComponentEditorModal({
  categoryOptions,
  draft,
  editorMode,
  formError,
  onDismiss,
  onSave,
  onScopeChange,
  savePending,
  selectedCatalogScope,
  selectedSafetyOption,
  competencyCategoryOptions,
  testOptions,
  visible,
}: TemplateComponentEditorModalProps) {
  const [localDraft, setLocalDraft] = useState<TemplateComponentFormState>(draft);

  useEffect(() => {
    setLocalDraft(draft);
  }, [draft]);

  const localSelectedCategory =
    categoryOptions.find(
      (option) =>
        option.value === localDraft.scope_category_id ||
        option.categoryId === localDraft.category_id
    ) ?? null;
  const localSelectedSafetyOption =
    SAFETY_OPTIONS.find((option) => option.value === localDraft.safety_critical) ??
    selectedSafetyOption;
  const localSelectedTests = testOptions.filter((option) =>
    localDraft.tests.some((test) => test.test_id === option.value)
  );

  return (
    <Modal
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={onDismiss}>Cancel</Button>
            <Button loading={savePending} variant="primary" onClick={() => onSave(localDraft)}>
              Save component
            </Button>
          </SpaceBetween>
        </Box>
      }
      header={editorMode === "create" ? "Add template component" : "Edit template component"}
      onDismiss={onDismiss}
      visible={visible}
    >
      <SpaceBetween size="m">
        {formError ? <Alert type="error">{formError}</Alert> : null}

        <TemplateComponentCoreFields
          draft={localDraft}
          onDraftChange={setLocalDraft}
          onScopeChange={(scopeId) => {
            onScopeChange(scopeId);
            setLocalDraft((currentDraft) => ({
              ...currentDraft,
              category_id: "",
              scope_category_id: "",
            }));
          }}
          selectedCatalogScope={selectedCatalogScope}
          selectedCategory={localSelectedCategory}
        />

        <TemplateComponentClassificationFields
          draft={localDraft}
          onDraftChange={setLocalDraft}
          selectedSafetyOption={localSelectedSafetyOption}
          selectedTests={localSelectedTests}
          competencyCategoryOptions={competencyCategoryOptions}
          testOptions={testOptions}
        />
      </SpaceBetween>
    </Modal>
  );
}

type TemplateComponentFieldProps = {
  draft: TemplateComponentFormState;
  onDraftChange: Dispatch<SetStateAction<TemplateComponentFormState>>;
};

type TemplateComponentCoreFieldsProps = TemplateComponentFieldProps & {
  onScopeChange: (scopeId: string) => void;
  selectedCatalogScope: SelectProps.Option | null;
  selectedCategory: CategorySelectOption | null;
};

function TemplateComponentCoreFields({
  draft,
  onDraftChange,
  onScopeChange,
  selectedCatalogScope,
  selectedCategory,
}: TemplateComponentCoreFieldsProps) {
  return (
    <SpaceBetween size="m">
      <FormField label="Component name">
        <Input
          value={draft.name}
          onChange={({ detail }) =>
            onDraftChange((currentDraft) => ({ ...currentDraft, name: detail.value }))
          }
        />
      </FormField>
      <FormField label="Catalog scope">
        <PagedSelect label="Catalog scope" queryKey={["catalog-scopes", "picker"]}
          load={(page, search) => searchCatalogScopes({ page, search, limit: 20 })}
          getOption={(scope) => ({ label: scope.scope_name, value: scope.scope_id })}
          selected={selectedCatalogScope} onSelect={(option) => onScopeChange(option?.value ?? "")} />
      </FormField>
      <FormField label="Category">
        <div data-testid="template-component-category">
          <PagedSelect key={selectedCatalogScope?.value} label="Category"
            queryKey={["catalog-scope-categories", selectedCatalogScope?.value, "picker"]}
            disabled={!selectedCatalogScope?.value}
            load={(page, search) => listCatalogScopeCategories(selectedCatalogScope!.value!, page, 20, { search })}
            getOption={(item) => ({ label: [item.main_category_name, item.category_name].filter(Boolean).join(" > "), value: item.scope_category_id })}
            selected={selectedCategory}
            onSelect={(_, item) => onDraftChange((current) => ({
              ...current, category_id: item?.category_id ?? "", scope_category_id: item?.scope_category_id ?? "",
            }))} />
        </div>
      </FormField>
      <ProjectAssignmentField projectId={draft.assigned_project_id} projectName={draft.assigned_project}
        onChange={(id, name) => onDraftChange((currentDraft) => ({
          ...currentDraft, assigned_project_id: id, assigned_project: name, projectChanged: true,
        }))} />
      <FormField label="Description">
        <Textarea
          value={draft.description}
          onChange={({ detail }) =>
            onDraftChange((currentDraft) => ({ ...currentDraft, description: detail.value }))
          }
        />
      </FormField>
    </SpaceBetween>
  );
}

type TemplateComponentClassificationFieldsProps = TemplateComponentFieldProps & {
  competencyCategoryOptions: MultiselectProps.Option[];
  selectedSafetyOption: SelectProps.Option | null;
  selectedTests: MultiselectProps.Option[];
  testOptions: MultiselectProps.Option[];
};

function TemplateComponentClassificationFields({
  competencyCategoryOptions,
  draft,
  onDraftChange,
  selectedSafetyOption,
  selectedTests,
  testOptions,
}: TemplateComponentClassificationFieldsProps) {
  return (
    <SpaceBetween size="m">
      <FormField label="Safety critical">
        <Select
          options={SAFETY_OPTIONS}
          selectedOption={selectedSafetyOption}
          onChange={({ detail }) =>
            onDraftChange((currentDraft) => ({
              ...currentDraft,
              safety_critical: (detail.selectedOption.value || "NO") as SafetyCritical,
            }))
          }
        />
      </FormField>
      <FormField label="Assigned test types">
        <div data-testid="template-component-tests">
          <PagedMultiselect
            label="Certificate test types" queryKey={["test-types", "template-picker"]}
            load={(page, search) => searchTestTypes({ page, search, limit: 20 })}
            getOption={(item) => ({ value: item.test_id, label: item.test_name, description: item.description })}
            placeholder="Choose required tests"
            selected={selectedTests}
            onSelect={(options) =>
              onDraftChange((currentDraft) => ({
                ...currentDraft,
                tests: options.flatMap((option) => {
                  if (!option.value) {
                    return [];
                  }
                  const existing = currentDraft.tests.find((test) => test.test_id === option.value);
                  return [
                    existing ?? {
                      test_id: option.value,
                      competency_category_ids: [],
                    },
                  ];
                }),
              }))
            }
          />
        </div>
      </FormField>
      {draft.tests.length > 0 ? (
        <SpaceBetween size="s">
          {draft.tests.map((testRequirement) => {
            const testOption = testOptions.find((option) => option.value === testRequirement.test_id);
            const selectedCategoryOptions = testRequirement.competency_category_ids.map(value =>
              competencyCategoryOptions.find(option => option.value === value) ??
              { value, label: `${testRequirement.inactiveNames?.[value] ?? value} (Inactive)` }
            );

            return (
              <FormField
                key={testRequirement.test_id}
                label={`${testOption?.label ?? "Test"} Competency Categories`}
                description="No selection allows any active category."
              >
                <Multiselect
                  selectedOptions={selectedCategoryOptions}
                  options={competencyCategoryOptions}
                  placeholder="Select categories"
                  empty="No active competency categories are available."
                  onChange={({ detail }) =>
                    onDraftChange((currentDraft) => ({
                      ...currentDraft,
                      tests: currentDraft.tests.map((test) =>
                        test.test_id === testRequirement.test_id
                          ? {
                              ...test,
                              competency_category_ids: detail.selectedOptions
                                .map((option) => option.value)
                                .filter((value): value is string => Boolean(value)),
                            }
                          : test
                      ),
                    }))
                  }
                />
              </FormField>
            );
          })}
        </SpaceBetween>
      ) : null}
    </SpaceBetween>
  );
}

type DeleteTemplateComponentModalProps = {
  component: TemplateConfigurationComponent | null;
  deletePending: boolean;
  onDelete: () => void;
  onDismiss: () => void;
};

function DeleteTemplateComponentModal({
  component,
  deletePending,
  onDelete,
  onDismiss,
}: DeleteTemplateComponentModalProps) {
  return (
    <Modal
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={onDismiss}>Cancel</Button>
            <Button loading={deletePending} variant="primary" onClick={onDelete}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
      header="Delete template component"
      onDismiss={onDismiss}
      visible={Boolean(component)}
    >
      <SpaceBetween size="m">
        <Alert type="warning">This removes the component and its test assignments from this template.</Alert>
        <Box>
          Delete <Box variant="strong">{component?.name}</Box> from this template?
        </Box>
      </SpaceBetween>
    </Modal>
  );
}
