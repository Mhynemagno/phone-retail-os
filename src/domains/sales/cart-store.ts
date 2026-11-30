import { create } from "zustand";

// The cart is a draft, not a sale (blueprint §8): nothing is reserved until complete_sale succeeds.
export type CartLine = { key: string; variantId: string; deviceId: string | null; imei: string | null; quantity: number; discount: number };
export type CartPayment = { methodId: string; amount: number; reference: string };

type Cart = {
  branchId: string | null;
  lines: CartLine[];
  payments: CartPayment[];
  /** Changes whenever the cart changes, so a retry of the same cart can't double-record but an edited cart is new. */
  idempotencyKey: string;
  ensureBranch: (branchId: string) => void;
  addDevice: (variantId: string, deviceId: string, imei: string) => boolean;
  addQuantity: (variantId: string) => void;
  setQuantity: (key: string, quantity: number) => void;
  setDiscount: (key: string, discount: number) => void;
  removeLine: (key: string) => void;
  addPayment: (p: CartPayment) => void;
  removePayment: (index: number) => void;
  reset: () => void;
};

const fresh = () => ({ lines: [] as CartLine[], payments: [] as CartPayment[], idempotencyKey: crypto.randomUUID() });

export const useCart = create<Cart>((set, get) => ({
  branchId: null,
  ...fresh(),
  ensureBranch: (branchId) => {
    if (get().branchId !== branchId) set({ branchId, ...fresh() });
  },
  addDevice: (variantId, deviceId, imei) => {
    if (get().lines.some((l) => l.deviceId === deviceId)) return false;
    set((s) => ({
      lines: [...s.lines, { key: crypto.randomUUID(), variantId, deviceId, imei, quantity: 1, discount: 0 }],
      idempotencyKey: crypto.randomUUID(),
    }));
    return true;
  },
  addQuantity: (variantId) =>
    set((s) => {
      const existing = s.lines.find((l) => l.variantId === variantId && !l.deviceId);
      return {
        lines: existing
          ? s.lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l))
          : [...s.lines, { key: crypto.randomUUID(), variantId, deviceId: null, imei: null, quantity: 1, discount: 0 }],
        idempotencyKey: crypto.randomUUID(),
      };
    }),
  setQuantity: (key, quantity) =>
    set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, quantity } : l)), idempotencyKey: crypto.randomUUID() })),
  setDiscount: (key, discount) =>
    set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, discount } : l)), idempotencyKey: crypto.randomUUID() })),
  removeLine: (key) => set((s) => ({ lines: s.lines.filter((l) => l.key !== key), idempotencyKey: crypto.randomUUID() })),
  addPayment: (p) => set((s) => ({ payments: [...s.payments, p], idempotencyKey: crypto.randomUUID() })),
  removePayment: (index) =>
    set((s) => ({ payments: s.payments.filter((_, i) => i !== index), idempotencyKey: crypto.randomUUID() })),
  reset: () => set(fresh()),
}));
