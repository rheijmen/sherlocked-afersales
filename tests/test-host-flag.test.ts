import { afterEach, describe, expect, it, vi } from "vitest";
import { serverEnv } from "@/lib/env";
import { findHost } from "@/lib/hosts";

// Security review 2026-12-15: in live mode the Test Account exists only with TEST_HOST_ENABLED.
afterEach(() => vi.unstubAllEnvs());

describe("TEST_HOST_ENABLED", () => {
  it("demo always has the test host", async () => {
    vi.stubEnv("DATA_MODE", "demo");
    expect(serverEnv().testHostEnabled).toBe(true);
    expect((await findHost("test"))?.test).toBe(true);
  });
  it("live: off by default, the test host is unknown to every route", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
    vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
    vi.stubEnv("TEST_HOST_ENABLED", "");
    expect(serverEnv().testHostEnabled).toBe(false);
    expect(await findHost("test")).toBeNull();
  });
  it("live: on with TEST_HOST_ENABLED=1", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
    vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
    vi.stubEnv("TEST_HOST_ENABLED", "1");
    expect((await findHost("test"))?.test).toBe(true);
  });
});
