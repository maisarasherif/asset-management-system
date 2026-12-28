import { AssetCategoryFilter, AssetComponentFilter } from "../../components/shared/AssetComponentFilters";
import { CertificateListFilters } from "../../components/shared/CertificateListFilters";
import { ListPagination } from "../../components/shared/ListFilters";
import { useListControls } from "../../components/shared/useListControls";
import {
  Box,
  BreadcrumbGroup,
  Cards,
  Button,
  ButtonDropdown,
  Container,
  ContentLayout,
  Header,
  SpaceBetween,
  StatusIndicator,
  Table,
  type TableProps,
} from "@cloudscape-design/components";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { PageEmpty, PageError, PageLoading } from "../../components/shared/PageStates";
import { RouterLink } from "../../components/shared/RouterLink";
import { TableCellText } from "../../components/shared/TableCells";
import {
  getAssetComponentCertificateSheet,
  getAsset,
  getAssetShowcaseTypeId,
  getAssetCertificateSummary,
  listAssets,
  listCertificatesWithContext,
} from "../../lib/api/ams";
import { listQuarantine } from "../../lib/api/maintenance";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import type { Asset, CertificateWithContext } from "../../types/ams";
import { formatCalendarDate, humanizeEnum, formatProjectAssignment } from "../../utils/format";
import { certificateStatusType } from "../../utils/status";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";
import { DashboardOverview } from "./DashboardOverview";
import "./dashboard.css";

