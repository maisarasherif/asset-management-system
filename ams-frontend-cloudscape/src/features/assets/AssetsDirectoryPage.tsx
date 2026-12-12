import { ListFilters, ListPagination, TextFacet } from "../../components/shared/ListFilters";
import { useListControls } from "../../components/shared/useListControls";
import {
  Box,
  Button,
  Container,
  ContentLayout,
  Header,
  Modal,
  SpaceBetween,
} from "@cloudscape-design/components";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageEmpty, PageError, PageLoading } from "../../components/shared/PageStates";
import { RouterLink } from "../../components/shared/RouterLink";
import { deleteAsset, getAssetCertificateSummary, listAssets } from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import type { Asset } from "../../types/ams";
import { formatDate } from "../../utils/format";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";
import { listPlans } from "../../lib/api/maintenance";

function NextServiceHours({ assetId }: { assetId: string }) {
  const plans = useQuery({
    queryKey: ["maintenance", "dashboard-next-service", assetId, "hours"],
    queryFn: () => listPlans({ asset_id: assetId, active_only: "true", order_by: "next_due_hours", limit: 1 }),
  });
  if (plans.isPending) return <Box>Loading…</Box>;
  if (plans.isError) return <Box>Unavailable</Box>;
  const hours = plans.data.data[0]?.next_due_hours;
  return <Box>{hours == null ? "No hour-based plan" : hours.toLocaleString() + " h"}</Box>;
}

