import { Box, SpaceBetween } from "@cloudscape-design/components";
import { parseSerials } from "./equipmentSerialNumbers";

export function EquipmentSerials({ serials }: { serials?: string }) {
  const { values } = parseSerials(serials);
  return <SpaceBetween size="xxs">
    <Box variant="awsui-key-label">Serial numbers ({values.length})</Box>
    <div className="equipment-serials" translate="no">
      {values.length ? values.map((value, index) => <span key={index}>{value}</span>) : "Not set"}
    </div>
  </SpaceBetween>;
}
