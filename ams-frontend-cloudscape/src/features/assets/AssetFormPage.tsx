import { ProjectAssignmentField } from "../../components/shared/ProjectAssignmentField";
import { useOpenedProjectAssignment } from "../../components/shared/useOpenedProjectAssignment";
import { PagedMultiselect, PagedSelect } from "../../components/shared/PagedSelect";
import {
  Alert,
  Box,
  Button,
  ColumnLayout,
  Container,
  ContentLayout,
  Form,
  FormField,
  Header,
  Input,
  Modal,
  SpaceBetween,
  Textarea,
  type MultiselectProps,
  type SelectProps,
} from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type Dispatch, type SetStateAction } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  createAsset,
  getAsset,
  getTemplate,
  listAllEquipmentTypes,
  searchTestTypes,
  searchTemplates,
  updateAsset,
} from "../../lib/api/ams";
import { Select } from "../../components/shared/OptimizedSelect";
import { PageError, PageLoading } from "../../components/shared/PageStates";
import { useAuth } from "../../providers/auth-context";
import { useFlashbar } from "../../providers/flashbar-context";
import type { AssetInput, AssetStatus, AssetTemplate, TestType } from "../../types/ams";
import { parseSerials } from "./equipmentSerialNumbers";
import { formatRenewalDuration } from "../../utils/format";

type AssetFormViewProps = {
  quarantined: boolean;
  assetId: string | undefined;
  errorMessage: string;
  form: AssetInput;
  isEditing: boolean;
  isSingleEquipment: boolean;
  showEquipmentFields: boolean;
  isDivingSystem: boolean;
  navigate: ReturnType<typeof useNavigate>;
  onFormChange: Dispatch<SetStateAction<Partial<AssetInput>>>;
  onSubmit: () => void;
  pageTitle: string;
  savePending: boolean;
  onProjectChange: (projectId: string, projectName: string) => void;
  selectedAssetKindOption: SelectProps.Option | null;
  equipment?: EquipmentEditor;
  onCloseModal?: () => void;
  selectedStatusOption: SelectProps.Option | null;
  selectedTemplateId: string | null;
  selectedTemplateOption: SelectProps.Option | null;
  setTemplateOption: (option: SelectProps.Option | null) => void;
  setTestOptions: (options: MultiselectProps.Option[]) => void;
  selectedTestOptions: MultiselectProps.Option[];
  templateLocked: boolean;
};

const DEFAULT_FORM: AssetInput = {
  name: "",
  photo: "",
  datasheet: "",
  description: "",
  status: "ACTIVE",
  asset_kind: "COMPONENTIZED",
  location: "",
  assigned_project: "",
  template_id: null,
};

const STATUS_OPTIONS: SelectProps.Option[] = [
  { label: "Active", value: "ACTIVE" },
  { label: "Inactive", value: "INACTIVE" },
];

const ASSET_KIND_OPTIONS: SelectProps.Option[] = [
  {
    label: "Equipment with components",
    description: "Use components, categories, templates, and component-level certificates.",
    value: "COMPONENTIZED",
  },
  {
    label: "Standalone or bundled equipment",
    description: "Use one equipment type and asset-level certificate slots.",
    value: "SINGLE_EQUIPMENT",
  },
];

const toTemplateOption = (template: AssetTemplate) => ({
  label: template.template_name, value: template.template_id, description: template.description || template.display_id,
});
const toTestOption = (item: TestType) => ({
  label: item.test_name, value: item.test_id, description: formatRenewalDuration(item.requires_renewal, item.validity_duration),
});

type EquipmentEditor = {
  typeId: string;
  typeName: string;
  assetId?: string;
  onClose: () => void;
  onSaved: (id: string) => void;
};

type SystemEditor = {
  assetId: string;
  onClose: () => void;
};

export function AssetFormPage({ equipment, system }: { equipment?: EquipmentEditor; system?: SystemEditor }) {
  const route = useParams();
  const assetId = equipment?.assetId ?? system?.assetId ?? route.assetId;
  return <AssetEditor key={assetId ?? equipment?.typeId ?? "new"} assetId={assetId} equipment={equipment} system={system} />;
}

