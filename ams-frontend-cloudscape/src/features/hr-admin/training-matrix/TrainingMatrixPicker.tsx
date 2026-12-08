import { Box, Checkbox, Pagination, SpaceBetween, TextFilter } from "@cloudscape-design/components";
import { useState } from "react";

export interface MatrixOption {
  id: string;
  label: string;
  description?: string;
}

const pageSize = 8;

export function TrainingMatrixPicker({ label, filterLabel, options, selected, onChange }: {
  label: string;
  filterLabel: string;
  options: MatrixOption[];
  selected: string[];
  onChange: (selection: string[]) => void;
}) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const query = filter.trim().toLocaleLowerCase();
  const selectedIds = new Set(selected);
  const matches = options.filter(({ label, description }) =>
    `${label} ${description ?? ""}`.toLocaleLowerCase().includes(query)
  );
  const matchesSelected = matches.filter(({ id }) => selectedIds.has(id)).length;
  const pagesCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pagesCount);

  function changeMatches(checked: boolean) {
    if (checked) {
      onChange(Array.from(new Set([...selected, ...matches.map(({ id }) => id)])));
      return;
    }
    const matchingIds = new Set(matches.map(({ id }) => id));
    onChange(selected.filter((id) => !matchingIds.has(id)));
  }

  return (
    <fieldset className="training-matrix-picker">
      <legend>{label}</legend>
      <SpaceBetween size="s">
        <TextFilter
          filteringAriaLabel={filterLabel}
          filteringPlaceholder={filterLabel}
          filteringText={filter}
          onChange={({ detail }) => {
            setFilter(detail.filteringText);
            setPage(1);
          }}
        />
        <Checkbox
          checked={matches.length > 0 && matchesSelected === matches.length}
          indeterminate={matchesSelected > 0 && matchesSelected < matches.length}
          disabled={!matches.length}
          onChange={({ detail }) => changeMatches(detail.checked)}
        >
          {query ? "Select all matches" : "Select all"}
        </Checkbox>
        {matches.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(({ id, label, description }) => (
          <Checkbox
            key={id}
            checked={selectedIds.has(id)}
            description={description}
            onChange={({ detail }) => onChange(detail.checked ? [...selected, id] : selected.filter((value) => value !== id))}
          >
            {label}
          </Checkbox>
        ))}
        {matches.length === 0 && <Box color="text-body-secondary">No matches</Box>}
        {pagesCount > 1 && (
          <Pagination
            currentPageIndex={currentPage}
            pagesCount={pagesCount}
            ariaLabels={{
              nextPageLabel: `Next page of ${label.toLowerCase()}`,
              previousPageLabel: `Previous page of ${label.toLowerCase()}`,
              pageLabel: (pageNumber) => `Page ${pageNumber} of ${label.toLowerCase()}`,
            }}
            onChange={({ detail }) => setPage(detail.currentPageIndex)}
          />
        )}
      </SpaceBetween>
    </fieldset>
  );
}
