import { Button, FormField, Input, Pagination, Popover, SpaceBetween, TextFilter } from "@cloudscape-design/components";
import { useEffect, useState, type ReactNode } from "react";
import type { PaginationMeta } from "../../types/ams";
import { Select } from "./OptimizedSelect";
import type { ListControls } from "./useListControls";

interface FilterOption {
  value: string;
  label: string;
}

export interface ListFacet {
  key: string;
  label: string;
  allLabel?: string;
  options: readonly FilterOption[];
  clear?: readonly string[] | ((value: string) => readonly string[]);
}

export function ListFilters({
  controls,
  label,
  facets = [],
  children,
  compact = false,
}: {
  controls: ListControls;
  label: string;
  facets?: readonly ListFacet[];
  children?: ReactNode;
  compact?: boolean;
}) {
  const search = <TextFilter filteringAriaLabel={label} filteringPlaceholder={label} filteringText={controls.text}
    onChange={({ detail }) => controls.onSearch(detail.filteringText.slice(0, 200))} />;

  const facetSelect = ({ key, label: title, options, clear = [], allLabel = "All" }: ListFacet) => {
    const all = { label: allLabel, value: "" };
    return <Select
      ariaLabel={title}
      filteringType="none"
      options={[all, ...options]}
      selectedOption={options.find(({ value }) => value === controls.filters[key]) ?? all}
      onChange={({ detail }) => {
        const value = detail.selectedOption.value ?? "";
        const fieldsToClear = typeof clear === "function" ? clear(value) : clear;
        controls.setFilters({
          ...Object.fromEntries(fieldsToClear.map((field) => [field, ""])),
          [key]: value,
        });
      }}
    />;
  };
  const clearButton = controls.hasCriteria && <Button onClick={controls.clear}>Clear filters</Button>;

  if (compact) {
    return (
      <div className="compact-list-filters">
        <div className="compact-list-filters__search">{search}</div>
        {facets.map((facet) => <div key={facet.key} className="compact-list-filters__facet">{facetSelect(facet)}</div>)}
        <Popover
          header="Certificate filters"
          dismissAriaLabel="Close certificate filters"
          position="bottom"
          size="medium"
          fixedWidth
          triggerType="custom"
          renderWithPortal
          content={<SpaceBetween size="s">{children}{clearButton}</SpaceBetween>}
        >
          <Button ariaLabel="More certificate filters">Filters</Button>
        </Popover>
      </div>
    );
  }

  return (
    <SpaceBetween size="s">
      {search}
      {(facets.length > 0 || children || controls.hasCriteria) && (
        <div className="list-filter-facets">
          {facets.map((facet) => <FormField key={facet.key} label={facet.label}>{facetSelect(facet)}</FormField>)}
          {children}
          {clearButton}
        </div>
      )}
    </SpaceBetween>
  );
}

export function ListPagination({ controls, meta }: { controls: ListControls; meta?: PaginationMeta }) {
  const { page, setPage } = controls;
  useEffect(() => {
    if (meta?.page === page && page > meta.total_pages) setPage(meta.total_pages, true);
  }, [meta, page, setPage]);
  if (!meta || (meta.total_pages <= 1 && controls.page === 1)) return null;
  return (
    <Pagination currentPageIndex={Math.min(controls.page, meta.total_pages)} pagesCount={meta.total_pages}
      onChange={({ detail }) => controls.setPage(detail.currentPageIndex)} />
  );
}

export function TextFacet({
  label, value, onApply,
}: {
  label: string;
  value: string;
  onApply: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  const apply = () => {
    const next = text.trim();
    if (next !== value) onApply(next);
  };
  return (
    <FormField label={label}>
      <Input ariaLabel={label} value={text} onChange={({ detail }) => setText(detail.value)}
        onBlur={apply} onKeyDown={({ detail }) => { if (detail.key === "Enter") apply(); }} />
    </FormField>
  );
}
