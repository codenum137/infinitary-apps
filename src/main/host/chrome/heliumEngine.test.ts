import { join } from "node:path";
import { startConnectionGuard } from "@core/browser/connectionGuard";
import type { HostBrowserOpen, HostBrowserProxy } from "@core/host";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../../tests/helpers/scratchDirs";
import { chromeArguments, createChromeEngine } from "./chromeEngine";

function taskOpen(proxy: HostBrowserProxy): HostBrowserOpen {
  return {
    viewport: { width: 1280, height: 800 },
    proxy,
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

describe("the approved Helium task browser protections", () => {
  it("routes startup through the guard and overrides Helium's update server", () => {
    const args = chromeArguments(
      "/tmp/infinitary-task-browser",
      "darwin",
      "127.0.0.1:4141",
      "helium",
    );
    expect(args).toContain("--proxy-server=127.0.0.1:4141");
    expect(args).toContain("--proxy-bypass-list=<-loopback>");
    expect(args).toContain("--custom-update-server-url=http://127.0.0.1:9/");
    expect(args).toContain("--use-mock-keychain");
  });

  it("refuses to open when the task guard is stopped", async () => {
    const guard = await startConnectionGuard({ onRefused: () => undefined, listed: () => false });
    guard.close();
    const engine = createChromeEngine({
      browser: "helium",
      executable: () => undefined,
      platform: "darwin",
      profileDir: "/tmp/infinitary-task-browser",
      downloadsDir: "/tmp/infinitary-task-downloads",
      env: () => ({}),
      clipboardText: () => "",
      log: () => undefined,
    });
    await expect(engine.open(taskOpen(guard))).rejects.toMatchObject({
      reason: "would-not-start",
      message: expect.stringContaining("Task guard unavailable"),
    });
  });

  it("does not start a browser when the app stops during build identification", async () => {
    const guard = await startConnectionGuard({ onRefused: () => undefined, listed: () => false });
    const dir = scratchDir("helium-stopped-");
    let identify: ((path: string) => void) | undefined;
    let requested: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      requested = resolve;
    });
    const engine = createChromeEngine({
      browser: "helium",
      executable: () =>
        new Promise<string>((resolve) => {
          identify = resolve;
          requested?.();
        }),
      platform: "darwin",
      profileDir: join(dir, "profile"),
      downloadsDir: join(dir, "downloads"),
      env: () => ({}),
      clipboardText: () => "",
      log: () => undefined,
    });
    try {
      const opening = engine.open(taskOpen(guard));
      await started;
      await engine.stop();
      identify?.(join(dir, "browser"));
      await expect(opening).rejects.toMatchObject({
        reason: "would-not-start",
        message: expect.stringContaining("open was cancelled"),
      });
    } finally {
      guard.close();
    }
  });

  it("refuses a request to use a retained Helium profile", async () => {
    const engine = createChromeEngine({
      browser: "helium",
      executable: () => undefined,
      platform: "darwin",
      profileDir: "/tmp/infinitary-task-browser",
      downloadsDir: "/tmp/infinitary-task-downloads",
      env: () => ({}),
      clipboardText: () => "",
      log: () => undefined,
    });
    const guard = await startConnectionGuard({ onRefused: () => undefined, listed: () => false });
    try {
      await expect(engine.open({ ...taskOpen(guard), kept: true })).rejects.toMatchObject({
        reason: "would-not-start",
        message: expect.stringContaining("does not open kept profiles"),
      });
    } finally {
      guard.close();
    }
  });
});
