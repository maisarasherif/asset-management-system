import { Alert, Box, Button, ColumnLayout, Container, ExpandableSection, FormField, Header, Modal, Pagination, Select, SpaceBetween, StatusIndicator, Table } from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import { CertificateFormPage } from "./CertificateFormPage";
import { CertificateDetailPage } from "./CertificateDetailPage";
import { ComponentFormPage } from "./ComponentFormPage";
import { EquipmentSerials } from "./EquipmentSerials";
import { RouterLink } from "../../components/shared/RouterLink";
import { getCertificateDownloadUrl, listAllComponentsByAsset, listCertificatesWithContext } from "../../lib/api/ams";
import { listPlans } from "../../lib/api/maintenance";
import type { Asset, CertificateWithContext } from "../../types/ams";
import type { RoutinePlan } from "../../types/maintenance";
import { certificateStatusType } from "../../utils/status";
import { formatCalendarDate, humanizeEnum, formatProjectAssignment } from "../../utils/format";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";

type Editor =
  | { kind: "component"; componentId?: string }
  | { kind: "add"; componentId: string }
  | { kind: "edit" | "renew" | "view"; certificate: CertificateWithContext };

export function EquipmentShowcaseDetails({ asset, onEdit }: { asset: Asset; onEdit: () => void }) {
  const { isAdmin } = useAuth();
  const { error } = useFlashbar();
  const cache = useQueryClient();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [page, setPage] = useState(1);
  const assetId = asset.asset_id;
  const complex = asset.asset_kind === "COMPONENTIZED";
  const components = useQuery({
    queryKey: ["components", assetId, "showcase"],
    queryFn: () => listAllComponentsByAsset(assetId, { component_kind: "NORMAL", sort: "CATALOG" }),
    enabled: complex,
  });
  const certificates = useQuery({
    queryKey: ["certificates", "showcase", assetId, page],
    queryFn: () => listCertificatesWithContext(page, 10, { asset_id: assetId, include_archived: "true" }),
  });
  const download = useMutation({
    mutationFn: getCertificateDownloadUrl,
    onSuccess: ({ url }) => window.open(url, "_blank", "noopener,noreferrer"),
    onError: (cause: Error) => error("View failed", cause.message),
  });
  function close() {
    if (editor?.kind === "add") setPage(1);
    setEditor(null);
    void cache.invalidateQueries({ queryKey: ["assets", "equipment-showcase-overview"] });
    void cache.invalidateQueries({ queryKey: ["certificates", "showcase", assetId] });
  }
  const targets = [
    { label: asset.name, value: asset.equipment_component_id ?? "" },
    ...(components.data ?? []).map(part => ({ label: part.name + " · " + part.display_id, value: part.component_id })),
  ];
  const plans = useQuery({
    queryKey: ["maintenance", "showcase", asset.asset_id],
    queryFn: async () => {
      const filters = { asset_id: asset.asset_id, active_only: "true", limit: 1 };
      const [hourPlans, datePlans] = await Promise.all([
        listPlans({ ...filters, order_by: "next_due_hours" }),
        listPlans({ ...filters, order_by: "next_due_date" }),
      ]);
      const byHours = hourPlans.data?.[0];
      const byDate = datePlans.data?.[0];
      return {
        byHours: byHours?.next_due_hours == null ? undefined : byHours,
        byDate: byDate?.next_due_date ? byDate : undefined,
      };
    },
  });
  const servicePlans = new Map<string, RoutinePlan>();
  if (plans.data?.byHours) servicePlans.set(plans.data.byHours.plan_id, plans.data.byHours);
  if (plans.data?.byDate) servicePlans.set(plans.data.byDate.plan_id, plans.data.byDate);

  return <Container header={<Header variant="h2"
    description={<SpaceBetween size="xs" direction="horizontal">
      <span translate="no">{asset.display_id}</span>
      <Availability quarantined={asset.quarantined} status={asset.status} />
    </SpaceBetween>}
    actions={isAdmin && <Button onClick={onEdit}>Edit equipment</Button>}>
    {asset.name}
  </Header>}>
    <SpaceBetween size="m">
      <EquipmentSerials serials={asset.serial_numbers} />
      <ColumnLayout columns={5} variant="text-grid">
        <div><Box variant="awsui-key-label">Manufacturer</Box>{asset.manufacturer || "Not set"}</div>
        <div><Box variant="awsui-key-label">Model</Box>{asset.model || "Not set"}</div>
        <div><Box variant="awsui-key-label">Location</Box>{asset.location || "Not set"}</div>
        <div><Box variant="awsui-key-label">Assigned project</Box>{formatProjectAssignment(asset) || "Unassigned"}</div>
        <div><Box variant="awsui-key-label">Operating hours</Box>{asset.working_hours.toLocaleString()} h</div>
      </ColumnLayout>

      {complex && <ExpandableSection headerText={"Components (" + (components.data?.length ?? 0) + ")"}>
        {components.isError && <Alert type="error" action={<Button onClick={() => void components.refetch()}>Retry</Button>}>Could not load components.</Alert>}
        <Table variant="embedded" wrapLines trackBy="component_id" items={components.data ?? []}
          loading={components.isPending} empty="No components added"
          header={isAdmin && <Header actions={<Button onClick={() => setEditor({ kind: "component" })}>Add component</Button>}>Equipment components</Header>}
          columnDefinitions={[
            { id: "name", header: "Component", cell: part => part.name + " · " + part.display_id },
            { id: "serial", header: "Serial number", cell: part => part.serial_number || "Not set" },
            { id: "model", header: "Model", cell: part => part.model || "Not set" },
            { id: "actions", header: "Actions", cell: part => isAdmin && <SpaceBetween direction="horizontal" size="xs">
              <Button variant="inline-link" onClick={() => setEditor({ kind: "component", componentId: part.component_id })}>Edit component</Button>
              <Button variant="inline-link" onClick={() => setEditor({ kind: "add", componentId: part.component_id })}>Add certificate</Button>
            </SpaceBetween> },
          ]} />
      </ExpandableSection>}

      {certificates.isError && <Alert type="error" action={<Button onClick={() => void certificates.refetch()}>Retry</Button>}>Could not load certificates.</Alert>}
      <Table variant="embedded" wrapLines trackBy="certificate_id" items={certificates.data?.data ?? []}
        loading={certificates.isPending} empty="No certificates recorded"
        header={<Header variant="h3" counter={"(" + (certificates.data?.meta.total ?? 0) + ")"}
          actions={isAdmin && asset.equipment_component_id && <Button variant="primary" iconName="add-plus"
            onClick={() => setEditor({ kind: "add", componentId: asset.equipment_component_id! })}>Add certificate</Button>}>
          Certificates
        </Header>}
        pagination={(certificates.data?.meta.total_pages ?? 0) > 1 && <Pagination currentPageIndex={page}
          pagesCount={certificates.data!.meta.total_pages} onChange={({ detail }) => setPage(detail.currentPageIndex)} />}
        columnDefinitions={[
          { id: "name", header: "Certificate", cell: certificate =>
            <div className={certificate.archived_at ? "archived-certificate-name" : undefined}>
              <Button variant="inline-link" onClick={() => setEditor({ kind: "view", certificate })}>{certificate.certificate_name}</Button>
            </div> },
          { id: "target", header: "Applies to", cell: certificate => certificate.component_name },
          { id: "status", header: "Validity", cell: certificate =>
            certificate.archived_at ? <StatusIndicator type="stopped">Archived</StatusIndicator> :
              <StatusIndicator type={certificateStatusType(certificate.status)}>{humanizeEnum(certificate.status)}</StatusIndicator> },
          { id: "expiry", header: "Expiry", cell: certificate => formatCalendarDate(certificate.expiry_date) },
          { id: "actions", header: "Actions", minWidth: 195, cell: certificate =>
            <SpaceBetween direction="horizontal" size="s">
              <Button variant="inline-link" disabled={!certificate.certificate_file}
                onClick={() => download.mutate(certificate.certificate_id)}>View file</Button>
              {isAdmin && !certificate.archived_at && <Button variant="inline-link" onClick={() => setEditor({ kind: "edit", certificate })}>Edit</Button>}
              {isAdmin && !certificate.archived_at && <Button variant="inline-link" onClick={() => setEditor({ kind: "renew", certificate })}>Renew</Button>}
            </SpaceBetween> },
        ]} />
      {editor && <Modal visible size="max" onDismiss={close}
        header={editor.kind === "renew" ? "Renew certificate" : editor.kind === "add" ? "Add certificate" : asset.name}>
        {editor.kind === "component" && <ComponentFormPage inline={{ assetId, componentId: editor.componentId, close }} />}
        {editor.kind === "add" && <SpaceBetween size="m">
          {complex && <FormField label="Applies to">
            <Select options={targets} selectedOption={targets.find(target => target.value === editor.componentId) ?? null}
              filteringType="auto" onChange={({ detail }) => setEditor({ kind: "add", componentId: detail.selectedOption.value! })} />
          </FormField>}
          <CertificateFormPage inline={{ assetId, componentId: editor.componentId, close }} />
        </SpaceBetween>}
        {editor.kind === "edit" && <CertificateFormPage inline={{ assetId, componentId: editor.certificate.component_id,
          certificateId: editor.certificate.certificate_id, close }} />}
        {(editor.kind === "view" || editor.kind === "renew") && <CertificateDetailPage inline={{ assetId,
          componentId: editor.certificate.component_id, certificateId: editor.certificate.certificate_id }} />}
      </Modal>}
      <div className="equipment-showcase__insight">
        <Box fontWeight="bold">Next routine service</Box>
        {plans.isPending && <StatusIndicator type="loading">Loading routine service</StatusIndicator>}
        {plans.isError && <Alert type="error" action={<Button onClick={() => void plans.refetch()}>Retry routine service</Button>}>
          Routine service could not be loaded.
        </Alert>}
        {plans.isSuccess && (servicePlans.size === 0 ? <Box color="text-body-secondary">No routine service scheduled</Box> :
          <div className="equipment-showcase__insight-content">
            <ul className="equipment-showcase__plan-list">
              {[...servicePlans.values()].map((plan) => <li key={plan.plan_id}>
                <strong>{plan.title}</strong>{" · "}
                {plan.next_due_hours != null && <>{plan.next_due_hours.toLocaleString()} h ({asset.working_hours < plan.next_due_hours
                  ? (plan.next_due_hours - asset.working_hours).toLocaleString() + " h remaining" : "threshold reached"})</>}
                {plan.next_due_hours != null && plan.next_due_date ? " or " : ""}
                {plan.next_due_date && formatCalendarDate(plan.next_due_date)}
              </li>)}
            </ul>
            <RouterLink to={"/maintenance/plans?asset_id=" + asset.asset_id}>View routine plans</RouterLink>
          </div>)}
      </div>
    </SpaceBetween>
  </Container>;
}
