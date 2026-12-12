import { useQuery } from "@tanstack/react-query";
import { PagedSelect } from "../../components/shared/PagedSelect";
import { getEquipmentType, listEquipmentTypes } from "../../lib/api/ams";
import type { EquipmentType } from "../../types/ams";

function toOption(type: EquipmentType) {
  return { label: type.equipment_type_name, value: type.equipment_type_id };
}

export function EquipmentTypePicker({ value, onChange, allLabel }: {
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
}) {
  const selected = useQuery({
    queryKey: ["equipment-types", value],
    queryFn: () => getEquipmentType(value),
    enabled: Boolean(value),
  });
  return <PagedSelect
    label="Equipment type"
    expandToViewport
    allLabel={allLabel}
    queryKey={["equipment-types", "asset-picker"]}
    load={(page, search) => listEquipmentTypes(page, 20, { search })}
    getOption={toOption}
    selected={selected.data ? toOption(selected.data) : value ? { value, label: selected.isError ? "Equipment type unavailable" : "Loading equipment type…" } : null}
    onSelect={(option) => onChange(option?.value ?? "")}
  />;
}
