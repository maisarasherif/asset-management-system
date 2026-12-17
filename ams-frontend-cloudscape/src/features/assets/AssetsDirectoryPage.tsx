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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PageEmpty, PageError, PageLoading } from "../../components/shared/PageStates";
import { RouterLink } from "../../components/shared/RouterLink";
import { deleteAsset, getAsset, listAssets } from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import type { Asset } from "../../types/ams";
import { formatDate, formatProjectAssignment } from "../../utils/format";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";
import { AssetFormPage } from "./AssetFormPage";

export function AssetsDirectoryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const recordId = searchParams.get("asset_id");
  const queryClient = useQueryClient();
  const { error, success } = useFlashbar();
  const { isAdmin, selectedAssetId, setSelectedAssetId } = useAuth();
  const [editingSystemId, setEditingSystemId] = useState<string | null>(null);
  const [assetPendingDelete, setAssetPendingDelete] = useState<Asset | null>(null);

  const controls = useListControls("", ["status", "project"]);
  const assetsQuery = useQuery({
    queryKey: ["assets", "diving-systems", controls.query],
    queryFn: () => listAssets(controls.page, controls.query.limit, { ...controls.query, scope: "DIVING_SYSTEMS" }),
    enabled: !recordId,
  });

  const recordQuery = useQuery({
    queryKey: ["asset", recordId],
    queryFn: () => getAsset(recordId!),
    enabled: Boolean(recordId),
  });
  const record = recordQuery.data?.register_scope === "DIVING_SYSTEMS" ? recordQuery.data : undefined;
  const assets = recordId ? (record ? [record] : []) : assetsQuery.data?.data ?? [];

  const deleteAssetMutation = useMutation({
    mutationFn: deleteAsset,
    onSuccess: async (_, deletedAssetId) => {
      const deletedAssetName = assetPendingDelete?.name || "The asset";

      if (selectedAssetId === deletedAssetId) {
        setSelectedAssetId(null);
      }

      setAssetPendingDelete(null);
      if (recordId === deletedAssetId) navigate("/assets", { replace: true });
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
              recordId ? (
                <Button onClick={() => navigate("/assets")}>All diving systems</Button>
              ) : isAdmin ? (
                <Button variant="primary" onClick={() => navigate("/assets/new")}>
                  Create diving system
                </Button>
              ) : undefined
            }
            variant="h1"
          >
            {recordId ? "Diving system details" : "Diving Systems"}
          </Header>
        }
      >
        <SpaceBetween direction="vertical" size="l">
          {recordId ? (
            <>
              {recordQuery.isPending && <PageLoading>Loading diving system…</PageLoading>}
              {recordQuery.isError && <PageError description="The diving system could not be loaded." onRetry={() => void recordQuery.refetch()} />}
              {recordQuery.isSuccess && !record && <PageEmpty title="Diving system not found" description="This asset is not in the Diving Systems register." />}
            </>
          ) : (
            <>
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
              {assetsQuery.isPending && <PageLoading>Loading diving systemsâ€¦</PageLoading>}
              {assetsQuery.isError && <PageError description="Diving systems could not be loaded." onRetry={() => void assetsQuery.refetch()} />}
              {assetsQuery.isSuccess && assets.length === 0 && <PageEmpty title="No diving systems found" description="No diving systems match this view." />}
            </>
          )}
          <div className="asset-directory-list">
            {assets.map((asset) => (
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
                        <Box>{formatProjectAssignment(asset) || "No project - warehouse"}</Box>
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

                    <div className="asset-directory-card__meta">
                      <div className="asset-directory-card__meta-item">
                        <Box variant="awsui-key-label">Manufacturer</Box>
                        <Box>{asset.manufacturer || "Not set"}</Box>
                      </div>
                      <div className="asset-directory-card__meta-item">
                        <Box variant="awsui-key-label">Model</Box>
                        <Box>{asset.model || "Not set"}</Box>
                      </div>
                      <div className="asset-directory-card__meta-item">
                        <Box variant="awsui-key-label">Class</Box>
                        <Box>{asset.system_class || "Not set"}</Box>
                      </div>
                    </div>

                    <div>
                      <Box variant="awsui-key-label">Description</Box>
                      <Box color="text-body-secondary">{asset.description?.trim() || "No description provided."}</Box>
                    </div>

                    <div className="asset-directory-card__actions">
                      <Button variant="primary" onClick={() => navigate(`/assets/${asset.asset_id}`)}>
                        Open workspace
                      </Button>
                      {asset.datasheet && <Button href={asset.datasheet} target="_blank" external
                        i18nStrings={{ externalIconAriaLabel: "Opens in a new tab" }}>
                        View datasheet
                      </Button>}
                      {isAdmin ? (
                        <>
                          <Button onClick={() => setEditingSystemId(asset.asset_id)}>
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
            ))}
          </div>
          {!recordId && <ListPagination controls={controls} meta={assetsQuery.data?.meta} />}
        </SpaceBetween>

      </ContentLayout>

      {isAdmin && editingSystemId && <AssetFormPage key={editingSystemId}
        system={{ assetId: editingSystemId, onClose: () => setEditingSystemId(null) }} />}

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
