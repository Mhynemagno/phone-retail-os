// Error codes raised by our PostgreSQL RPCs (errcode P0001, message = code). See plan Global Constraints.
export type RpcErrorCode =
  | "forbidden"
  | "invalid_input"
  | "insufficient_stock"
  | "idempotency_key_reused"
  | "tracking_method_mismatch"
  | "not_found"
  | "last_owner"
  | "role_in_use"
  | "duplicate_identifier"
  | "invalid_identifier"
  | "receipt_not_draft"
  | "missing_cost"
  | "tracking_method_locked"
  | "device_unavailable"
  | "payment_mismatch"
  | "discount_too_high"
  | "sale_not_voidable"
  | "return_exceeds_sale"
  | "refund_exceeds_payment"
  | "transfer_invalid_state"
  | "transfer_device_mismatch"
  | "plan_limit"
  | "branch_code_taken"
  | "last_payment_method"
  | "product_archived";

const MESSAGES: Record<RpcErrorCode | "unknown", string> = {
  forbidden: "You don't have permission to do that.",
  invalid_input: "Some of the information is missing or invalid.",
  insufficient_stock: "There isn't enough stock available.",
  idempotency_key_reused: "This was already submitted with different details. Refresh and try again.",
  tracking_method_mismatch: "This action doesn't match how this product is tracked.",
  not_found: "We couldn't find that.",
  last_owner: "The company must keep at least one active Owner.",
  role_in_use: "This role is still assigned to staff. Move them to another role first.",
  duplicate_identifier: "That IMEI or serial number is already in stock or already scanned.",
  invalid_identifier: "That doesn't look like a valid IMEI or serial number.",
  receipt_not_draft: "This receiving session is already closed.",
  missing_cost: "Enter a purchase cost for every line before confirming.",
  tracking_method_locked: "This product already has stock or open receipts, so its tracking can't be changed.",
  device_unavailable: "That phone isn't available to sell here (already sold, or at another branch).",
  payment_mismatch: "The payments don't add up to the total.",
  discount_too_high: "That discount is more than your role allows.",
  sale_not_voidable: "This sale can't be voided (only same-day sales with no returns). Use a return instead.",
  return_exceeds_sale: "You can't return more than was sold.",
  refund_exceeds_payment: "Refunds go back the way the customer paid, up to what they paid that way.",
  transfer_invalid_state: "This transfer has already moved on (it may have been approved, dispatched or cancelled). Refresh to see its status.",
  transfer_device_mismatch: "Scan exactly the phones on this transfer, from the sending branch's stock.",
  plan_limit: "Your plan's limit is reached. Ask us to upgrade your plan to add more (see Plan & billing).",
  branch_code_taken: "Another branch already uses that code.",
  last_payment_method: "Keep at least one payment method active.",
  product_archived: "This product is archived. Reactivate it in the catalog first.",
  unknown: "Something went wrong. Please try again.",
};

export function toRpcError(e: { message?: string } | null): { code: RpcErrorCode | "unknown"; message: string } {
  const raw = e?.message;
  const code = raw && Object.hasOwn(MESSAGES, raw) && raw !== "unknown" ? (raw as RpcErrorCode) : "unknown";
  return { code, message: MESSAGES[code] };
}