function filenameSegment(value: string | null | undefined) {
  return (value || "asset")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "asset";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

const compactQuery = window.matchMedia("(max-width: 700px)");
function subscribeToCompact(onChange: () => void) {
  compactQuery.addEventListener("change", onChange);
  return () => compactQuery.removeEventListener("change", onChange);
}

function CurrentAsset({ asset }: { asset: Asset }) {
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const photo = asset.photo && asset.photo !== failedPhoto ? asset.photo : null;
  const quarantine = useQuery({
    queryKey: ["maintenance", "dashboard-asset-quarantine", asset.asset_id],
    queryFn: () => listQuarantine({ asset_id: asset.asset_id, whole_asset_only: "true", limit: 1 }),
    enabled: Boolean(asset.quarantined),
  });
  const quarantineReason = quarantine.data?.data[0]?.reason;
  return (
    <Container disableContentPaddings>
      <div className={photo ? "dashboard-asset dashboard-asset--with-photo" : "dashboard-asset"}>
        {photo && (
          <div className="dashboard-asset__media">
            <img
              alt={`Photo of ${asset.name}`}
              src={photo}
              width="480"
              height="192"
              fetchPriority="high"
              onError={() => setFailedPhoto(photo)}
            />
          </div>
        )}
        <div className="dashboard-asset__context">
          <h2>{asset.name}</h2>
          <span className="dashboard-asset__id" translate="no">{asset.display_id}</span>
          <Availability quarantined={asset.quarantined} status={asset.status} />
          {asset.quarantined && (
            quarantine.isPending ? <Box color="text-body-secondary">Loading quarantine reason</Box> :
            quarantine.isError ? (
              <Button variant="inline-link" onClick={() => void quarantine.refetch()}>Retry loading quarantine reason</Button>
            ) : quarantineReason && <Box>{quarantineReason}</Box>
          )}
          {(asset.location || asset.assigned_project) && (
            <ul className="dashboard-asset__location">
              {asset.location && <li>{asset.location}</li>}
              {asset.assigned_project && <li>{formatProjectAssignment(asset)}</li>}
            </ul>
          )}
          {asset.description && <Box color="text-body-secondary">{asset.description}</Box>}
        </div>
      </div>
    </Container>
  );
}

const certificateName = (item: CertificateWithContext) => (
  <RouterLink to={`/assets/${item.asset_id}/components/${item.component_id}/certificates/${item.certificate_id}`}>
    {item.certificate_name}
  </RouterLink>
);
const certificateStatus = (item: CertificateWithContext) => (
  <StatusIndicator type={certificateStatusType(item.status)}>{humanizeEnum(item.status)}</StatusIndicator>
);
const certificateExpiry = (item: CertificateWithContext) => formatCalendarDate(item.expiry_date);
const certificateColumns: TableProps<CertificateWithContext>["columnDefinitions"] = [
  { id: "name", header: "Certificate", width: "50%", isRowHeader: true, cell: (item) => (
    <TableCellText title={item.certificate_name}>
      {certificateName(item)}
      <Box color="text-body-secondary" fontSize="body-s">{item.component_name}</Box>
    </TableCellText>
  ) },
  { id: "status", header: "Status", width: "26%", cell: certificateStatus },
  { id: "expiry", header: "Expiry", width: "24%", cell: certificateExpiry },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const { isAdmin, selectedAssetId, setSelectedAssetId } = useAuth();

  const assetsQuery = useQuery({
    queryKey: ["assets", "first"],
    queryFn: () => listAssets(1, 1),
  });

  useEffect(() => {
    if (!selectedAssetId && assetsQuery.data && assetsQuery.data.data.length > 0) {
      setSelectedAssetId(assetsQuery.data.data[0].asset_id);
    }
  }, [assetsQuery.data, selectedAssetId, setSelectedAssetId]);

  const activeAssetId = selectedAssetId ?? assetsQuery.data?.data[0]?.asset_id ?? null;

  if (assetsQuery.isLoading) {
    return <PageLoading>Loading the selected asset dashboard…</PageLoading>;
  }

  if (assetsQuery.isError) {
    return (
      <PageError
        description="The app could not load the asset roster for the dashboard."
        onRetry={() => void assetsQuery.refetch()}
      />
    );
  }

  if (!activeAssetId || !assetsQuery.data?.data.length) {
    return (
      <PageEmpty
        action={isAdmin ? <Button onClick={() => navigate("/assets/new")}>Create diving system</Button> : undefined}
        description="Add an asset first so the dashboard has a selected asset to summarize."
        title="No assets available"
      />
    );
  }

  // Keep all panel and filter state tied to this asset, even when both assets are already cached.
  return <AssetDashboard key={activeAssetId} activeAssetId={activeAssetId} isAdmin={isAdmin} />;
}

function AssetDashboard({ activeAssetId, isAdmin }: { activeAssetId: string; isAdmin: boolean }) {
  const navigate = useNavigate();
  const { error } = useFlashbar();

  const dashboardQuery = useQuery({
    queryKey: ["dashboard", activeAssetId],
    queryFn: async () => {
      const [asset, summary] = await Promise.all([
        getAsset(activeAssetId),
        getAssetCertificateSummary(activeAssetId),
      ]);
      return { asset, summary };
    },
  });
  const dashboardAsset = dashboardQuery.data?.asset;
  const needsShowcaseType = dashboardAsset?.register_scope === "SHOWCASE" &&
    dashboardAsset.asset_kind === "SINGLE_EQUIPMENT";
  const showcaseTypeQuery = useQuery({
    queryKey: ["asset", activeAssetId, "showcase-type"],
    queryFn: () => getAssetShowcaseTypeId(dashboardAsset!),
    enabled: needsShowcaseType,
  });

  const certificateControls = useListControls("certificates", ["status", "test_id", "component_id", "category_id"], 5);
  const certificates = useQuery({
    queryKey: ["certificates", "dashboard", activeAssetId, certificateControls.query],
    queryFn: () => listCertificatesWithContext(certificateControls.page, certificateControls.query.limit,
      { ...certificateControls.query, asset_id: activeAssetId }),
  });

  const compact = useSyncExternalStore(subscribeToCompact, () => compactQuery.matches);

  const trackerMutation = useMutation({
    mutationFn: ({ assetId }: { assetId: string; displayId: string }) => getAssetComponentCertificateSheet(assetId),
    onSuccess: (blob, { assetId, displayId }) => {
      const assetSegment = filenameSegment(displayId || assetId);
      downloadBlob(blob, `asset-${assetSegment}-certification-tracker.pdf`);
    },
    onError: (mutationError: Error) => {
      error("Download failed", mutationError.message);
    },
  });

  if (dashboardQuery.isLoading) {
    return <PageLoading>Loading the selected asset dashboard…</PageLoading>;
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <PageError
        description="The selected asset dashboard could not be loaded."
        onRetry={() => void dashboardQuery.refetch()}
      />
    );
  }

  const { asset, summary } = dashboardQuery.data;
  const showcaseTypeId = needsShowcaseType ? showcaseTypeQuery.data :
    asset.register_scope === "SHOWCASE" ? asset.equipment_type_id : null;
  const assetHref = `/assets/${asset.asset_id}`;
  const editHref = `${assetHref}/edit`;
  const workspaceHref = asset.register_scope === "DIVING_SYSTEMS"
    ? assetHref
    : showcaseTypeId
      ? `/equipment-showcase?${new URLSearchParams({ equipment_type_id: showcaseTypeId, asset: asset.asset_id })}`
      : "/equipment-showcase?view=unclassified";
  const items = certificates.data?.data ?? [];
  const total = certificates.data?.meta.total;
  const queueFilters = (
    <CertificateListFilters controls={certificateControls} compact>
      <AssetComponentFilter assetId={asset.asset_id} controls={certificateControls} />
      <AssetCategoryFilter assetId={asset.asset_id} controls={certificateControls} />
    </CertificateListFilters>
  );
  const queueHeader = (
    <Header variant="h2" counter={total == null ? undefined : `(${total})`}>
      Certificate action queue
    </Header>
  );
  const queueEmpty = (
    <div className="dashboard-queue__empty">
      {certificates.isError ? (
        <>
          <p>Could not load certificates.</p>
          <Button onClick={() => void certificates.refetch()}>Retry</Button>
        </>
      ) : certificateControls.hasCriteria ? (
        <>
          <p>No certificates match your filters.</p>
          <Button onClick={certificateControls.clear}>Clear filters</Button>
        </>
      ) : <p>No certificates recorded for this asset.</p>}
    </div>
  );
  const queueProps = {
    header: queueHeader,
    filter: queueFilters,
    items,
    empty: queueEmpty,
    loading: certificates.isPending,
    loadingText: "Loading certificates…",
    trackBy: "certificate_id",
    pagination: <ListPagination controls={certificateControls} meta={certificates.data?.meta} />,
  };
  const certificateQueue = compact ? (
    <Cards
      {...queueProps}
      cardsPerRow={[{ cards: 1 }, { cards: 2, minWidth: 500 }]}
      cardDefinition={{
        header: certificateName,
        sections: [
          { id: "component", header: "Component", content: (item: CertificateWithContext) => item.component_name },
          { id: "status", header: "Status", content: certificateStatus, width: 50 },
          { id: "expiry", header: "Expiry", content: certificateExpiry, width: 50 },
        ],
      }}
    />
  ) : (
    <Table
      {...queueProps}
      className="dashboard-queue"
      ariaLabels={{ tableLabel: "Certificate action queue" }}
      columnDefinitions={certificateColumns}
      contentDensity="compact"
      wrapLines
    />
  );

  return (
    <div className="porto-dashboard">
      <BreadcrumbGroup
        ariaLabel="Breadcrumbs"
        items={[{ href: "/dashboard", text: "Asset Management" }, { href: "/dashboard", text: "Dashboard" }]}
        onFollow={(event) => { event.preventDefault(); navigate(event.detail.href); }}
      />
      <ContentLayout
        header={
          <Header
            variant="h1"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                {needsShowcaseType && (showcaseTypeQuery.isPending || showcaseTypeQuery.isFetching) ? (
                  <Button loading>Open workspace</Button>
                ) : needsShowcaseType && showcaseTypeQuery.isError ? (
                  <Button onClick={() => void showcaseTypeQuery.refetch()}>Retry workspace</Button>
                ) : (
                  <Button href={workspaceHref} iconName="arrow-right" iconAlign="right"
                    onFollow={(event) => { event.preventDefault(); navigate(workspaceHref); }}>
                    Open workspace
                  </Button>
                )}
                <ButtonDropdown
                  variant="icon"
                  ariaLabel="More asset actions"
                  loading={trackerMutation.isPending}
                  items={[
                    { id: "download-tracker", text: "Download tracker" },
                    ...(asset.datasheet ? [{ id: "datasheet", text: "Open datasheet", href: asset.datasheet,
                      external: true, externalIconAriaLabel: "Opens in a new tab" }] : []),
                    ...(isAdmin ? [{ id: "edit-asset", text: "Edit asset", href: editHref }] : []),
                  ]}
                  onItemClick={({ detail }) => {
                    if (detail.id === "download-tracker") {
                      trackerMutation.mutate({ assetId: asset.asset_id, displayId: asset.display_id });
                    }
                  }}
                  onItemFollow={(event) => {
                    if (event.detail.id === "edit-asset") {
                      event.preventDefault();
                      navigate(editHref);
                    }
                  }}
                />
              </SpaceBetween>
            }
          >
            Asset dashboard
          </Header>
        }
      >
        <SpaceBetween direction="vertical" size="l">
          <CurrentAsset asset={asset} />
          <DashboardOverview asset={asset} summary={summary} certificateQueue={certificateQueue} />
        </SpaceBetween>
      </ContentLayout>
    </div>
  );
}
