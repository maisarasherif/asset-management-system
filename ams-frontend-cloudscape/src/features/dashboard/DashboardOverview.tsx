import { Box, Container, Header, PieChart, SpaceBetween, StatusIndicator } from "@cloudscape-design/components";
import { useMemo, type ReactNode } from "react";
import type { AssetCertificateSummary } from "../../lib/api/ams";
import type { Asset } from "../../types/ams";
import { DashboardOperatingHours } from "./DashboardOperatingHours";
import { DashboardWorkOrders } from "./DashboardWorkOrders";

function certificateCount(count: number) {
  return `${count.toLocaleString()} ${count === 1 ? "certificate" : "certificates"}`;
}

function CertificateStatus({ summary }: { summary: AssetCertificateSummary }) {
  const statuses = useMemo(() => [
    { title: "Valid", value: summary.valid, color: "#037f5f", type: "success" },
    { title: "Expiring soon", value: summary.expiring_soon, color: "#b76916", type: "warning" },
    { title: "Expired", value: summary.expired, color: "#ce3f31", type: "error" },
  ] as const, [summary.valid, summary.expiring_soon, summary.expired]);
  const total = summary.valid + summary.expiring_soon + summary.expired;
  return (
    <Container header={<Header variant="h2">Certificate status</Header>}>
      {total === 0 ? (
        <Box color="text-body-secondary" textAlign="center" padding="l">No certificates with a validity status</Box>
      ) : (
        <SpaceBetween size="s">
          <div className="overview-certificate-pie">
            <PieChart
              key={`${summary.valid}:${summary.expiring_soon}:${summary.expired}`}
              ariaLabel="Certificate status"
              data={statuses.filter(({ value }) => value > 0)}
              hideFilter
              hideLegend
              size="small"
              fitHeight
              segmentDescription={({ value }) => certificateCount(value)}
              i18nStrings={{ detailsValue: "Count", detailsPercentage: "Percentage" }}
            />
          </div>
          <ul className="overview-certificate-legend" aria-label="Certificate status legend">
            {statuses.map(({ title, type }) => (
              <li key={title}><StatusIndicator type={type}>{title}</StatusIndicator></li>
            ))}
          </ul>
        </SpaceBetween>
      )}
    </Container>
  );
}

export function DashboardOverview({ asset, summary, certificateQueue }: {
  asset: Asset;
  summary: AssetCertificateSummary;
  certificateQueue: ReactNode;
}) {
  return (
    <div className="ams-overview-grid">
      <div className="ams-overview-grid__status"><CertificateStatus summary={summary} /></div>
      <div className="ams-overview-grid__hours"><DashboardOperatingHours asset={asset} /></div>
      <div className="ams-overview-grid__orders"><DashboardWorkOrders assetId={asset.asset_id} /></div>
      <div className="ams-overview-grid__queue">{certificateQueue}</div>
    </div>
  );
}
