
import type { WorkOrderDetail } from "../../types/maintenance";
import { formatCalendarDate } from "../../utils/format";

export function workOrderType(order: WorkOrderDetail) {
  return order.work_type === "INSPECTION" ? "Inspection" : "Maintenance";
}

export function workOrderDue(order: { due_hours: number | null; due_date: string | null }) {
  const thresholds = [];
  if (order.due_hours != null) thresholds.push(`${order.due_hours.toLocaleString()} h`);
  if (order.due_date) thresholds.push(formatCalendarDate(order.due_date));
  return thresholds.join(" or ");
}
