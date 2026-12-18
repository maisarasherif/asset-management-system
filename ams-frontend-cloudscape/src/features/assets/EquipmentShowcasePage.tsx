import { Alert, Box, Button, ColumnLayout, Container, ContentLayout, Header, Icon, Input, SpaceBetween, StatusIndicator, Tabs } from "@cloudscape-design/components";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { PageEmpty } from "../../components/shared/PageStates";
import { useAuth } from "../../providers/auth-context";
import { AssetFormPage } from "./AssetFormPage";
import { EquipmentSerials } from "./EquipmentSerials";
import type { Asset } from "../../types/ams";
import { getAsset, getAssetShowcaseTypeId, getEquipmentShowcaseOverview, listAssets, listEquipmentShowcaseTypes } from "../../lib/api/ams";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";
import { EquipmentCarousel } from "./EquipmentCarousel";
import { EquipmentShowcaseDetails } from "./EquipmentShowcaseDetails";
import { UnclassifiedAssets } from "./UnclassifiedAssets";
import "./equipment-showcase.css";

const pageSize = 18;

export function EquipmentShowcasePage() {
  const [params, setParams] = useSearchParams();
  const { isAdmin } = useAuth();
  const [editor, setEditor] = useState<"create" | "edit" | null>(null);
  const search = params.get("search") ?? "";
  const requestedTypeId = params.get("equipment_type_id");
  const selectedId = params.get("asset") ?? "";
  const typesQuery = useQuery({
    queryKey: ["equipment-types", "showcase"],
    queryFn: listEquipmentShowcaseTypes,
    staleTime: 0,
  });
  const types = typesQuery.data ?? [];
  const activeType = types.find((type) => type.equipment_type_id === requestedTypeId) ?? types[0];
  const typeId = activeType?.equipment_type_id;
  const assetFilters = { equipment_type_id: typeId, scope: "SHOWCASE", search };
  const cache = useQueryClient();
  const listKey = ["assets", "equipment-showcase", typeId, search];
  const assetQuery = useInfiniteQuery({
    enabled: Boolean(typeId),
    queryKey: listKey,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => listAssets(pageParam, pageSize, assetFilters),
    getNextPageParam: ({ meta }) => meta.page < meta.total_pages ? meta.page + 1 : undefined,
  });
  const listedAssets = assetQuery.data?.pages.flatMap(({ data }) => data ?? []) ?? [];
  const listedSelection = listedAssets.find((asset) => asset.asset_id === selectedId);
  const selectedAssetQuery = useQuery({
    queryKey: ["assets", "showcase-linked-asset", selectedId],
    queryFn: async () => {
      const asset = await getAsset(selectedId);
      return { asset, showcaseTypeId: await getAssetShowcaseTypeId(asset) };
    },
    enabled: Boolean(typeId && typeId === requestedTypeId && selectedId && !listedSelection),
  });
  const linkedAsset = selectedAssetQuery.data;
  const selected = listedSelection ?? (
    linkedAsset && linkedAsset.showcaseTypeId === typeId ? linkedAsset.asset : undefined
  );
  const assets = selected && !listedSelection ? [selected, ...listedAssets] : listedAssets;
  const unclassified = params.get("unclassified") === "true" || params.get("view") === "unclassified";
  function setUnclassifiedOpen(open: boolean) {
    const next = new URLSearchParams(params);
    if (open) next.set("unclassified", "true");
    else {
      next.delete("unclassified");
      if (next.get("view") === "unclassified") next.delete("view");
    }
    setParams(next, { replace: !open, preventScrollReset: true });
  }
  const title = <Header variant="h1" actions={isAdmin &&
    <UnclassifiedAssets open={unclassified} onOpenChange={setUnclassifiedOpen} />}>Equipment Showcase</Header>;
  const classificationNotice = unclassified && !isAdmin && <Alert type="info">
    This equipment is not listed in the Showcase. Ask an administrator to check its classification.
  </Alert>;
  if (!activeType) {
    return <ContentLayout header={title}>
      {classificationNotice}
      {typesQuery.isPending && <StatusIndicator type="loading">Loading equipment types</StatusIndicator>}
      {typesQuery.isError && <Alert type="error" action={<Button onClick={() => void typesQuery.refetch()}>Retry equipment types</Button>}>
        The equipment types could not be loaded.
      </Alert>}
      {typesQuery.isSuccess && <PageEmpty embedded title="No equipment types available"
        description="Equipment types added in Catalog will appear here." />}
    </ContentLayout>;
  }
  const scope = activeType.equipment_type_name;
  const activeTab = selected && params.get("view") !== "overview" ? "asset" : "type";
  const count = assetQuery.data?.pages[0]?.meta.total;
  const showListError = assetQuery.isError && !assetQuery.data;

  function selectType(id: string) {
    if (id === typeId) return;
    const next = new URLSearchParams({ equipment_type_id: id });
    setParams(next, { preventScrollReset: true });
  }

  function selectAsset(id: string, filter = search) {
    const next = new URLSearchParams(params);
    next.set("equipment_type_id", typeId);
    next.set("asset", id);
    if (filter) next.set("search", filter);
    else next.delete("search");
    next.delete("view");
    setParams(next, { preventScrollReset: true });
  }

  return <ContentLayout header={title}>
    <div className="equipment-showcase">
      <SpaceBetween size="l">
        {classificationNotice}
        {selectedAssetQuery.isError && !listedSelection && <Alert type="error" action={
          <Button onClick={() => void selectedAssetQuery.refetch()}>Retry linked equipment</Button>
        }>The linked equipment could not be loaded.</Alert>}
        <EquipmentCarousel title="Equipment types" label="Equipment types" layout="types" itemCount={types.length}>
          {types.map((type) => <ShowcaseCard key={type.equipment_type_id} name={type.equipment_type_name}
            photo={type.photo} selected={type.equipment_type_id === typeId} onSelect={() => selectType(type.equipment_type_id)} />)}
        </EquipmentCarousel>
        <EquipmentCarousel key={typeId} title={scope} label="Equipment" layout="assets" counter={count == null ? undefined : "(" + count.toLocaleString() + ")"}
          itemCount={assets.length} actions={<>
            <Input type="search" ariaLabel="Search equipment" placeholder="Name or serial number" value={search}
              onChange={({ detail }) => {
                const next = new URLSearchParams({ equipment_type_id: typeId });
                if (detail.value) next.set("search", detail.value);
                setParams(next, { replace: true, preventScrollReset: true });
              }} />
            {isAdmin && <Button iconName="add-plus" variant="primary" onClick={() => setEditor("create")}>Add equipment</Button>}
          </>}>
          {assets.map((asset) => <ShowcaseCard key={asset.asset_id} name={asset.name} photo={asset.photo}
            selected={asset.asset_id === selectedId} onSelect={() => selectAsset(asset.asset_id)}>
            <Box variant="span" color="text-body-secondary" fontSize="body-s"><span translate="no">{asset.display_id}</span></Box>
            <Availability quarantined={asset.quarantined} status={asset.status} />
          </ShowcaseCard>)}
        </EquipmentCarousel>
        {assetQuery.isPending && <StatusIndicator type="loading">Loading equipment</StatusIndicator>}
        {showListError && <Alert type="error" action={<Button onClick={() => void assetQuery.refetch()}>Retry equipment</Button>}>
          The equipment list could not be loaded.
        </Alert>}
        {assetQuery.isSuccess && assets.length === 0 && <PageEmpty embedded
          title={search ? "No matching equipment" : "No equipment in this type"}
          description={search ? "Try another name or serial number." : "Equipment added to this type will appear here."} />}
        {assetQuery.hasNextPage && <div className="equipment-showcase__load-more">
          <Button loading={assetQuery.isFetchingNextPage} onClick={() => void assetQuery.fetchNextPage()}>
            {assetQuery.isFetchNextPageError ? "Retry loading more equipment" : "Load more equipment"}
          </Button>
        </div>}
        <Tabs activeTabId={activeTab} onChange={({ detail }) => {
          if (!selected) return;
          const next = new URLSearchParams(params);
          if (detail.activeTabId === "type") next.set("view", "overview");
          else next.delete("view");
          setParams(next, { preventScrollReset: true });
        }} tabs={[
          { id: "type", label: "Type overview", content: <EquipmentOverview typeId={typeId} scope={scope} assets={listedAssets} /> },
          { id: "asset", label: "Equipment details", disabled: !selected,
            content: selected && <EquipmentShowcaseDetails key={selected.asset_id} asset={selected} onEdit={() => setEditor("edit")} /> },
        ]} />
      </SpaceBetween>
      {isAdmin && editor && (editor === "create" || selected) && <AssetFormPage equipment={{
        typeId, typeName: scope, assetId: editor === "edit" ? selected?.asset_id : undefined,
        onClose: () => setEditor(null),
        onSaved: id => {
          setEditor(null);
          const refreshed = cache.getQueryData<InfiniteData<Awaited<ReturnType<typeof listAssets>>>>(listKey);
          const stillListed = refreshed?.pages.some(page => page.data?.some(asset => asset.asset_id === id));
          selectAsset(id, editor === "create" ? "" : stillListed ? search : selected?.display_id);
        },
      }} />}
    </div>
  </ContentLayout>;
}

