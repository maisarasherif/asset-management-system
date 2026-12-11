import { useListControls, type ListControls } from "../../components/shared/useListControls";
import type { PaginationMeta } from "../../types/ams";
import {
  Box,
  Button,
  ButtonDropdown,
  Container,
  ContentLayout,
  Header,
  SpaceBetween,
} from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { PageError, PageLoading } from "../../components/shared/PageStates";
import {
  getAsset,
  getSingleAssetEquipment,
  listAllCatalogScopeCategories,
  listCatalogScopes,
  listCertificatesByComponent,
  listComponentsByAsset,
  getComponent,
  listTestTypes,
} from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import type {
  Asset,
  CatalogScopeCategory,
  Certificate,
  ComponentRecord,
  SingleAssetEquipment,
  TestType,
} from "../../types/ams";
import { humanizeEnum } from "../../utils/format";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";
import { AssetComponentNavigator, type ComponentGroupSection } from "./AssetComponentNavigator";
import { AssetWorkspaceCertificates } from "./AssetWorkspaceCertificates";

type AssetWorkspaceViewProps = {
  asset: Asset;
  assetId: string;
  categoryMap: Map<string, string>;
  testTypes: Map<string, TestType>;
  certificateControls: ListControls;
  certificateMeta?: PaginationMeta;
  componentControls: ListControls;
  componentMeta?: PaginationMeta;
  componentError: boolean;
  componentLoading: boolean;
  certificateItems: Certificate[];
  certificatesError: boolean;
  certificatesLoading: boolean;
  componentCount: number;
  equipment: SingleAssetEquipment | undefined;
  groupedComponents: ComponentGroupSection[];
  isAdmin: boolean;
  isSingleEquipment: boolean;
  navigate: ReturnType<typeof useNavigate>;
  onComponentSelect: (componentId: string) => void;
  onRetryComponents: () => void;
  onRetryCertificates: () => void;
  selectedComponent: ComponentRecord | null;
  selectedComponentId: string | null;
  selectedCategoryName?: string;
};

