import { Alert, Button, Input, Modal, Pagination, SpaceBetween, Table } from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { assignEquipmentType, listAssets } from "../../lib/api/ams";
import { useFlashbar } from "../../providers/flashbar-context";
import { EquipmentTypePicker } from "./EquipmentTypePicker";

export function UnclassifiedAssets({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return <>
    <Button onClick={() => onOpenChange(true)}>View unclassified equipment</Button>
    {open && <Modal visible header="Unclassified equipment" size="large"
      closeAriaLabel="Close unclassified equipment" onDismiss={() => onOpenChange(false)}>
      <AssignmentList />
    </Modal>}
  </>;
}

function AssignmentList() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const cache = useQueryClient();
  const { success } = useFlashbar();
  const records = useQuery({
    queryKey: ["assets", "unclassified", page, search],
    queryFn: () => listAssets(page, 10, { scope: "UNCLASSIFIED", search }),
  });
  const assign = useMutation({
    mutationFn: (id: string) => assignEquipmentType(id, choices[id]),
    onSuccess: async (_, id) => {
      if (page > 1 && records.data?.data.length === 1) setPage(page - 1);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["assets"] }),
        cache.invalidateQueries({ queryKey: ["asset", id] }),
        cache.invalidateQueries({ queryKey: ["dashboard", id] }),
      ]);
      success("Classification saved", "The record is now in its assigned workspace.");
    },
  });
  return <SpaceBetween size="m">
    <Input type="search" ariaLabel="Search unclassified assets" placeholder="Search unclassified assets" value={search}
      onChange={({ detail }) => { setSearch(detail.value); setPage(1); }} />
    {assign.isError && <Alert type="error">{assign.error.message}</Alert>}
    {records.isError && <Alert type="error" action={<Button onClick={() => void records.refetch()}>Retry</Button>}>Unable to load unclassified assets.</Alert>}
    <Table variant="embedded" items={records.data?.data ?? []} loading={records.isPending} trackBy="asset_id"
      empty="No unclassified assets found" wrapLines
      columnDefinitions={[
        { id: "asset", header: "Asset", cell: item => item.name + " · " + item.display_id },
        { id: "location", header: "Location", cell: item => item.location || "Not set" },
        { id: "type", header: "Equipment type", minWidth: 200, cell: item =>
          <EquipmentTypePicker value={choices[item.asset_id] ?? ""} allLabel="Choose a type"
            onChange={id => setChoices(current => ({ ...current, [item.asset_id]: id }))} /> },
        { id: "action", header: "Action", cell: item =>
          <Button disabled={!choices[item.asset_id] || assign.isPending} onClick={() => assign.mutate(item.asset_id)}>Assign</Button> },
      ]} />
    {(records.data?.meta.total_pages ?? 0) > 1 && <Pagination currentPageIndex={page} pagesCount={records.data!.meta.total_pages}
      onChange={({ detail }) => setPage(detail.currentPageIndex)} />}
  </SpaceBetween>;
}