function AssetEditor({ assetId, equipment, system }: { assetId?: string; equipment?: EquipmentEditor; system?: SystemEditor }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const systems = useQuery({
    queryKey: ["equipment-types", "all"],
    queryFn: listAllEquipmentTypes,
    enabled: !equipment && !assetId,
  });
  const divingType = systems.data?.find(type => type.directory_only);
  const { setSelectedAssetId } = useAuth();
  const { error, success } = useFlashbar();
  const isEditing = Boolean(assetId);
  const [formDraft, setForm] = useState<Partial<AssetInput>>({});
  const [errorMessage, setErrorMessage] = useState("");

  const assetQuery = useQuery({
    queryKey: ["asset", assetId],
    queryFn: () => getAsset(assetId!),
    enabled: Boolean(assetId),
  });
  const openedProject = useOpenedProjectAssignment(assetId, assetQuery.data);

  const [templateOption, setTemplateOption] = useState<SelectProps.Option | null>(null);
  const [testOptions, setTestOptions] = useState<MultiselectProps.Option[]>([]);

  const showEquipmentFields = Boolean(equipment || assetQuery.data?.register_scope === "SHOWCASE" ||
    assetQuery.data?.asset_kind === "SINGLE_EQUIPMENT");
  const isDivingSystem = !equipment && (!assetId || assetQuery.data?.register_scope === "DIVING_SYSTEMS");
  const showManufacturerAndModel = showEquipmentFields || isDivingSystem;
  const baseForm = assetQuery.data
    ? {
      name: assetQuery.data.name,
      serial_numbers: assetQuery.data.serial_numbers,
      system_class: isDivingSystem ? assetQuery.data.system_class : undefined,
      manufacturer: showManufacturerAndModel ? assetQuery.data.manufacturer : undefined,
      model: showManufacturerAndModel ? assetQuery.data.model : undefined,
      photo: assetQuery.data.photo || "",
      datasheet: assetQuery.data.datasheet || "",
      description: assetQuery.data.description || "",
      status: assetQuery.data.status,
      asset_kind: assetQuery.data.asset_kind,
      equipment_type_id: assetQuery.data.equipment_type_id ?? "",
      location: assetQuery.data.location || "",
      assigned_project: openedProject?.name ?? "",
      assigned_project_id: openedProject?.id ?? "",
      template_id: assetQuery.data.template_id,
    }
    : equipment ? {
      ...DEFAULT_FORM, asset_kind: "SINGLE_EQUIPMENT" as const,
      single_equipment: { equipment_type_id: equipment.typeId, test_type_ids: [] },
    } : DEFAULT_FORM;
  const form: AssetInput = { ...baseForm, ...formDraft };

  const selectedTemplateId = form.template_id;
  const isSingleEquipment = form.asset_kind === "SINGLE_EQUIPMENT";

  const saveMutation = useMutation({
    mutationFn: async (payload: AssetInput) => {
      if (isEditing && assetId) {
        await updateAsset(assetId, { ...payload, equipment_type_id: formDraft.equipment_type_id });
        return null;
      }
      return createAsset(payload);
    },
    onSuccess: async (createdAsset) => {
      if (equipment) {
        const id = createdAsset?.asset_id ?? assetId!;
        await Promise.all(["assets", "asset", "components", "component", "dashboard", "certificates", "maintenance"].map(
          key => queryClient.invalidateQueries({ queryKey: [key] })
        ));
        success(createdAsset ? "Equipment added" : "Equipment updated", form.name);
        equipment.onSaved(id);
        return;
      }
      if (createdAsset) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["assets"] }),
          queryClient.invalidateQueries({ queryKey: ["templates"] }),
        ]);
        setSelectedAssetId(createdAsset.asset_id);
        success(
          "Asset created",
          createdAsset.asset_kind === "SINGLE_EQUIPMENT"
            ? `${createdAsset.name} is ready for certificate review.`
            : `${createdAsset.name} is ready for component setup.`
        );
        navigate(`/assets/${createdAsset.asset_id}`, { replace: true });
        return;
      }

      if (assetId) {
        if (!system) setSelectedAssetId(assetId);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["assets"] }),
          queryClient.invalidateQueries({ queryKey: ["templates"] }),
          queryClient.invalidateQueries({ queryKey: ["asset", assetId] }),
          queryClient.invalidateQueries({ queryKey: ["dashboard", assetId] }),
        ]);
        success("Asset updated", "The asset details have been saved.");
        if (system) system.onClose();
        else navigate(`/assets/${assetId}`, { replace: true });
      }
    },
    onError: (mutationError: Error) => {
      setErrorMessage(mutationError.message);
      error("Asset save failed", mutationError.message);
    },
  });

  const existingTemplate = useQuery({
    queryKey: ["template", selectedTemplateId],
    queryFn: () => getTemplate(selectedTemplateId!),
    enabled: Boolean(isEditing && selectedTemplateId),
  });
  const selectedTemplateOption = existingTemplate.data ? toTemplateOption(existingTemplate.data) :
    templateOption?.value === selectedTemplateId ? templateOption : null;
  const selectedStatusOption = STATUS_OPTIONS.find((option) => option.value === form.status) ?? null;
  const selectedAssetKindOption = ASSET_KIND_OPTIONS.find((option) => option.value === form.asset_kind) ?? null;
  const selectedTestOptions = testOptions.filter((option) => form.single_equipment?.test_type_ids.includes(option.value ?? ""));

  if (isEditing && (assetQuery.isLoading || assetQuery.isError)) {
    const content = assetQuery.isLoading ? <PageLoading>Loading asset details…</PageLoading> :
      <PageError description="The asset could not be loaded for editing." onRetry={() => void assetQuery.refetch()} />;
    return system ? <Modal visible size="large" header="Edit system" closeAriaLabel="Close edit system"
      onDismiss={system.onClose}>{content}</Modal> : content;
  }

  let pageTitle = "Create diving system";
  if (isEditing) {
    pageTitle = showEquipmentFields ? "Edit equipment" : isDivingSystem ? "Edit system" : "Edit asset";
  }
  const templateLocked = isEditing || isSingleEquipment;

  const handleSubmit = () => {
    if (!form.name.trim()) {
      setErrorMessage("Asset name is required.");
      return;
    }
    if (!isEditing && !equipment && !divingType) {
      setErrorMessage("Diving Systems must be available in Catalog before you can create a system.");
      return;
    }
    if (showEquipmentFields && parseSerials(form.serial_numbers).duplicate) return;
    setErrorMessage("");
    saveMutation.mutate({
      ...form,
      equipment_type_id: isSingleEquipment ? undefined : equipment?.typeId ?? divingType?.equipment_type_id,
      serial_numbers: isDivingSystem ? form.serial_numbers?.trim() :
        showEquipmentFields ? parseSerials(form.serial_numbers).values.join(", ") : undefined,
      template_id: isSingleEquipment ? null : form.template_id,
      single_equipment: isSingleEquipment && !isEditing ? form.single_equipment : undefined,
      name: form.name.trim(),
      description: form.description.trim(),
      location: form.location.trim(),
      assigned_project: undefined,
      assigned_project_id: formDraft.assigned_project_id,
      expected_assigned_project_id: isEditing ? formDraft.expected_assigned_project_id : undefined,
      photo: form.photo.trim(),
      datasheet: form.datasheet.trim(),
    });
  };

  return (
    <AssetFormView
      assetId={assetId}
      quarantined={Boolean(assetQuery.data?.quarantined)}
      errorMessage={errorMessage}
      form={form}
      isEditing={isEditing}
      isSingleEquipment={isSingleEquipment}
      showEquipmentFields={showEquipmentFields}
      isDivingSystem={isDivingSystem}
      navigate={navigate}
      onFormChange={setForm}
      onSubmit={handleSubmit}
      pageTitle={pageTitle}
      savePending={saveMutation.isPending}
      onProjectChange={(id, name) => setForm((current) => ({
        ...current,
        assigned_project_id: id,
        assigned_project: name,
        expected_assigned_project_id: current.expected_assigned_project_id ?? baseForm.assigned_project_id ?? "",
      }))}
      selectedAssetKindOption={selectedAssetKindOption}
      equipment={equipment}
      onCloseModal={system?.onClose ?? equipment?.onClose}
      selectedStatusOption={selectedStatusOption}
      selectedTemplateId={selectedTemplateId}
      selectedTemplateOption={selectedTemplateOption}
      selectedTestOptions={selectedTestOptions}
      setTemplateOption={setTemplateOption}
      setTestOptions={setTestOptions}
      templateLocked={templateLocked}
    />
  );
}