export function AssetWorkspacePage() {
  const navigate = useNavigate();
  const { assetId } = useParams();
  const { isAdmin, setSelectedAssetId } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedComponentId = searchParams.get("component");

  const assetQuery = useQuery({
    queryKey: ["asset", assetId],
    queryFn: () => getAsset(assetId!),
    enabled: Boolean(assetId),
  });

  const componentControls = useListControls("components", ["category_id"]);
  const hasComponentList = Boolean(assetId && assetQuery.data && assetQuery.data.asset_kind !== "SINGLE_EQUIPMENT");
  const componentTotal = useQuery({
    queryKey: ["components", assetId, "normal-count"],
    queryFn: () => listComponentsByAsset(assetId!, 1, 1, { component_kind: "NORMAL" }),
    enabled: hasComponentList,
  });
  const componentsQuery = useQuery({
    queryKey: ["components", assetId, "catalog-order", componentControls.query],
    queryFn: () => listComponentsByAsset(assetId!, componentControls.page, componentControls.query.limit, {
      ...componentControls.query, component_kind: "NORMAL", sort: "CATALOG",
    }),
    enabled: hasComponentList,
  });

  const catalogScopesQuery = useQuery({
    queryKey: ["catalog-scopes"],
    queryFn: listCatalogScopes,
  });

  const scopeCategoriesQuery = useQuery({
    queryKey: ["catalog-scope-categories", "asset-workspace", "all-scopes"],
    queryFn: () =>
      Promise.all(
        (catalogScopesQuery.data || []).map((scope) =>
          listAllCatalogScopeCategories(scope.scope_id)
        )
      ),
    enabled: Boolean(catalogScopesQuery.data?.length),
  });
  const testTypesQuery = useQuery({
    queryKey: ["test-types"],
    queryFn: listTestTypes,
  });

  useEffect(() => {
    setSelectedAssetId(assetId ?? null);
  }, [assetId, setSelectedAssetId]);

  const isSingleEquipment = assetQuery.data?.asset_kind === "SINGLE_EQUIPMENT";
  const equipmentQuery = useQuery({
    queryKey: ["single-equipment", assetId],
    queryFn: () => getSingleAssetEquipment(assetId!),
    enabled: Boolean(assetId && isSingleEquipment),
  });

  const selfComponent = useQuery({
    queryKey: ["components", assetId, "self"],
    queryFn: () => listComponentsByAsset(assetId!, 1, 1, { component_kind: "SELF" }),
    enabled: Boolean(assetId && isSingleEquipment),
  });
  const componentDetail = useQuery({
    queryKey: ["component", selectedComponentId],
    queryFn: () => getComponent(selectedComponentId!),
    enabled: Boolean(selectedComponentId && !isSingleEquipment),
    retry: false,
  });
  const firstComponentId = componentsQuery.data?.data[0]?.component_id;
  const unavailableComponent = componentDetail.isError ||
    (componentDetail.isSuccess && componentDetail.data.asset_id !== assetId);

  useEffect(() => {
    if (isSingleEquipment || componentControls.hasCriteria || !firstComponentId ||
      (selectedComponentId && !unavailableComponent) || selectedComponentId === firstComponentId) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("component", firstComponentId);
    setSearchParams(nextParams, { replace: true, preventScrollReset: true });
  }, [componentControls.hasCriteria, firstComponentId, isSingleEquipment, searchParams,
    selectedComponentId, setSearchParams, unavailableComponent]);

  const selectedComponent = isSingleEquipment ? selfComponent.data?.data[0] ?? null :
    componentDetail.data?.asset_id === assetId ? componentDetail.data ?? null : null;

  const certificateControls = useListControls("certificates", ["status", "test_id"]);
  const certificatesQuery = useQuery({
    queryKey: ["certificates", selectedComponent?.component_id, certificateControls.query],
    queryFn: () => listCertificatesByComponent(selectedComponent!.component_id,
      certificateControls.page, certificateControls.query.limit, { ...certificateControls.query, sort: "RISK" }),
    enabled: Boolean(selectedComponent?.component_id),
  });


  const categoryMap = useMemo(
    () => {
      const labels = new Map<string, string>();
      for (const category of (scopeCategoriesQuery.data || []).flat()) {
        const label = `${category.main_category_name} › ${category.category_name}`;
        labels.set(category.scope_category_id, label);
        if (!labels.has(category.category_id)) {
          labels.set(category.category_id, label);
        }
      }
      return labels;
    },
    [scopeCategoriesQuery.data]
  );

  const categoryDetailMap = useMemo(
    () => {
      const categories = new Map<string, CatalogScopeCategory>();
      for (const category of (scopeCategoriesQuery.data || []).flat()) {
        categories.set(category.scope_category_id, category);
        if (!categories.has(category.category_id)) {
          categories.set(category.category_id, category);
        }
      }
      return categories;
    },
    [scopeCategoriesQuery.data]
  );

  const groupedComponents = useMemo(() => {
    const sections: ComponentGroupSection[] = [];

    for (const component of componentsQuery.data?.data ?? []) {
      if (component.component_kind === "SELF") {
        continue;
      }
      const categoryKey = component.scope_category_id || component.category_id;
      const category = categoryKey ? categoryDetailMap.get(categoryKey) : undefined;
      const categoryName = category?.category_name || "Uncategorized";
      const mainCategoryName = category?.main_category_name || "Other categories";
      const sectionKey = category ? `${category.scope_id}:${category.main_category_id}` : mainCategoryName;
      const groupKey = category?.scope_category_id || `${sectionKey}::${categoryName}`;
      const existingSection = sections[sections.length - 1];
      const section =
        existingSection && existingSection.key === sectionKey
          ? existingSection
          : (() => {
              const nextSection = {
                key: sectionKey,
                mainCategoryName,
                groups: [] as Array<{
                  key: string;
                  categoryName: string;
                  items: ComponentRecord[];
                }>,
              };
              sections.push(nextSection);
              return nextSection;
            })();
      const existingGroup = section.groups[section.groups.length - 1];

      if (existingGroup && existingGroup.key === groupKey) {
        existingGroup.items.push(component);
        continue;
      }

      section.groups.push({
        key: groupKey,
        categoryName,
        items: [component],
      });
    }

    return sections;
  }, [categoryDetailMap, componentsQuery.data]);

  if (!assetId) {
    return <PageError description="The asset route is missing." title="Invalid route" />;
  }

  if (
    assetQuery.isLoading ||
    catalogScopesQuery.isLoading ||
    scopeCategoriesQuery.isLoading ||
    testTypesQuery.isLoading ||
    (isSingleEquipment && equipmentQuery.isLoading)
  ) {
    return <PageLoading>{"Loading the asset workspace\u2026"}</PageLoading>;
  }

  if (
    assetQuery.isError ||
    catalogScopesQuery.isError ||
    scopeCategoriesQuery.isError ||
    testTypesQuery.isError ||
    (isSingleEquipment && equipmentQuery.isError) ||
    !assetQuery.data ||
    !testTypesQuery.data
  ) {
    return (
      <PageError
        description="The asset workspace could not be loaded."
        onRetry={() => {
          void assetQuery.refetch();
          void componentsQuery.refetch();
          void catalogScopesQuery.refetch();
          void scopeCategoriesQuery.refetch();
          void testTypesQuery.refetch();
          if (isSingleEquipment) {
            void equipmentQuery.refetch();
          }
        }}
      />
    );
  }

  const testTypeMap = new Map(
    testTypesQuery.data.map((testType: TestType) => [testType.test_id, testType])
  );


  const componentCount = isSingleEquipment ? 1 : componentTotal.data?.meta.total ?? 0;
  const certificateItems = certificatesQuery.data?.data ?? [];
  const handleComponentSelect = (componentId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("component", componentId);
    nextParams.delete("certificates.page");
    setSearchParams(nextParams);
  };

  return (
    <AssetWorkspaceView
      asset={assetQuery.data}
      assetId={assetId}
      categoryMap={categoryMap}
      testTypes={testTypeMap}
      certificateControls={certificateControls}
      certificateMeta={certificatesQuery.data?.meta}
      componentControls={componentControls}
      componentMeta={componentsQuery.data?.meta}
      componentError={componentsQuery.isError}
      componentLoading={componentsQuery.isPending}
      certificateItems={certificateItems}
      certificatesError={certificatesQuery.isError}
      certificatesLoading={certificatesQuery.isLoading}
      componentCount={componentCount}
      equipment={equipmentQuery.data}
      groupedComponents={groupedComponents}
      isAdmin={isAdmin}
      isSingleEquipment={isSingleEquipment}
      navigate={navigate}
      onComponentSelect={handleComponentSelect}
      onRetryComponents={() => void componentsQuery.refetch()}
      onRetryCertificates={() => void certificatesQuery.refetch()}
      selectedComponent={selectedComponent}
      selectedComponentId={selectedComponentId}
      selectedCategoryName={categoryDetailMap.get(componentControls.filters.category_id)?.category_name}
    />
  );
}

