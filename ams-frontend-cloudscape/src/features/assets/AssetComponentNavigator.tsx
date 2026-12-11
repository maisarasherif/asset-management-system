import { Alert, Box, Button, Container, ExpandableSection, Header, SpaceBetween } from "@cloudscape-design/components";
import { useState } from "react";
import { AssetCategoryFilter } from "../../components/shared/AssetComponentFilters";
import { ListFilters, ListPagination } from "../../components/shared/ListFilters";
import { PageEmpty } from "../../components/shared/PageStates";
import type { ListControls } from "../../components/shared/useListControls";
import type { ComponentRecord, PaginationMeta } from "../../types/ams";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";

export type ComponentGroupSection = {
  key: string;
  mainCategoryName: string;
  groups: Array<{
    key: string;
    categoryName: string;
    items: ComponentRecord[];
  }>;
};

type AssetComponentNavigatorProps = {
  assetId: string;
  componentCount: number;
  controls: ListControls;
  groups: ComponentGroupSection[];
  selectedComponentId: string | null;
  selectedCategoryName?: string;
  meta?: PaginationMeta;
  error: boolean;
  loading: boolean;
  onSelect: (componentId: string) => void;
  onRetry: () => void;
  onCreate?: () => void;
};

export function AssetComponentNavigator({
  assetId, componentCount, controls, groups, selectedComponentId, selectedCategoryName,
  meta, error, loading, onSelect, onRetry, onCreate,
}: AssetComponentNavigatorProps) {
  const filtered = controls.hasCriteria;
  const shownCount = filtered ? meta?.total : componentCount;
  const first = meta ? (meta.page - 1) * meta.limit + 1 : 0;
  const last = meta ? Math.min(meta.page * meta.limit, meta.total) : 0;
  const footer = meta && (meta.total_pages > 1 || controls.page > 1) && (
    <div className="asset-component-tree__pagination">
      <ListPagination controls={controls} meta={meta} />
      {first <= last && <Box color="text-body-secondary" fontSize="body-s">
        {first.toLocaleString()}–{last.toLocaleString()} of {meta.total.toLocaleString()}
      </Box>}
    </div>
  );

  return (
    <div className="asset-workspace-grid__nav">
      <Container
        header={<Header counter={shownCount == null ? undefined : `(${shownCount.toLocaleString()})`} variant="h2">Components</Header>}
        footer={footer || undefined}
      >
        <SpaceBetween size="m">
          <ListFilters controls={controls} label="Search components" filterPopover="Component filters">
            <AssetCategoryFilter assetId={assetId} controls={controls} sortByCatalog selectedCategoryName={selectedCategoryName} />
          </ListFilters>
          {error ? <Alert type="error" action={<Button onClick={onRetry}>Retry</Button>}>Components could not be loaded.</Alert> :
            loading ? <div role="status">Loading components…</div> :
            groups.length === 0 && filtered ? <Box>No components match these filters.</Box> :
            groups.length === 0 ? <PageEmpty
              embedded
              action={onCreate && <Button variant="primary" onClick={onCreate}>Create first component</Button>}
              title="No components in this asset"
              description="Add a component to track its certificates."
            /> : (
              <AssetComponentTree
                key={`${controls.filters.category_id}:${controls.query.search}`}
                groups={groups}
                selectedComponentId={selectedComponentId}
                showMatches={Boolean(controls.query.search || controls.filters.category_id)}
                onSelect={onSelect}
              />
            )}
        </SpaceBetween>
      </Container>
    </div>
  );
}

function AssetComponentTree({ groups, selectedComponentId, showMatches, onSelect }: {
  groups: ComponentGroupSection[];
  selectedComponentId: string | null;
  showMatches: boolean;
  onSelect: (componentId: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const includesSelection = ({ items }: ComponentGroupSection["groups"][number]) =>
    items.some(({ component_id }) => component_id === selectedComponentId);
  const selectedSection = groups.find((section) => section.groups.some(includesSelection)) ?? groups[0];
  const selectedGroup = selectedSection?.groups.find(includesSelection) ?? selectedSection?.groups[0];
  const setBranchOpen = (key: string, open: boolean) => setExpanded((current) => ({ ...current, [key]: open }));

  return (
    <div className="asset-component-tree">
      {groups.map((section) => (
        <ExpandableSection
          key={section.key}
          className="asset-component-tree__main"
          headerText={section.mainCategoryName}
          headingTagOverride="h3"
          expanded={expanded[section.key] ?? (showMatches || section === selectedSection)}
          onChange={({ detail }) => setBranchOpen(section.key, detail.expanded)}
        >
          <div className="asset-component-tree__branches">
            {section.groups.map((group) => (
              <ExpandableSection
                key={group.key}
                className="asset-component-tree__subcategory"
                headerText={group.categoryName}
                headingTagOverride="h4"
                expanded={expanded[group.key] ?? (showMatches || group === selectedGroup)}
                onChange={({ detail }) => setBranchOpen(group.key, detail.expanded)}
              >
                <div className="component-list-group__items">
                  {group.items.map((component) => (
                    <ComponentListItem
                      key={component.component_id}
                      component={component}
                      selected={component.component_id === selectedComponentId}
                      onSelect={onSelect}
                    />
                  ))}
                </div>
              </ExpandableSection>
            ))}
          </div>
        </ExpandableSection>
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