function AssetFormView(props: AssetFormViewProps) {
  const { equipment, onCloseModal } = props;
  if (onCloseModal) {
    const title = equipment ? (props.isEditing ? "Edit equipment" : "Add equipment") + " · " + equipment.typeName : props.pageTitle;
    return <Modal visible size="large" header={title} closeAriaLabel={equipment ? "Close equipment editor" : "Close edit system"}
      onDismiss={() => { if (!props.savePending) onCloseModal(); }}
      footer={<Box float="right"><SpaceBetween direction="horizontal" size="xs">
        <Button disabled={props.savePending} onClick={onCloseModal}>Cancel</Button>
        <Button variant="primary" loading={props.savePending} onClick={props.onSubmit}
          disabled={props.showEquipmentFields && Boolean(parseSerials(props.form.serial_numbers).duplicate)}>
          {props.isEditing ? "Save changes" : "Add equipment"}
        </Button>
      </SpaceBetween></Box>}>
      <AssetInformation {...props} />
    </Modal>;
  }
  return (
    <ContentLayout header={<AssetFormHeader {...props} />}>
      <div style={{ maxInlineSize: "64rem" }}>
        <AssetInformation {...props} />
      </div>
    </ContentLayout>
  );
}

function AssetFormHeader({
  assetId,
  isEditing,
  navigate,
  onSubmit,
  pageTitle,
  savePending,
  showEquipmentFields,
  form,
}: AssetFormViewProps) {
  return (
    <Header
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          {assetId ? (
            <Button onClick={() => navigate(`/assets/${assetId}`)}>Cancel</Button>
          ) : (
            <Button onClick={() => navigate("/assets")}>Cancel</Button>
          )}
          <Button loading={savePending} variant="primary" onClick={onSubmit}
            disabled={showEquipmentFields && Boolean(parseSerials(form.serial_numbers).duplicate)}>
            {!isEditing ? "Create diving system" : pageTitle === "Edit asset" ? "Save asset" : "Save changes"}
          </Button>
        </SpaceBetween>
      }
      variant="h1"
    >
      {pageTitle}
    </Header>
  );
}