function AssetWorkspaceView(props: AssetWorkspaceViewProps) {
  return (
    <ContentLayout header={<AssetWorkspaceHeader {...props} />}>
      <div className="asset-workspace">
        <div className={`asset-workspace-grid${props.isSingleEquipment ? " asset-workspace-grid--single" : ""}`}>
          {!props.isSingleEquipment && (
            <AssetComponentNavigator
              key={props.assetId}
              assetId={props.assetId}
              componentCount={props.componentCount}
              controls={props.componentControls}
              groups={props.groupedComponents}
              selectedComponentId={props.selectedComponentId}
              selectedCategoryName={props.selectedCategoryName}
              meta={props.componentMeta}
              error={props.componentError}
              loading={props.componentLoading}
              onRetry={props.onRetryComponents}
              onSelect={props.onComponentSelect}
              onCreate={props.isAdmin ? () => props.navigate(`/assets/${props.assetId}/components/new`) : undefined}
            />
          )}
          <WorkspaceDetail {...props} />
        </div>
      </div>
    </ContentLayout>
  );
}

function AssetWorkspaceHeader({
  asset,
  assetId,
  isAdmin,
  isSingleEquipment,
  navigate,
}: AssetWorkspaceViewProps) {
  return (
    <Header
      actions={
        <div className="asset-workspace-actions">
          <Button variant="primary" onClick={() => navigate("/dashboard")}>Open dashboard</Button>
          {isAdmin && !isSingleEquipment && (
            <Button onClick={() => navigate(`/assets/${assetId}/components/new`)}>Add component</Button>
          )}
          <ButtonDropdown
            items={[
              { id: "work-orders", text: "View work orders", href: `/work-orders?asset_id=${assetId}` },
              { id: "datasheet", text: "Open datasheet", href: asset.datasheet || undefined,
                external: true, externalIconAriaLabel: "Opens in a new tab", disabled: !asset.datasheet },
              ...(isAdmin ? [{ id: "edit-asset", text: "Edit asset", href: `/assets/${assetId}/edit` }] : []),
            ]}
            onItemFollow={(event) => {
              if (event.detail.id === "datasheet" || !event.detail.href) return;
              event.preventDefault();
              navigate(event.detail.href);
            }}
          >
            More actions
          </ButtonDropdown>
        </div>
      }
      variant="h1"
    >
      {asset.name}
    </Header>
  );
}


function AssetContextStrip({ asset }: { asset: Asset }) {
  return (
    <Container>
      <div className="asset-context-strip">
        <div className="asset-context-strip__item">
          <Box variant="awsui-key-label">Status</Box>
          <Availability quarantined={asset.quarantined} status={asset.status} />
        </div>
        <div className="asset-context-strip__item">
          <Box variant="awsui-key-label">Location</Box>
          <Box>{asset.location || "Not set"}</Box>
        </div>
        <div className="asset-context-strip__item">
          <Box variant="awsui-key-label">Assigned project</Box>
          <Box>{asset.assigned_project || "Not set"}</Box>
        </div>
      </div>
    </Container>
  );
}

