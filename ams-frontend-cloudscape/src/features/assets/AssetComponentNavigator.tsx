import { Alert, Box, Button, Container, ExpandableSection, Header, SpaceBetween } from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AssetCategoryFilter } from "../../components/shared/AssetComponentFilters";
import { ListFilters } from "../../components/shared/ListFilters";
import { PageEmpty } from "../../components/shared/PageStates";
import type { ListControls } from "../../components/shared/useListControls";
import { listAllAssetComponentCategories, listAllComponentsByAsset } from "../../lib/api/ams";
import type { CatalogScopeCategory, ComponentRecord } from "../../types/ams";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";

type ComponentCategory = {
  category_id: string;
  category_name: string;
  items?: ComponentRecord[];
};

type ComponentSection = {
  key: string;
  mainCategoryName: string;
  categories: ComponentCategory[];
};

type AssetComponentNavigatorProps = {
  assetId: string;
  componentCount?: number;
  controls: ListControls;
  categoryDetails: Map<string, CatalogScopeCategory>;
  selectedComponentId: string | null;
  selectedCategoryId?: string | null;
  onSelect: (componentId: string) => void;
  onCreate?: () => void;
};

function groupSearchResults(items: ComponentRecord[], categoryDetails: Map<string, CatalogScopeCategory>) {
  const categories = new Map<string, ComponentCategory & { items: ComponentRecord[] }>();
  for (const item of items) {
    const id = item.scope_category_id || item.category_id || "uncategorized";
    const category = categories.get(id);
    if (category) {
      category.items.push(item);
    } else {
      categories.set(id, {
        category_id: id,
        category_name: categoryDetails.get(id)?.category_name ?? "Uncategorized",
        items: [item],
      });
    }
  }
  return [...categories.values()];
}

function groupCategories(categories: ComponentCategory[], categoryDetails: Map<string, CatalogScopeCategory>) {
  const sections = new Map<string, ComponentSection>();
  for (const category of categories) {
    const detail = categoryDetails.get(category.category_id);
    const key = detail ? `${detail.scope_id}:${detail.main_category_id}` : "other";
    const section = sections.get(key);
    if (section) {
      section.categories.push(category);
    } else {
      sections.set(key, {
        key,
        mainCategoryName: detail?.main_category_name ?? "Other categories",
        categories: [category],
      });
    }
  }
  return [...sections.values()];
}

export function AssetComponentNavigator({
  assetId, componentCount, controls, categoryDetails, selectedComponentId, selectedCategoryId, onSelect, onCreate,
}: AssetComponentNavigatorProps) {
  const { search } = controls.query;
  const categoryFilter = controls.filters.category_id;
  const categoriesQuery = useQuery({
    queryKey: ["components", assetId, "catalog-categories"],
    queryFn: ({ signal }) => listAllAssetComponentCategories(assetId, signal),
    enabled: !search,
  });
  const searchQuery = useQuery({
    queryKey: ["components", assetId, "catalog-search", search, categoryFilter],
    queryFn: ({ signal }) => listAllComponentsByAsset(assetId, {
      search, category_id: categoryFilter, component_kind: "NORMAL", sort: "CATALOG",
    }, signal),
    enabled: Boolean(search),
  });
  const activeQuery = search ? searchQuery : categoriesQuery;
  const categories = search
    ? groupSearchResults(searchQuery.data ?? [], categoryDetails)
    : (categoriesQuery.data ?? []).filter(({ category_id }) =>
      !categoryFilter || category_id === categoryFilter || categoryDetails.get(category_id)?.category_id === categoryFilter
    );
  const sections = groupCategories(categories, categoryDetails);
  const shownCount = search ? searchQuery.data?.length : categoryFilter ? undefined : componentCount;

  return (
    <div className="asset-workspace-grid__nav">
      <Container
        header={<Header counter={shownCount == null ? undefined : `(${shownCount.toLocaleString()})`} variant="h2">Components</Header>}
      >
        <SpaceBetween size="m">
          <ListFilters controls={controls} label="Search components" filterPopover="Component filters">
            <AssetCategoryFilter assetId={assetId} controls={controls} sortByCatalog selectedCategoryName={categoryDetails.get(categoryFilter)?.category_name} />
          </ListFilters>
          {activeQuery.isError ? <Alert type="error" action={<Button onClick={() => void activeQuery.refetch()}>Retry</Button>}>Components could not be loaded.</Alert> :
            activeQuery.isPending ? <div role="status">Loading components…</div> :
            sections.length === 0 && (search || categoryFilter) ? <Box>No components match these filters.</Box> :
            sections.length === 0 ? <PageEmpty
              embedded
              action={onCreate && <Button variant="primary" onClick={onCreate}>Create first component</Button>}
              title="No components in this asset"
              description="Add a component to track its certificates."
            /> : (
              <AssetComponentTree
                key={`${categoryFilter}:${search}`}
                assetId={assetId}
                sections={sections}
                selectedComponentId={selectedComponentId}
                selectedCategoryId={selectedCategoryId}
                showMatches={Boolean(search || categoryFilter)}
                onSelect={onSelect}
              />
            )}
        </SpaceBetween>
      </Container>
    </div>
  );
}

