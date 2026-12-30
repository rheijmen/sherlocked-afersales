// Solo management from the host app (Rik, 2026-12-15: in Settings > Solo, no admin PIN; the IP
// whitelist keeps outsiders out; no menu lock). SumUp Cloud API, checked in the SumUp docs:
//   Create a Reader: POST /v0.1/merchants/{code}/readers { pairing_code, name } -> the reader;
//                    404 "no pending reader for the submitted pairing code" (wrong/expired code, or
//                    the Solo is not logged out / not on Connections > API > Connect).
//   Delete a Reader: DELETE /v0.1/merchants/{code}/readers/{id}; the Solo itself still needs
//                    Connections > API > Disconnect.
// Pure helpers here (tested); the routes call them with the real client. Never logs the API key or
// the pairing code.

import { SumUpApiError, type Reader } from "./client";

/** The code as the Solo shows it: 8-9 letters/digits, case-sensitive (sent exactly as typed). */
export const PAIRING_CODE = /^[A-Za-z0-9]{8,9}$/;

export type PairError = "bad_code" | "bad_name" | "code_unknown" | "refused" | "unreachable";

export function pairInputProblem(code: unknown, name: unknown): PairError | null {
  if (typeof code !== "string" || !PAIRING_CODE.test(code.trim())) return "bad_code";
  if (typeof name !== "string" || !name.trim() || name.trim().length > 40) return "bad_name";
  return null;
}

/** SumUp's answer to a pairing attempt -> what the tablet tells the host. */
export function pairErrorOf(e: unknown): PairError {
  if (e instanceof SumUpApiError) {
    if (e.httpStatus === 404) return "code_unknown";
    if (e.httpStatus === 400 || e.httpStatus === 409 || e.httpStatus === 422) return "refused";
    return "unreachable";
  }
  return "unreachable";
}

/** What the Solo shows while a guest is paying: no unpairing then. */
const BUSY_STATES = new Set(["SELECTING_TIP", "WAITING_FOR_CARD", "WAITING_FOR_PIN", "WAITING_FOR_SIGNATURE"]);
export const checkoutOpen = (state: string | null | undefined) => !!state && BUSY_STATES.has(state);

export type PairDeps = { createReader: (code: string, name: string) => Promise<Reader> };
export type UnpairDeps = { deleteReader: (id: string) => Promise<void>; readerState: (id: string) => Promise<string | null> };

export async function pair(code: string, name: string, deps: PairDeps): Promise<{ ok: true; reader: { id: string; name: string } } | { ok: false; error: PairError }> {
  const problem = pairInputProblem(code, name);
  if (problem) return { ok: false, error: problem };
  try {
    const r = await deps.createReader(code.trim(), name.trim());
    return { ok: true, reader: { id: r.id, name: r.name || name.trim() } };
  } catch (e) {
    return { ok: false, error: pairErrorOf(e) };
  }
}

export async function unpair(id: string, deps: UnpairDeps): Promise<{ ok: true } | { ok: false; error: "checkout_open" | "not_found" | "unreachable" }> {
  if (checkoutOpen(await deps.readerState(id))) return { ok: false, error: "checkout_open" };
  try {
    await deps.deleteReader(id);
    return { ok: true };
  } catch (e) {
    if (e instanceof SumUpApiError && e.httpStatus === 404) return { ok: false, error: "not_found" };
    return { ok: false, error: "unreachable" };
  }
}
