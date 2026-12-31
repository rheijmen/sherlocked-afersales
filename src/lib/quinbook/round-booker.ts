import "server-only";
import { serverEnv } from "@/lib/env";
import type { RoundBooker } from "@/lib/order/types";
import { customerForEmail, customerRoute } from "./orders";
import { confirmRound, quoteRound, releaseRound, reserveRound } from "./rounds";

/** The live RoundBooker: the customer comes from the same route as a voucher (R1 booker, R3 typed address). */
export const quinbookRoundBooker: RoundBooker = {
  get enabled() {
    return serverEnv().route2Enabled;
  },
  quote: (line) => quoteRound(line),
  async reserve(sale, plan, progress) {
    const route = customerRoute({
      hostIsTest: sale.testHost,
      lines: sale.lines,
      guestCustomerId: sale.recipientCustomerId,
      recipientEmail: sale.recipientEmail,
      recipientName: sale.recipientName,
    });
    if ("refused" in route) throw new Error(`round: no customer (${route.refused})`);
    const customer = route.route === "email" ? await customerForEmail(route.email, route.name, sale.id) : { iCustomer: route.iCustomer };
    await reserveRound({ saleId: sale.id, hostId: sale.hostId, hostName: sale.hostName, test: sale.testHost, plan, customer, now: new Date() }, progress);
  },
  release: (sale, plan, reason, progress) => releaseRound({ saleId: sale.id, plan, state: sale.round ?? {}, reason }, progress),
  confirm: (input) => confirmRound(input),
};
