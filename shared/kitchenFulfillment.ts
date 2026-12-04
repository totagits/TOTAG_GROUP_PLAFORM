type FulfillmentOrder = { status: string; fulfillment: string };

const preparationSteps: Record<string, string> = {
  paid: "accepted",
  accepted: "preparing",
  preparing: "ready",
};

export function nextKitchenStatus({ status, fulfillment }: FulfillmentOrder): string | undefined {
  if (status === "ready") {
    if (fulfillment === "pickup") return "collected";
    if (fulfillment === "delivery") return "dispatched";
  }
  if (status === "dispatched") {
    if (fulfillment === "pickup") return "collected"; // Pending legacy pickup.
    if (fulfillment === "delivery") return "delivered";
  }
  return preparationSteps[status];
}

export function kitchenDisplayStatus({ status, fulfillment }: FulfillmentOrder): string {
  if (fulfillment === "pickup") {
    if (status === "delivered") return "collected"; // Preserve historical order and event records.
    if (status === "dispatched") return "ready";
  }
  return status;
}

export function kitchenStatusLabel(status: string, fulfillment: string): string {
  const display = kitchenDisplayStatus({ status, fulfillment });
  if (display === "ready") return fulfillment === "pickup" ? "Ready for pickup" : "Ready for dispatch";
  if (display === "dispatched") return "Out for delivery";
  return display.replace(/_/g, " ");
}