export function AssetsDirectoryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { error, success } = useFlashbar();
  const { isAdmin, selectedAssetId, setSelectedAssetId } = useAuth();
  const [assetPendingDelete, setAssetPendingDelete] = useState<Asset | null>(null);

  const controls = useListControls("", ["status", "project"]);
  const assetsQuery = useQuery({
    queryKey: ["assets", "diving-systems", controls.query],
    queryFn: () => listAssets(controls.page, controls.query.limit, { ...controls.query, scope: "DIVING_SYSTEMS" }),
  });

  const assets = assetsQuery.data?.data ?? [];
  const assetDashboardQueries = useQueries({
    queries: assets.map((asset) => ({
      queryKey: ["asset-certificate-summary", asset.asset_id],
      queryFn: () => getAssetCertificateSummary(asset.asset_id),
      staleTime: 60_000,
    })),
  });

  const deleteAssetMutation = useMutation({
    mutationFn: deleteAsset,
    onSuccess: async (_, deletedAssetId) => {
      const deletedAssetName = assetPendingDelete?.name || "The asset";

      if (selectedAssetId === deletedAssetId) {
        setSelectedAssetId(null);
      }

      setAssetPendingDelete(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.removeQueries({ queryKey: ["asset", deletedAssetId] }),
        queryClient.removeQueries({ queryKey: ["asset-certificate-summary", deletedAssetId] }),
      ]);
      success("Asset deleted", `${deletedAssetName} has been removed.`);
    },
    onError: (mutationError: Error) => {
      error("Asset delete failed", mutationError.message);
    },
  });

  return (
    <>
      <ContentLayout
        header={
          <Header
            actions={
              isAdmin ? (
                <Button variant="primary" onClick={() => navigate("/assets/new")}>
                  Create diving system
                </Button>
              ) : undefined
            }
            variant="h1"
          >
            Diving Systems
          </Header>
        }
      >
        <SpaceBetween direction="vertical" size="l">
          <Header
            counter={`(${assetsQuery.data?.meta.total ?? 0})`}
            variant="h2"
          >
            Systems
          </Header>

          <ListFilters controls={controls} label="Search diving systems" facets={[{ key: "status", label: "Status", options: [
            { value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" },
            { value: "QUARANTINED", label: "Quarantined" },
          ] }]}>
            <TextFacet key={controls.filters.project} label="Project" value={controls.filters.project}
              onApply={(project) => controls.setFilters({ project })} />
          </ListFilters>
          {assetsQuery.isPending && <PageLoading>Loading diving systems…</PageLoading>}
          {assetsQuery.isError && <PageError description="Diving systems could not be loaded." onRetry={() => void assetsQuery.refetch()} />}
          {assetsQuery.isSuccess && assets.length === 0 && <PageEmpty title="No diving systems found" description="No diving systems match this view." />}
          <div className="asset-directory-list">
            {assets.map((asset, index) => {
              const dashboardQuery = assetDashboardQueries[index];
              const summary = dashboardQuery.data;
              const componentCount = summary?.all_components;
              const certificateCount = summary?.certificate_count;
              const urgentCount = summary ? summary.expired + summary.expiring_soon : undefined;

              return (
                <Container key={asset.asset_id}>
                  <div className="asset-directory-card">
                    <div className="asset-directory-card__media">
                      {asset.photo ? (
                        <img
                          alt={`${asset.name} asset`}
                          className="asset-directory-card__image"
                          src={asset.photo}
                        />
                      ) : (
                        <div className="asset-directory-card__placeholder">
                          <Box fontWeight="bold">No photo</Box>
                          <Box color="text-body-secondary">Photo appears here once the asset record has one.</Box>
                        </div>
                      )}
                    </div>

                    <div className="asset-directory-card__content">
                      <div className="asset-directory-card__header">
                        <div>
                          <RouterLink to={`/assets/${asset.asset_id}`}>
                            {asset.name}
                          </RouterLink>
                          <Box color="text-body-secondary">{asset.display_id}</Box>
                          {asset.serial_numbers && <Box color="text-body-secondary">
                            System serial number <span translate="no">{asset.serial_numbers}</span>
                          </Box>}
                        </div>
                        <Availability quarantined={asset.quarantined} status={asset.status} />
                      </div>

                      <div className="asset-directory-card__meta">
                        <div className="asset-directory-card__meta-item">
                          <Box variant="awsui-key-label">Assigned project</Box>
                          <Box>{asset.assigned_project || "No project - warehouse"}</Box>
                        </div>
                        <div className="asset-directory-card__meta-item">
                          <Box variant="awsui-key-label">Location</Box>
                          <Box>{asset.location || "Not set"}</Box>
                        </div>
                        <div className="asset-directory-card__meta-item">
                          <Box variant="awsui-key-label">Updated</Box>
                          <Box>{formatDate(asset.updated_at)}</Box>
                        </div>
                      </div>

                      <div className="asset-directory-card__summary">
                        <div className="asset-directory-card__stat">
                          <Box variant="awsui-key-label">Components</Box>
                          <Box>{componentCount ?? "\u2026"}</Box>
                        </div>
                        <div className="asset-directory-card__stat">
                          <Box variant="awsui-key-label">Certificates</Box>
                          <Box>{certificateCount ?? "\u2026"}</Box>
                        </div>
                        <div className="asset-directory-card__stat">
                          <Box variant="awsui-key-label">Expiring / expired</Box>
                          <Box>{urgentCount ?? "\u2026"}</Box>
                        </div>
                        <div className="asset-directory-card__stat">
                          <Box variant="awsui-key-label">Next service at</Box>
                          <NextServiceHours assetId={asset.asset_id} />
                        </div>
                      </div>

                      <Box color="text-body-secondary">
                        {asset.description || "No asset description is available yet."}
                      </Box>

                      <div className="asset-directory-card__actions">
                        <Button variant="primary" onClick={() => navigate(`/assets/${asset.asset_id}`)}>
                          Open workspace
                        </Button>
                        {isAdmin ? (
                          <>
                            <Button onClick={() => navigate(`/assets/${asset.asset_id}/edit`)}>
                              Edit system
                            </Button>
                            <Button
                              loading={
                                deleteAssetMutation.isPending &&
                                assetPendingDelete?.asset_id === asset.asset_id
                              }
                              onClick={() => setAssetPendingDelete(asset)}
                            >
                              Delete system
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </Container>
              );
            })}
          </div>
          <ListPagination controls={controls} meta={assetsQuery.data?.meta} />
        </SpaceBetween>

      </ContentLayout>

      <Modal
        visible={Boolean(assetPendingDelete)}
        header="Delete system"
        onDismiss={() => setAssetPendingDelete(null)}
        footer={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setAssetPendingDelete(null)}>Cancel</Button>
            <Button
              loading={deleteAssetMutation.isPending}
              variant="primary"
              onClick={() =>
                assetPendingDelete &&
                deleteAssetMutation.mutate(assetPendingDelete.asset_id)
              }
            >
              Delete system
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween direction="vertical" size="s">
          <Box>
            Delete <strong>{assetPendingDelete?.name}</strong> from Diving Systems?
          </Box>
          <Box color="text-body-secondary">
            This removes the asset record and its workspace data.
          </Box>
        </SpaceBetween>
      </Modal>
    </>
  );
}