function AssetInformation(props: AssetFormViewProps) {
  const {
    errorMessage,
    form,
    isEditing,
    onFormChange,
    selectedAssetKindOption,
    selectedStatusOption,
  } = props;

  const serials = parseSerials(form.serial_numbers);
  return (
    <Container header={props.equipment ? undefined : <Header variant="h2">Asset information</Header>}>
      <Form>
        <SpaceBetween direction="vertical" size="l">
          {errorMessage ? <Alert type="error">{errorMessage}</Alert> : null}
          <FormField label={props.showEquipmentFields ? "Equipment name" : "Asset name"} stretch>
            <Input
              value={form.name}
              onChange={({ detail }) => onFormChange((current) => ({ ...current, name: detail.value }))}
            />
          </FormField>

          {props.isDivingSystem && <FormField label="System serial number" stretch>
            <Input value={form.serial_numbers ?? ""}
              onChange={({ detail }) => onFormChange(current => ({ ...current, serial_numbers: detail.value }))} />
          </FormField>}

          {props.showEquipmentFields && <>
            <FormField stretch label={"Serial numbers (" + serials.values.length + ")"}
              description="Separate serial numbers with commas or paste cells from Excel."
              errorText={serials.duplicate ? "Duplicate serial number: " + serials.duplicate : undefined}>
              <Textarea rows={Math.min(10, Math.max(3, Math.ceil((form.serial_numbers?.length ?? 0) / 60)))}
                value={form.serial_numbers ?? ""}
                onChange={({ detail }) => onFormChange(current => ({ ...current, serial_numbers: detail.value.replace(/[\t\r\n]+/g, ", ") }))} />
            </FormField>
          </>}
          {(props.showEquipmentFields || props.isDivingSystem) && (
            <ColumnLayout columns={props.isDivingSystem ? 3 : 2}>
              <FormField label="Manufacturer"><Input value={form.manufacturer ?? ""}
                onChange={({ detail }) => onFormChange(current => ({ ...current, manufacturer: detail.value }))} /></FormField>
              <FormField label="Model"><Input value={form.model ?? ""}
                onChange={({ detail }) => onFormChange(current => ({ ...current, model: detail.value }))} /></FormField>
              {props.isDivingSystem && <FormField label="Class">
                <Input value={form.system_class ?? ""}
                  onChange={({ detail }) => onFormChange(current => ({ ...current, system_class: detail.value }))} />
              </FormField>}
            </ColumnLayout>
          )}
          <ColumnLayout columns={2}>
            <FormField label="Status">
              <Select
                options={STATUS_OPTIONS}
                selectedOption={selectedStatusOption}
                onChange={({ detail }) =>
                  onFormChange((current) => ({
                    ...current,
                    status: (detail.selectedOption.value as AssetStatus) ?? current.status,
                  }))
                }
              />
            </FormField>
            {props.equipment && !isEditing && <FormField label="Equipment structure">
              <div data-testid="asset-kind-select">
                <Select
                  disabled={isEditing}
                  options={ASSET_KIND_OPTIONS}
                  selectedOption={selectedAssetKindOption}
                  onChange={({ detail }) =>
                    onFormChange((current) => {
                      const nextKind = detail.selectedOption.value as AssetInput["asset_kind"];
                      return {
                        ...current,
                        asset_kind: nextKind,
                        equipment_type_id: nextKind === "SINGLE_EQUIPMENT" ? undefined : current.equipment_type_id,
                        template_id: nextKind === "SINGLE_EQUIPMENT" ? null : current.template_id,
                        single_equipment:
                          nextKind === "SINGLE_EQUIPMENT"
                            ? current.single_equipment || {
                                equipment_type_id: props.equipment!.typeId,
                                test_type_ids: [],
                              }
                            : undefined,
                      };
                    })
                  }
                />
              </div>
            </FormField>}
            <ProjectAssignmentField projectId={form.assigned_project_id} projectName={form.assigned_project}
              description={props.quarantined ? "Red-tagged equipment can be removed from a project. Release it before assigning it to a new project." : undefined}
              onChange={props.onProjectChange} />
          </ColumnLayout>

          <ColumnLayout columns={2}>
            <FormField label="Location">
              <Input
                value={form.location}
                onChange={({ detail }) => onFormChange((current) => ({ ...current, location: detail.value }))}
              />
            </FormField>
          </ColumnLayout>

          <AssetModeFields {...props} />

          <FormField label="Description">
            <Textarea
              rows={6}
              value={form.description}
              onChange={({ detail }) => onFormChange((current) => ({ ...current, description: detail.value }))}
            />
          </FormField>

          <ColumnLayout columns={2}>
            <FormField label="Photo URL">
              <Input
                type="url"
                value={form.photo}
                onChange={({ detail }) => onFormChange((current) => ({ ...current, photo: detail.value }))}
              />
            </FormField>
            <FormField label="Datasheet URL">
              <Input
                type="url"
                value={form.datasheet}
                onChange={({ detail }) => onFormChange((current) => ({ ...current, datasheet: detail.value }))}
              />
            </FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Form>
    </Container>
  );
}