function WorkspaceDetail(props: AssetWorkspaceViewProps) {
  return (
    <div className="asset-workspace-grid__detail">
      <SpaceBetween direction="vertical" size="l">
        <AssetContextStrip asset={props.asset} />
        <ComponentDetailPanel {...props} />
        <AssetWorkspaceCertificates
          assetId={props.assetId}
          componentId={props.selectedComponent?.component_id}
          isSingleEquipment={props.isSingleEquipment}
          testTypes={props.testTypes}
          controls={props.certificateControls}
          items={props.certificateItems}
          meta={props.certificateMeta}
          error={props.certificatesError}
          loading={props.certificatesLoading}
          onRetry={props.onRetryCertificates}
        />
      </SpaceBetween>
    </div>
  );
}

function ComponentDetailPanel(props: AssetWorkspaceViewProps) {
  return (
    <Container header={<ComponentDetailHeader {...props} />}>
      {props.selectedComponent ? <ComponentDetailBody {...props} /> : <NoComponentDetail {...props} />}
    </Container>
  );
}

function ComponentDetailHeader({
  assetId,
  categoryMap,
  equipment,
  isAdmin,
  isSingleEquipment,
  navigate,
  selectedComponent,
}: AssetWorkspaceViewProps) {
  return (
    <Header
      actions={
        selectedComponent && isAdmin ? (
          <div className="asset-workspace-actions">
            {!isSingleEquipment ? (
              <Button
                onClick={() =>
                  navigate(`/assets/${assetId}/components/${selectedComponent.component_id}/edit`)
                }
              >
                Edit component
              </Button>
            ) : null}
            <Button
              variant="primary"
              onClick={() =>
                navigate(`/assets/${assetId}/components/${selectedComponent.component_id}/certificates/new`)
              }
            >
              Add certificate
            </Button>
          </div>
        ) : undefined
      }
      description={
        selectedComponent
          ? isSingleEquipment
            ? equipment?.equipment_type_name || "Equipment detail"
            : (selectedComponent.scope_category_id &&
                categoryMap.get(selectedComponent.scope_category_id)) ||
              (selectedComponent.category_id && categoryMap.get(selectedComponent.category_id)) ||
              "Component detail"
          : isSingleEquipment
            ? "Equipment context could not be loaded."
            : "Select a component from the left pane."
      }
      variant="h2"
    >
      {selectedComponent
        ? isSingleEquipment
          ? "Equipment details"
          : selectedComponent.name
        : "Component details"}
    </Header>
  );
}

function ComponentDetailBody(props: AssetWorkspaceViewProps) {
  if (props.isSingleEquipment) {
    return <SingleEquipmentDetail {...props} />;
  }

  return <ComponentRecordDetail component={props.selectedComponent!} />;
}

function SingleEquipmentDetail({
  asset,
  equipment,
  selectedComponent,
}: AssetWorkspaceViewProps) {
  return (
    <dl className="asset-workspace-fields">
      <WorkspaceField label="Equipment type" value={equipment?.equipment_type_name} />
      <WorkspaceField label="Equipment reference" value={equipment?.display_id} />
      <WorkspaceField label="Certificate reference" value={selectedComponent?.display_id} />
      <WorkspaceField label="Location" value={selectedComponent?.location || asset.location} />
      <WorkspaceField label="Project" value={selectedComponent?.assigned_project || asset.assigned_project} />
    </dl>
  );
}

function ComponentRecordDetail({ component }: { component: ComponentRecord }) {
  return (
    <dl className="asset-workspace-fields">
      <WorkspaceField label="Manufacturer" value={component.manufacturer} />
      <WorkspaceField label="Model" value={component.model} />
      <WorkspaceField label="Safety critical" value={humanizeEnum(component.safety_critical)} />
      <WorkspaceField label="Location" value={component.location} />
      <WorkspaceField label="Project" value={component.assigned_project} />
    </dl>
  );
}

function WorkspaceField({ label, value }: { label: string; value?: string | null }) {
  return <div><dt>{label}</dt><dd>{value || "Not set"}</dd></div>;
}

function NoComponentDetail({ isSingleEquipment }: AssetWorkspaceViewProps) {
  return (
    <Box color="text-body-secondary">
      {isSingleEquipment
        ? "Equipment details are not available yet."
        : "Choose a component to show its certificate records here."}
    </Box>
  );
}