function AssetComponentTree({ assetId, sections, selectedCategoryId, showMatches, selectedComponentId, onSelect }: {
  assetId: string;
  sections: ComponentSection[];
  selectedCategoryId?: string | null;
  showMatches: boolean;
} & ComponentSelection) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const selectedSection = sections.find((section) => section.categories.some(({ category_id }) => category_id === selectedCategoryId));
  const setBranchOpen = (key: string, open: boolean) => setExpanded((current) => ({ ...current, [key]: open }));

  return (
    <div className="asset-component-tree" role="region" aria-label="Component categories" tabIndex={0}>
      {sections.map((section) => {
        const sectionOpen = expanded[section.key] ?? (showMatches || section === selectedSection);
        return (
          <ExpandableSection
            key={section.key}
            className="asset-component-tree__main"
            headerText={section.mainCategoryName}
            headingTagOverride="h3"
            expanded={sectionOpen}
            onChange={({ detail }) => setBranchOpen(section.key, detail.expanded)}
          >
            {sectionOpen && <div className="asset-component-tree__branches">
              {section.categories.map(({ category_id, category_name, items }) => {
                const categoryOpen = expanded[category_id] ?? (showMatches || category_id === selectedCategoryId);
                return (
                  <ExpandableSection
                    key={category_id}
                    className="asset-component-tree__subcategory"
                    headerText={category_name}
                    headingTagOverride="h4"
                    expanded={categoryOpen}
                    onChange={({ detail }) => setBranchOpen(category_id, detail.expanded)}
                  >
                    {categoryOpen && (items
                      ? <ComponentRows items={items} selectedComponentId={selectedComponentId} onSelect={onSelect} />
                      : <AssetCategoryComponents assetId={assetId} categoryId={category_id} selectedComponentId={selectedComponentId} onSelect={onSelect} />)}
                  </ExpandableSection>
                );
              })}
            </div>}
          </ExpandableSection>
        );
      })}
    </div>
  );
}

type ComponentSelection = {
  selectedComponentId: string | null;
  onSelect: (componentId: string) => void;
};

function AssetCategoryComponents({ assetId, categoryId, selectedComponentId, onSelect }: {
  assetId: string;
  categoryId: string;
} & ComponentSelection) {
  const componentsQuery = useQuery({
    queryKey: ["components", assetId, "catalog-category", categoryId],
    queryFn: ({ signal }) => listAllComponentsByAsset(assetId, {
      category_id: categoryId, component_kind: "NORMAL", sort: "CATALOG",
    }, signal),
  });

  if (componentsQuery.isError) {
    return <Alert type="error" action={<Button onClick={() => void componentsQuery.refetch()}>Retry</Button>}>This category could not be loaded.</Alert>;
  }
  if (componentsQuery.isPending) return <div role="status">Loading components…</div>;
  if (!componentsQuery.data.length) return <Box color="text-body-secondary">No components in this category.</Box>;
  return <ComponentRows items={componentsQuery.data} selectedComponentId={selectedComponentId} onSelect={onSelect} />;
}

function ComponentRows({ items, selectedComponentId, onSelect }: { items: ComponentRecord[] } & ComponentSelection) {
  return (
    <div className="component-list-group__items">
      {items.map((component) => (
        <ComponentListItem key={component.component_id} component={component} selected={component.component_id === selectedComponentId} onSelect={onSelect} />
      ))}
    </div>
  );
}

function ComponentListItem({ component, selected, onSelect }: {
  component: ComponentRecord;
  selected: boolean;
  onSelect: (componentId: string) => void;
}) {
  return (
    <button
      className="component-list-item"
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(component.component_id)}
    >
      <span className="component-list-item__header">
        <span className="component-list-item__name">{component.name}</span>
        <span className="component-list-item__id" translate="no">{component.display_id}</span>
      </span>
      {(component.serial_number || component.quarantined) && (
        <span className="component-list-item__meta">
          {component.serial_number && <span>{component.serial_number}</span>}
          {component.quarantined && <Availability quarantined />}
        </span>
      )}
    </button>
  );
}
