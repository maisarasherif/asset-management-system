import { FormField } from "@cloudscape-design/components";
import { useState, type ReactNode } from "react";
import { listClientAssetCertificateTypes } from "../../lib/api/ams";
import { staffTestTypePickerQuery } from "../../lib/api/picker-queries";
import type { TestType } from "../../types/ams";
import { ListFilters } from "./ListFilters";
import { PagedSelect } from "./PagedSelect";
import type { ListControls } from "./useListControls";

const certificateStatusFacet = { key: "status", label: "Validity", options: [
  { value: "VALID", label: "Valid" }, { value: "EXPIRING_SOON", label: "Expiring soon" },
  { value: "EXPIRED", label: "Expired" }, { value: "PENDING", label: "Pending" },
] };

const toTestOption = (item: Pick<TestType, "test_id" | "test_name">) => ({ label: item.test_name, value: item.test_id });

export function CertificateListFilters({ controls, clientAssetId, children, compact = false, filterPopover }: {
  controls: ListControls;
  clientAssetId?: string;
  children?: ReactNode;
  compact?: boolean;
  filterPopover?: string;
}) {
  const [selected, setSelected] = useState<ReturnType<typeof toTestOption> | null>(null);
  const testId = controls.filters.test_id;
  const facets = compact ? [{ ...certificateStatusFacet, label: "Status", allLabel: "All statuses" }] : [certificateStatusFacet];
  return <ListFilters controls={controls} label="Search certificates" facets={facets} compact={compact} filterPopover={filterPopover}>
    <FormField label="Certificate type">
      <PagedSelect label="Certificate type"
        queryKey={clientAssetId ? ["test-types", "certificate-filter", clientAssetId] : staffTestTypePickerQuery.queryKey}
        load={(page, search) => clientAssetId
          ? listClientAssetCertificateTypes(clientAssetId, { page, search, limit: 20 })
          : staffTestTypePickerQuery.load(page, search)}
        getOption={toTestOption} allLabel="All certificate types"
        selected={selected?.value === testId ? selected : testId ? { value: testId, label: "Selected type" } : null}
        onSelect={(_, item) => {
          setSelected(item ? toTestOption(item) : null);
          controls.setFilters({ test_id: item?.test_id ?? "" });
        }} />
    </FormField>
    {children}
  </ListFilters>;
}