function AssetModeFields({
  equipment,
  isEditing,
  isSingleEquipment,
  onFormChange,
  selectedTemplateOption,
  selectedTestOptions,
  setTemplateOption,
  setTestOptions,
  templateLocked,
}: AssetFormViewProps) {
  if (isSingleEquipment && isEditing) return null;
  if (isSingleEquipment) {
    return (
      <SpaceBetween size="xs">
        <FormField
          description="Each selected test type creates a pending certificate slot."
          label="Certificate test types"
        >
          <div data-testid="single-equipment-test-types">
            <PagedMultiselect label="Certificate test types" queryKey={["test-types", "equipment-picker"]}
              load={(page, search) => searchTestTypes({ page, search, limit: 20 })}
              getOption={toTestOption} selected={selectedTestOptions}
              onSelect={(options) => {
                setTestOptions([...options]);
                onFormChange((current) => ({ ...current, single_equipment: {
                  equipment_type_id: equipment!.typeId,
                  test_type_ids: options.flatMap((option) => option.value ? [option.value] : []),
                } }));
              }} />
          </div>
        </FormField>
        <Box color="text-body-secondary">Certificate slots: {selectedTestOptions.length}</Box>
      </SpaceBetween>
    );
  }

  return (
    <ColumnLayout columns={2}>
      <FormField
        description={
          templateLocked
            ? "Templates can only be assigned during asset creation."
            : "Optional. A template can prebuild the asset's components and tests."
        }
        label="Template"
      >
        <PagedSelect label="Asset template" queryKey={["templates", "asset-picker"]}
          allLabel="No template" disabled={templateLocked} selected={selectedTemplateOption}
          load={(page, search) => searchTemplates({ page, search, limit: 20 })} getOption={toTemplateOption}
          onSelect={(option) => {
            setTemplateOption(option);
            onFormChange((current) => ({ ...current, template_id: option?.value ?? null }));
          }} />
      </FormField>
    </ColumnLayout>
  );
}
