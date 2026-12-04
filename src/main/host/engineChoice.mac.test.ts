import type { HostBrowserOpen, HostBrowserPage } from "@core/host";
import { describe, expect, it } from "vitest";
import { installedEngineOrder, openInEngine } from "./engineChoice";

function task(kept = false): HostBrowserOpen {
  return {
    ...(kept ? { kept: true } : {}),
    viewport: { width: 1280, height: 800 },
    proxy: { host: "127.0.0.1", port: 4141, username: "task", password: "guard" },
    allow: () => true,
    onRefused: () => undefined,
    onDownload: () => undefined,
    onNavigated: () => undefined,
    onLoadFailed: () => undefined,
    onDialog: () => undefined,
    onFileChooser: () => undefined,
    onPicker: () => undefined,
    onPopup: () => undefined,
    onPageError: () => undefined,
    onConsole: () => undefined,
    onNetwork: () => undefined,
    onGone: () => undefined,
    onClosed: () => undefined,
    onAsk: async () => false,
  };
}

describe("the approved task browser replacement", () => {
  it("prefers Helium and keeps Chrome as fallback on macOS", () => {
    expect(installedEngineOrder({}, "darwin")).toEqual(["helium", "chrome"]);
  });

  it("keeps the existing order on other platforms", () => {
    expect(installedEngineOrder({}, "linux")).toEqual(["chrome", "edge"]);
    expect(installedEngineOrder({}, "win32")).toEqual(["chrome", "edge"]);
  });

  it.each([
    { kept: false, unavailable: false, expected: ["helium"] },
    { kept: false, unavailable: true, expected: ["helium", "chrome"] },
    { kept: true, unavailable: false, expected: ["chrome"] },
  ])(
    "chooses the approved engine for kept=$kept and unavailable=$unavailable",
    async ({ kept, unavailable, expected }) => {
      const tried: string[] = [];
      await openInEngine(task(kept), {
        installed: installedEngineOrder({}, "darwin").map((kind) => ({
          kind,
          open: async () => {
            tried.push(kind);
            if (kind === "helium" && unavailable)
              throw Object.assign(new Error("unavailable"), { reason: "not-installed" });
            return { engine: { kind, version: "158.0.8127.107" } } as HostBrowserPage;
          },
        })),
        builtIn: async () => {
          throw new Error("unexpected built-in browser");
        },
        declined: (error) =>
          error instanceof Error && "reason" in error ? { reason: "not-installed" } : undefined,
        log: () => undefined,
      });
      expect(tried).toEqual(expected);
    },
  );
});