function EquipmentOverview({ typeId, scope, assets }: {
  typeId: string;
  scope: string;
  assets: Asset[];
}) {
  const query = useQuery({
    queryKey: ["assets", "equipment-showcase-overview", typeId],
    queryFn: () => getEquipmentShowcaseOverview(typeId),
    staleTime: 0,
  });
  const overview = query.data;
  return <Container header={<Header variant="h2">{scope} overview</Header>}>
    {query.isPending && <StatusIndicator type="loading">Loading equipment overview</StatusIndicator>}
    {query.isError && <Alert type="error" action={<Button onClick={() => void query.refetch()}>Retry overview</Button>}>
      The equipment overview could not be loaded.
    </Alert>}
    {overview && <SpaceBetween size="m">
      <ColumnLayout columns={4} variant="text-grid">
        <div><Box variant="awsui-key-label">Equipment</Box>{overview.total.toLocaleString()}</div>
        <div><Box variant="awsui-key-label">Available</Box>{overview.available.toLocaleString()}</div>
        <div><Box variant="awsui-key-label">Quarantined</Box>{overview.quarantined.toLocaleString()}</div>
        <div><Box variant="awsui-key-label">Inactive</Box>{overview.inactive.toLocaleString()}</div>
      </ColumnLayout>
      <Box color="text-body-secondary">{overview.certificate_attention.toLocaleString()} assets with certificates overdue or due within 30 days</Box>
      {assets.map(asset => <div key={asset.asset_id} className="equipment-showcase__insight">
        <Box fontWeight="bold">{asset.name} · {asset.display_id}</Box>
        <EquipmentSerials serials={asset.serial_numbers} />
      </div>)}
    </SpaceBetween>}
  </Container>;
}

function ShowcaseCard({ name, photo, selected, onSelect, children }: {
  name: string;
  photo?: string;
  selected: boolean;
  onSelect: () => void;
  children?: ReactNode;
}) {
  const [failedPhoto, setFailedPhoto] = useState<string>();
  return <div className="equipment-showcase__slide">
    <button className="equipment-showcase__card" type="button" aria-pressed={selected} onClick={onSelect}>
      {photo && failedPhoto !== photo
        ? <img className="equipment-showcase__photo" src={photo} alt="" width={640} height={320} loading="lazy" onError={() => setFailedPhoto(photo)} />
        : <span className="equipment-showcase__photo equipment-showcase__photo--empty" aria-hidden="true">No photo</span>}
      <span className="equipment-showcase__label">
        <span>{name}</span>
        {selected && <span className="equipment-showcase__check" aria-hidden="true"><Icon name="check" /></span>}
      </span>
      {children && <span className="equipment-showcase__metadata">{children}</span>}
    </button>
  </div>;
}
