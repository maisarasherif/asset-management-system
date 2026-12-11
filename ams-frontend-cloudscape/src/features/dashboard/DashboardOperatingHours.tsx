import { BarChart, Box, Button, Container, Header, SpaceBetween, type BarChartProps } from "@cloudscape-design/components";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listPlans } from "../../lib/api/maintenance";
import type { Asset } from "../../types/ams";
import { MeterDialog } from "../maintenance/EquipmentMaintenanceSummary";
import { workOrderDue } from "../maintenance/workOrderPresentation";

const meterCategory = "Meter reading";

function formatHours(value: number) {
  return `${value.toLocaleString()} h`;
}

export function DashboardOperatingHours({ asset }: { asset: Asset }) {
  const [editing, setEditing] = useState(false);
  const query = { asset_id: asset.asset_id, active_only: "true", limit: 1 };
  const hourPlans = useQuery({
    queryKey: ["maintenance", "dashboard-next-service", asset.asset_id, "hours"],
    queryFn: () => listPlans({ ...query, order_by: "next_due_hours" }),
  });
  const datePlans = useQuery({
    queryKey: ["maintenance", "dashboard-next-service", asset.asset_id, "date"],
    queryFn: () => listPlans({ ...query, order_by: "next_due_date" }),
  });
  const hours = asset.working_hours;
  const nextService = hourPlans.data?.data[0];
  const nextDate = datePlans.data?.data[0];
  const dueHours = nextService?.next_due_hours;
  const series: Array<BarChartProps<string>["series"][number]> = [
    { type: "bar", title: "Current reading", color: "#ce3f31", data: [{ x: meterCategory, y: hours }], valueFormatter: formatHours },
  ];

  if (dueHours != null) {
    const nextServiceSeries = { title: "Next service", color: "#0972d3" };
    if (hours < dueHours) {
      // The stack reaches the service threshold. The popup reports the absolute threshold.
      series.push({
        ...nextServiceSeries,
        type: "bar",
        data: [{ x: meterCategory, y: dueHours - hours }],
        valueFormatter: () => formatHours(dueHours),
      });
    } else {
      series.push({ ...nextServiceSeries, type: "threshold", y: dueHours, valueFormatter: formatHours });
    }
  }

  return (
    <Container header={<Header variant="h2">Operating hours</Header>}>
      <SpaceBetween size="s">
        <BarChart
          className="overview-operating-hours-chart"
          ariaLabel="Operating hours"
          ariaDescription="Current meter reading compared with the next hour-based service threshold."
          series={series}
          stackedBars
          xScaleType="categorical"
          xDomain={[meterCategory]}
          yDomain={[0, Math.max(hours, dueHours ?? 0, 1)]}
          yTitle="Hours"
          yTickFormatter={(value) => value.toLocaleString()}
          height={220}
          hideFilter
          i18nStrings={{ legendAriaLabel: "Operating hours legend" }}
          detailPopoverFooter={nextService && dueHours != null ? () => (
            <Box color="text-body-secondary">
              {nextService.title}{" · "}{hours < dueHours ? `${formatHours(dueHours - hours)} remaining` : "Threshold reached"}
            </Box>
          ) : undefined}
        />
        {hourPlans.isPending && <Box color="text-body-secondary">Loading hour-based service threshold</Box>}
        {hourPlans.isError && <Button variant="inline-link" onClick={() => void hourPlans.refetch()}>Retry loading hour-based service threshold</Button>}
        {hourPlans.isSuccess && dueHours == null && <Box color="text-body-secondary">No hour-based service threshold</Box>}
        {nextDate?.next_due_date && (
          <Box color="text-body-secondary">{nextDate.title} due on {workOrderDue({ due_hours: null, due_date: nextDate.next_due_date })}</Box>
        )}
        {datePlans.isError && <Button variant="inline-link" onClick={() => void datePlans.refetch()}>Retry loading calendar service</Button>}
        {asset.working_hours_note && <Box color="text-body-secondary">{asset.working_hours_note}</Box>}
        <Button variant="inline-link" onClick={() => setEditing(true)}>Update working hours</Button>
      </SpaceBetween>
      {editing && <MeterDialog asset={asset} close={() => setEditing(false)} />}
    </Container>
  );
}
