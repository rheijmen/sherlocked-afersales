// Reader administration: pairing, unpairing and the menu lock.
// These change account/device state: run them only from an admin action
// (never from the host flow), and only with Rik's OK for the real Solos.
//
// Procedures (SumUp Cloud API guide, https://developer.sumup.com/terminal-payments/cloud-api/):
//   Pair:   Solo: Settings > About > Log out; Connections > Wi-Fi; Connections > API > Connect.
//           Read the code (8-9 chars; ours showed 9), valid 5 minutes -> pairReader().
//           Then lockMenu() right away.
//   Unpair: unlockMenu() first (the API cannot reach a deleted reader, and a locked
//           menu blocks the physical disconnect), then DELETE the reader, then on the
//           Solo: Connections > API > Disconnect. Log back in for POS use.

import { SumUpApiError, type Reader, type SumUpClient } from "./client";

const PASSCODE = /^\d{4}$/;

export class ReaderAdmin {
  constructor(private readonly client: SumUpClient) {}

  /** Pairs a logged-out Solo. Name should say where it lives, e.g. "Beurs hostdesk". */
  async pairReader(pairingCode: string, name: string): Promise<Reader> {
    const code = pairingCode.trim(); // do not change case: send exactly what the Solo shows
    if (!/^[A-Za-z0-9]{8,9}$/.test(code)) throw new Error("pairing code must be 8-9 letters/digits as shown on the Solo");
    if (!name.trim()) throw new Error("reader name is required");
    return this.client.createReader(code, name.trim());
  }

  /**
   * Enables the menu lock (Solo firmware 3.3.44.0+, reader online).
   * passcode: 4 digits, from an env var (e.g. SUMUP_MENU_LOCK_PASSCODE), never hard-coded.
   */
  async lockMenu(readerId: string, passcode: string): Promise<void> {
    if (!PASSCODE.test(passcode)) throw new Error("menu lock passcode must be exactly 4 digits");
    await this.wrap(() => this.client.updateMenuLock(readerId, { enabled: true, passcode }));
  }

  /** Disables the menu lock. The passcode stays stored on the reader for next time. */
  async unlockMenu(readerId: string): Promise<void> {
    await this.wrap(() => this.client.updateMenuLock(readerId, { enabled: false }));
  }

  /** Changes the passcode without changing enabled/disabled. */
  async changeMenuPasscode(readerId: string, passcode: string): Promise<void> {
    if (!PASSCODE.test(passcode)) throw new Error("menu lock passcode must be exactly 4 digits");
    await this.wrap(() => this.client.updateMenuLock(readerId, { passcode }));
  }

  async isMenuLocked(readerId: string): Promise<boolean | undefined> {
    return this.wrap(() => this.client.getMenuLockEnabled(readerId));
  }

  /**
   * API half of unpairing. Tries to unlock the menu first so the Solo can be
   * disconnected physically afterwards; continues if the reader is offline.
   * Returns what still has to happen on the device.
   */
  async unpairReader(readerId: string): Promise<{ menuUnlocked: boolean; deviceStep: string }> {
    let menuUnlocked = false;
    try {
      await this.unlockMenu(readerId);
      menuUnlocked = true;
    } catch {
      menuUnlocked = false; // offline or unsupported: the passcode is needed on the device
    }
    await this.client.deleteReader(readerId);
    return {
      menuUnlocked,
      deviceStep: menuUnlocked
        ? "On the Solo: Connections > API > Disconnect, then log in again for POS use."
        : "On the Solo: open the menu with the 4-digit passcode, Connections > API > Disconnect, then log in again.",
    };
  }

  private async wrap<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof SumUpApiError && e.httpStatus === 422) {
        // UNSUPPORTED_DEVICE_MODEL (not a Solo), UNSUPPORTED_FIRMWARE_VERSION (< 3.3.44.0), READER_OFFLINE.
        throw new Error(`menu lock not applied: ${e.type ?? "422"}${e.detail ? ` (${e.detail})` : ""}`);
      }
      throw e;
    }
  }
}
