import { Alert, Box, Button, ColumnLayout, Container, Header, SpaceBetween, StatusIndicator } from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { RouterLink } from "../../components/shared/RouterLink";
import { listCertificatesWithContext } from "../../lib/api/ams";
import { listPlans } from "../../lib/api/maintenance";
import type { Asset, CertificateWithContext } from "../../types/ams";
import type { RoutinePlan } from "../../types/maintenance";
import { formatDate } from "../../utils/format";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";

export function EquipmentShowcaseDetails({ asset }: { asset: Asset }) {
  const navigate = useNavigate();
  const workspace = "/assets/" + asset.asset_id;
  const certificate = useQuery({
    queryKey: ["certificates", "showcase", asset.asset_id],
    queryFn: () => listCertificatesWithContext(1, 1, { asset_id: asset.asset_id }),
  });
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
  const nextCertificate = certificate.data?.data?.[0];
  const servicePlans = new Map<string, RoutinePlan>();
  if (plans.data?.byHours) servicePlans.set(plans.data.byHours.plan_id, plans.data.byHours);
  if (plans.data?.byDate) servicePlans.set(plans.data.byDate.plan_id, plans.data.byDate);

  return <Container header={<Header variant="h2"
    description={<SpaceBetween size="xs" direction="horizontal">
      <span translate="no">{asset.display_id}</span>
      <Availability quarantined={asset.quarantined} status={asset.status} />
    </SpaceBetween>}
    actions={<Button variant="primary" href={workspace} onFollow={(event) => {
      event.preventDefault();
      navigate(workspace);
    }}>Open workspace</Button>}>
    {asset.name}
  </Header>}>
    <SpaceBetween size="m">
      <ColumnLayout columns={3} variant="text-grid">
        <div><Box variant="awsui-key-label">Location</Box>{asset.location || "Not set"}</div>
        <div><Box variant="awsui-key-label">Assigned project</Box>{asset.assigned_project || "Unassigned"}</div>
        <div><Box variant="awsui-key-label">Operating hours</Box>{asset.working_hours.toLocaleString()} h</div>
      </ColumnLayout>

      <div className="equipment-showcase__insight">
        <Box fontWeight="bold">Certificate</Box>
        {certificate.isPending && <StatusIndicator type="loading">Loading certificate deadline</StatusIndicator>}
        {certificate.isError && <Alert type="error" action={<Button onClick={() => void certificate.refetch()}>Retry certificate</Button>}>
          The certificate deadline could not be loaded.
        </Alert>}
        {certificate.isSuccess && (!nextCertificate ? <Box color="text-body-secondary">No certificates recorded</Box> :
          <div className="equipment-showcase__insight-content">
            <div>
              <CertificateDeadline certificate={nextCertificate} />
              <Box>{nextCertificate.certificate_name}{nextCertificate.expiry_date ? " · " + formatDate(nextCertificate.expiry_date) : ""}</Box>
            </div>
            <RouterLink to={workspace + "/components/" + nextCertificate.component_id + "/certificates/" + nextCertificate.certificate_id}>
              View certificate
            </RouterLink>
          </div>)}
      </div>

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
                {plan.next_due_date && formatDate(plan.next_due_date)}
              </li>)}
            </ul>
            <RouterLink to={"/maintenance/plans?asset_id=" + asset.asset_id}>View routine plans</RouterLink>
          </div>)}
      </div>
    </SpaceBetween>
  </Container>;
}

function CertificateDeadline({ certificate }: { certificate: CertificateWithContext }) {
  if (certificate.status === "EXPIRED") return <StatusIndicator type="error">Certificate overdue</StatusIndicator>;
  if (certificate.status === "EXPIRING_SOON") return <StatusIndicator type="warning">Certificate due soon</StatusIndicator>;
  if (!certificate.expiry_date) return <StatusIndicator type="pending">Expiry date not set</StatusIndicator>;
  return <StatusIndicator type="success">Next certificate expiry</StatusIndicator>;
}
