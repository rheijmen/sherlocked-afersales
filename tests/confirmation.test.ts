import { beforeEach, describe, expect, it, vi } from "vitest";

const qb = vi.hoisted(() => ({ silent: false, calls: [] as unknown[][] }));
vi.mock("@/lib/quinbook/client", () => ({
  quinbookGet: async () => ({ iOrder: 7, silent: qb.silent }),
  quinbookWrite: async (...a: unknown[]) => (qb.calls.push(a), { success: true }),
}));
import { sendConfirmation } from "@/lib/quinbook/confirmation";

// Quinbook mails nothing for a silent order, but answers success (live 2026-12-31).
describe("confirmation mail", () => {
  beforeEach(() => void (qb.calls = []));
  it("lifts the silence first, else Quinbook skips the mail", async () => {
    qb.silent = true;
    expect(await sendConfirmation(7)).toEqual({ success: true });
    expect(qb.calls).toEqual([["PATCH", "/v2/order/7/flags", { silent: false }], ["POST", "/v2/order/7/resend-confirmation"]]);
  });
  it("leaves any other order as it is", async () => {
    qb.silent = false;
    await sendConfirmation(7);
    expect(qb.calls).toEqual([["POST", "/v2/order/7/resend-confirmation"]]);
  });
});
