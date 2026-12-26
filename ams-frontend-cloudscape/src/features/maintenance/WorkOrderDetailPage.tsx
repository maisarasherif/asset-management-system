
import { Input, Button, ColumnLayout, Container, ContentLayout, FormField, Header, SpaceBetween, StatusIndicator, Textarea, type SelectProps } from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { PagedSelect } from "../../components/shared/PagedSelect";
import { PageError, PageLoading } from "../../components/shared/PageStates";
import { RouterLink } from "../../components/shared/RouterLink";
import { listPartUsage, getWorkOrder, listTechnicians, maintenanceWrite } from "../../lib/api/maintenance";
import type { PartUsage, WorkOrderDetail } from "../../types/maintenance";
import { formatDateTime, humanizeEnum } from "../../utils/format";
import { Dialog } from "./shared";
import { PartsUsageTable } from "./PartsUsagePage";
import { workOrderDue, workOrderType } from "./workOrderPresentation";

type Action = "assign" | "start" | "complete" | "cancel" | "quarantine";

export function WorkOrderDetailPage() {
  const { orderId = "" } = useParams();
  const orderQuery = useQuery({ queryKey: ["maintenance", "order", orderId], queryFn: () => getWorkOrder(orderId) });
  const [action, setAction] = useState<Action | null>(null);

  if (orderQuery.isLoading) return <PageLoading>Loading work order</PageLoading>;
  if (!orderQuery.data) return <PageError description={orderQuery.error?.message ?? "Work order unavailable"} onRetry={() => void orderQuery.refetch()} />;

  const order = orderQuery.data;
  const inspection = order.work_type === "INSPECTION";
  const due = workOrderDue(order);
  const open = order.status === "OPEN" || order.status === "IN_PROGRESS";
  return (
    <ContentLayout header={<Header variant="h1" description={`Work order ${order.display_id}`}>
      {order.title}
    </Header>}>
      <SpaceBetween size="l">
        <Container header={<Header variant="h2" actions={inspection
          ? order.status === "OPEN" && <Button onClick={() => setAction("start")}>Start work</Button>
          : open && <SpaceBetween direction="horizontal" size="xs">
          <Button onClick={() => setAction("assign")}>Assign</Button>
          {order.status === "OPEN" && <Button onClick={() => setAction("start")}>Start work</Button>}
          <Button onClick={() => setAction("quarantine")}>Red-tag equipment</Button>
          {!order.plan_id && <Button onClick={() => setAction("cancel")}>Cancel order</Button>}
          <Button variant="primary" onClick={() => setAction("complete")}>Complete work order</Button>
        </SpaceBetween>}>Work details</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <FormField label="Equipment">
              <RouterLink to={`/assets/${order.asset_id}${order.component_id ? "?component=" + order.component_id : ""}`}>{order.asset_name}</RouterLink>
              {order.component_name && <div>{order.component_name}</div>}
            </FormField>
            <FormField label="Status"><StatusIndicator type={order.status === "COMPLETED" ? "success" : "info"}>{humanizeEnum(order.status)}</StatusIndicator></FormField>
            <FormField label="Type">{workOrderType(order)}</FormField>
            {!inspection && <FormField label="Technician">{order.assignee_name || "Unassigned"}</FormField>}
            {inspection && order.certificate_id && order.component_id && <FormField label="Certificate">
              <RouterLink to={`/assets/${order.asset_id}/components/${order.component_id}/certificates/${order.certificate_id}`}>
                Open certificate
              </RouterLink>
            </FormField>}
            <FormField label="Raised">{formatDateTime(order.created_at)}</FormField>
            {due && <FormField label="Due">{due}</FormField>}
            {order.description && <FormField label="Fault or work required">{order.description}</FormField>}
            {order.closed_at && <FormField label="Closed">{formatDateTime(order.closed_at)}</FormField>}
            {order.completion_notes && <FormField label="Work performed / closure notes">{order.completion_notes}</FormField>}
          </ColumnLayout>
        </Container>
        {!inspection && <PartsUsageTable orderId={orderId} editable={open} />}
      </SpaceBetween>
      {action && <OrderAction key={action} order={order} action={action} close={() => setAction(null)} />}
    </ContentLayout>
  );
}

const labels: Record<Action, string> = {
  assign: "Assign technician", start: "Start work", complete: "Complete work order",
  cancel: "Cancel work order", quarantine: "Red-tag equipment",
};

function OrderAction({ order, action, close }: { order: WorkOrderDetail; action: Action; close: () => void }) {
  const [notes, setNotes] = useState("");
  const [assignee, setAssignee] = useState<SelectProps.Option | null>(
    order.assignee_id ? { value: order.assignee_id, label: order.assignee_name } : null,
  );
  const [returned, setReturned] = useState<Record<string, string>>({});
  const usage = useQuery({
    queryKey: ["maintenance", "cancel-usage", order.work_order_id],
    enabled: action === "cancel",
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const rows: PartUsage[] = [];
      for (let page = 1; ; page++) {
        const result = await listPartUsage({ work_order_id: order.work_order_id, page });
        rows.push(...result.data);
        if (page >= result.meta.total_pages) return rows.filter(row => row.quantity > 0);
      }
    },
  });
  const returns = usage.data?.map(({ usage_id, version }) => ({
    usage_id, version, quantity: Number(returned[usage_id] || 0),
  }));
  const invalidReturns = action === "cancel" && (!usage.data || usage.data.some(row => {
    const value = returned[row.usage_id] || "0";
    return !/^\d+$/.test(value) || Number(value) > row.quantity;
  }));
  const needsNotes = action === "complete" || action === "cancel" || action === "quarantine";
  const notesLabel = action === "quarantine" ? "Quarantine reason" : action === "cancel" ? "Cancellation reason" : "Work performed";
  const submit = () => action === "quarantine"
    ? maintenanceWrite("quarantine", { asset_id: order.asset_id, component_id: order.component_id, work_order_id: order.work_order_id, reason: notes })
    : maintenanceWrite(`work-orders/${order.work_order_id}/${action}`, { notes, returns, assignee_id: assignee?.value ?? null });

  return <Dialog title={labels[action]} save={action === "cancel" ? "Confirm cancellation" : labels[action]}
    close={close} disabled={invalidReturns || (needsNotes && !notes.trim())} submit={submit}>
    {action === "cancel" && usage.isPending && <StatusIndicator type="loading">Checking issued parts</StatusIndicator>}
    {action === "cancel" && usage.isError && <StatusIndicator type="error">Could not load issued parts. Reopen to try again.</StatusIndicator>}
    {action === "cancel" && usage.data?.map(row => (
      <FormField key={row.usage_id} label={`Returned · ${row.part_number} · ${row.part_name} · ${row.store_name}`}
        constraintText={`Physically returned quantity (0 to ${row.quantity}). Leave at zero for parts used or kept.`}>
        <Input type="number" value={returned[row.usage_id] ?? "0"}
          onChange={({ detail }) => setReturned(current => ({ ...current, [row.usage_id]: detail.value }))} />
      </FormField>
    ))}
    {action === "assign" && <FormField label="Technician">
      <PagedSelect label="Technician" allLabel="Unassigned" selected={assignee} queryKey={["maintenance", "technicians"]}
        load={(page, search) => listTechnicians({ page, search })}
        getOption={(tech) => ({ value: tech.user_id, label: `${tech.first_name} ${tech.last_name}`.trim() || tech.email, description: tech.email })}
        onSelect={setAssignee} />
    </FormField>}
    {needsNotes && <FormField label={notesLabel}><Textarea ariaLabel={notesLabel} value={notes} onChange={({ detail }) => setNotes(detail.value)} /></FormField>}
    {action === "start" && <p>Mark this work order as in progress.</p>}
  </Dialog>;
}
