import { startConnectionGuard } from "@core/browser/connectionGuard";
import { describe, expect, it } from "vitest";
import { verifyHeliumGuard } from "./verifyHeliumGuard";

describe("the approved Helium startup protection", () => {
  it("accepts the task's real guard and rejects the wrong sign-in", async () => {
    const guard = await startConnectionGuard({ onRefused: () => undefined, listed: () => false });
    try {
      await expect(verifyHeliumGuard(guard)).resolves.toBeUndefined();
      await expect(verifyHeliumGuard({ ...guard, password: "wrong" })).rejects.toThrow();
    } finally {
      guard.close();
    }
  });

  it("rejects a stopped task guard", async () => {
    const guard = await startConnectionGuard({ onRefused: () => undefined, listed: () => false });
    guard.close();
    await expect(verifyHeliumGuard(guard)).rejects.toThrow();
  });
});
