import { Alert, Box, Button, ColumnLayout, Container, ContentLayout, Header, Icon, SpaceBetween, StatusIndicator, Tabs } from "@cloudscape-design/components";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { PageEmpty } from "../../components/shared/PageStates";
import { RouterLink } from "../../components/shared/RouterLink";
import { getEquipmentShowcaseOverview, listAssets, listEquipmentShowcaseTypes } from "../../lib/api/ams";
import { listQueryString } from "../../lib/api/list-query";
import { Availability } from "../maintenance/EquipmentMaintenanceSummary";
import { EquipmentCarousel } from "./EquipmentCarousel";
import { EquipmentShowcaseDetails } from "./EquipmentShowcaseDetails";
import "./equipment-showcase.css";

const pageSize = 18;

export function EquipmentShowcasePage() {
  const [params, setParams] = useSearchParams();
  const typeId = params.get("equipment_type_id") ?? "";
  const selectedId = params.get("asset") ?? "";
  const assetFilters = { equipment_type_id: typeId, scope: "SHOWCASE" };
  const typesQuery = useQuery({
    queryKey: ["equipment-types", "showcase"],
    queryFn: listEquipmentShowcaseTypes,
    staleTime: 0,
  });
  const assetQuery = useInfiniteQuery({
    queryKey: ["assets", "equipment-showcase", typeId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => listAssets(pageParam, pageSize, assetFilters),
    getNextPageParam: ({ meta }) => meta.page < meta.total_pages ? meta.page + 1 : undefined,
  });
  const types = typesQuery.data ?? [];
  const assets = assetQuery.data?.pages.flatMap(({ data }) => data ?? []) ?? [];
  const selected = assets.find((asset) => asset.asset_id === selectedId);
  const scope = typeId ? types.find((type) => type.equipment_type_id === typeId)?.equipment_type_name ?? "Equipment type" : "All equipment";
  const allPhoto = types.find((type) => type.photo)?.photo || (!typeId ? assets.find((asset) => asset.photo)?.photo : undefined);
  const directory = "/assets?" + listQueryString(assetFilters);
  const activeTab = selected && params.get("view") !== "overview" ? "asset" : "type";
  const count = assetQuery.data?.pages[0]?.meta.total;
  const showListError = assetQuery.isError && !assetQuery.data;
  const title = <Header variant="h1">Equipment Showcase</Header>;

  function selectType(id: string) {
    if (id === typeId) return;
    const next = new URLSearchParams();
    if (id) next.set("equipment_type_id", id);
    setParams(next, { preventScrollReset: true });
  }

  function selectAsset(id: string) {
    const next = new URLSearchParams(params);
    next.set("asset", id);
    next.delete("view");
    setParams(next, { preventScrollReset: true });
  }

  return <ContentLayout header={title}>
    <div className="equipment-showcase">
      <SpaceBetween size="l">
        {typesQuery.isPending && <StatusIndicator type="loading">Loading equipment types</StatusIndicator>}
        {typesQuery.isError && <Alert type="error" action={<Button onClick={() => void typesQuery.refetch()}>Retry equipment types</Button>}>
          The equipment types could not be loaded.
        </Alert>}
        <EquipmentCarousel title="Equipment types" label="Equipment types" layout="types" itemCount={types.length + 1}>
          <ShowcaseCard name="All equipment" photo={allPhoto} selected={!typeId} onSelect={() => selectType("")} />
          {types.map((type) => <ShowcaseCard key={type.equipment_type_id} name={type.equipment_type_name}
            photo={type.photo} selected={type.equipment_type_id === typeId} onSelect={() => selectType(type.equipment_type_id)} />)}
        </EquipmentCarousel>
        <EquipmentCarousel key={typeId} title={scope} label="Equipment" layout="assets" counter={count == null ? undefined : "(" + count.toLocaleString() + ")"}
          itemCount={assets.length} actions={<RouterLink to={directory}>View in Asset Directory</RouterLink>}>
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
          title={typeId ? "No equipment in this type" : "No equipment found"}
          description={typeId ? "Browse all equipment or choose another type." : "Assign equipment types in Asset Directory to add eligible assets to the Showcase."}
          action={typeId ? <Button onClick={() => selectType("")}>Browse all equipment</Button> : undefined} />}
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
          { id: "type", label: "Type overview", content: <EquipmentOverview typeId={typeId} scope={scope} /> },
          { id: "asset", label: "Equipment details", disabled: !selected,
            content: selected && <EquipmentShowcaseDetails asset={selected} /> },
        ]} />
      </SpaceBetween>
    </div>
  </ContentLayout>;
}

function EquipmentOverview({ typeId, scope }: { typeId: string; scope: string }) {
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
