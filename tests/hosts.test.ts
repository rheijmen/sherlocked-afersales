import { describe, expect, it } from "vitest";
import { hostsFromL1nda } from "@/lib/hosts";

describe("hosts from L1NDA", () => {
  it("lists all active employees, rostered today first, test account on top, stable ids", () => {
    const hosts = hostsFromL1nda(
      [
        { id: 7, full_name: "Zoë  de Vries", status: "ACTIVE" },
        { id: 3, first_name: "Bram", last_name: "Aalders", status: "ACTIVE" },
        { id: 9, full_name: "Old Timer", status: "ARCHIVED" },
        { id: 5, full_name: "Anna Bakker", status: "ACTIVE" },
      ],
      new Set([7]),
    );
    expect(hosts[0].test).toBe(true);
    expect(hosts.slice(1)).toEqual([
      { id: "l1nda-7", name: "Zoë de Vries", today: true },
      { id: "l1nda-5", name: "Anna Bakker" },
      { id: "l1nda-3", name: "Bram Aalders" },
    ]);
  });
});
