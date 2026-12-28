import { Alert, Box, Button, Cards, Container, Header, StatusIndicator, Table, type TableProps } from "@cloudscape-design/components";
import { useMutation } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { CertificateListFilters } from "../../components/shared/CertificateListFilters";
import { ListPagination } from "../../components/shared/ListFilters";
import { RouterLink } from "../../components/shared/RouterLink";
import { TableCellText } from "../../components/shared/TableCells";
import type { ListControls } from "../../components/shared/useListControls";
import { getCertificateDownloadUrl } from "../../lib/api/ams";
import { useFlashbar } from "../../providers/flashbar-context";
import type { Certificate, PaginationMeta, TestType } from "../../types/ams";
import { formatCalendarDate, formatRenewalDuration, humanizeEnum } from "../../utils/format";
import { certificateStatusType } from "../../utils/status";

type AssetWorkspaceCertificatesProps = {
  assetId: string;
  componentId?: string;
  isSingleEquipment: boolean;
  items: Certificate[];
  controls: ListControls;
  meta?: PaginationMeta;
  error: boolean;
  loading: boolean;
  testTypes: Map<string, TestType>;
  onRetry: () => void;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const dubaiCalendar = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Dubai", year: "numeric", month: "numeric", day: "numeric",
});

function certificateTimingLabel(expiry: string) {
  const date = new Date(expiry);
  const dubaiDay = dubaiCalendar.formatToParts(new Date());
  const part = (type: "year" | "month" | "day") => Number(dubaiDay.find((entry) => entry.type === type)?.value);
  const todayStart = Date.UTC(part("year"), part("month") - 1, part("day"));
  const expiryStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const days = (expiryStart - todayStart) / DAY_MS;

  if (days < 0) return `${Math.abs(days)} d overdue`;
  if (days === 0) return "Due today";
  return `${days} d remaining`;
}

export function AssetWorkspaceCertificates({
  assetId, componentId, isSingleEquipment, items, controls, meta, error, loading, testTypes, onRetry,
}: AssetWorkspaceCertificatesProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const { error: showError } = useFlashbar();

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const measure = () => setCompact(element.clientWidth < 520);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const download = useMutation({
    mutationFn: getCertificateDownloadUrl,
    onSuccess: ({ url }) => window.open(url, "_blank", "noopener,noreferrer"),
    onError: (cause: Error) => showError("View failed", cause.message),
  });

  const title = isSingleEquipment ? "Asset certificates" : "Certificates";
  const header = <Header variant="h2" counter={componentId ? `(${meta?.total ?? 0})` : undefined}
    description={componentId && !isSingleEquipment ? "Certificate records for the selected component." : undefined}>
    {title}
  </Header>;

  const nameCell = (item: Certificate) => {
    const testType = testTypes.get(item.test_id);
    const renewal = formatRenewalDuration(testType?.requires_renewal, testType?.validity_duration);
    const renewalLabel = renewal === "No renewal" ? renewal : renewal === "Not set" ? "Renewal not set" : `Renews every ${renewal}`;
    return (
      <TableCellText title={item.certificate_name}>
        <div className={item.archived_at ? "archived-certificate-name" : undefined}>
          <RouterLink to={`/assets/${assetId}/components/${componentId}/certificates/${item.certificate_id}`}>
            {item.certificate_name}
          </RouterLink>
        </div>
        {!item.archived_at && <Box fontSize="body-s" color="text-body-secondary">{renewalLabel}</Box>}
      </TableCellText>
    );
  };
  const validityCell = (item: Certificate) => (
    item.archived_at ? <StatusIndicator type="stopped">Archived</StatusIndicator> :
      <StatusIndicator type={certificateStatusType(item.status)}>{humanizeEnum(item.status)}</StatusIndicator>
  );
  const expiryCell = (item: Certificate) => {
    const date = formatCalendarDate(item.expiry_date);
    return <>
      <Box>{date}</Box>
      {date !== "Not set" && item.expiry_date && !item.archived_at && (
        <Box fontSize="body-s" color={item.status === "EXPIRED" ? "text-status-error" : "text-body-secondary"}>
          {certificateTimingLabel(item.expiry_date)}
        </Box>
      )}
    </>;
  };
  const fileCell = (item: Certificate) => (
    <Button disabled={!item.certificate_file}
      loading={download.isPending && download.variables === item.certificate_id}
      onClick={() => download.mutate(item.certificate_id)}>
      View file
    </Button>
  );

  const columns: TableProps<Certificate>["columnDefinitions"] = [
    { id: "certificate", header: "Certificate", isRowHeader: true, cell: nameCell },
    { id: "validity", header: "Validity", width: "20%", cell: validityCell },
    { id: "expiry", header: "Expiry", width: "23%", cell: expiryCell },
    { id: "file", header: "File", width: 115, cell: fileCell },
  ];
  const collection = {
    header,
    items,
    loading,
    loadingText: "Loading certificates",
    trackBy: "certificate_id",
    filter: <CertificateListFilters controls={controls} filterPopover="Certificate filters" />,
    pagination: <ListPagination controls={controls} meta={meta} />,
    empty: error ? <Alert type="error" action={<Button onClick={onRetry}>Retry</Button>}>Certificate data could not be loaded.</Alert> :
      <Box color="text-body-secondary">{controls.hasCriteria ? "No certificates match these filters." :
        isSingleEquipment ? "No certificates exist for this asset yet." : "No certificates exist for this component yet."}</Box>,
  };

  return (
    <div ref={panel} className="asset-workspace-certificates">
      {!componentId ? (
        <Container header={header}>
          <Box color="text-body-secondary">{isSingleEquipment
            ? "Equipment certificates will appear once the equipment context is loaded."
            : "Select a component to review its certificates."}</Box>
        </Container>
      ) : compact ? (
        <Cards {...collection} cardsPerRow={[{ cards: 1 }]} cardDefinition={{
          header: nameCell,
          sections: [
            { id: "validity", header: "Validity", width: 50, content: validityCell },
            { id: "expiry", header: "Expiry", width: 50, content: expiryCell },
            { id: "file", header: "File", content: fileCell },
          ],
        }} />
      ) : (
        <Table {...collection} ariaLabels={{ tableLabel: title }} columnDefinitions={columns} wrapLines />
      )}
    </div>
  );
}
