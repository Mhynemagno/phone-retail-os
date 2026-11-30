// Error codes raised by our PostgreSQL RPCs (errcode P0001, message = code). See plan Global Constraints.
export type RpcErrorCode =
  | "forbidden"
  | "invalid_input"
  | "insufficient_stock"
  | "idempotency_key_reused"
  | "tracking_method_mismatch"
  | "not_found"
  | "last_owner"
  | "role_in_use";

const MESSAGES: Record<RpcErrorCode | "unknown", string> = {
  forbidden: "You don't have permission to do that.",
  invalid_input: "Some of the information is missing or invalid.",
  insufficient_stock: "There isn't enough stock available.",
  idempotency_key_reused: "This was already submitted with different details. Refresh and try again.",
  tracking_method_mismatch: "This action doesn't match how this product is tracked.",
  not_found: "We couldn't find that.",
  last_owner: "The company must keep at least one active Owner.",
  role_in_use: "This role is still assigned to staff. Move them to another role first.",
  unknown: "Something went wrong. Please try again.",
};

export function toRpcError(e: { message?: string } | null): { code: RpcErrorCode | "unknown"; message: string } {
  const raw = e?.message;
  const code = raw && Object.hasOwn(MESSAGES, raw) && raw !== "unknown" ? (raw as RpcErrorCode) : "unknown";
  return { code, message: MESSAGES[code] };
}
