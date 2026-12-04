import { watch } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startConnectionGuard } from "@core/browser/connectionGuard";
import type { HostBrowserOpen } from "@core/host";
import { hostEnv } from "@core/hostEnv";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../../tests/helpers/scratchDirs";
import { createChromeEngine } from "./chromeEngine";

describe("the approved Helium startup fallback", () => {
  it.each(["refuses", "times out"])(
    "ends a browser that %s during private setup before reporting failure",
    async (behavior) => {
      const dir = scratchDir("helium-start-");
      const executable = join(dir, "browser");
      const pidFile = join(dir, "child.pid");
      const readyFile = join(dir, "setup-ready");
      const source = `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
const out = fs.createWriteStream(null, { fd: 4 });
fs.createReadStream(null, { fd: 3 }).on('data', chunk => {
  for (const text of chunk.toString().split('\\0').filter(Boolean)) {
    const message = JSON.parse(text);
    if (message.method !== 'Browser.getVersion' && ${JSON.stringify(behavior)} === 'times out') {
      fs.writeFileSync(${JSON.stringify(readyFile)}, 'ready');
      continue;
    }
    const answer = message.method === 'Browser.getVersion'
      ? { id: message.id, result: { product: 'Chrome/158.0.8127.107' } }
      : { id: message.id, error: { code: -32000, message: 'setup refused' } };
    out.write(JSON.stringify(answer) + '\\0');
  }
});
`;
      await writeFile(executable, source, { mode: 0o700 });
      const guard = await startConnectionGuard({ onRefused: () => undefined, listed: () => false });
      const engine = createChromeEngine({
        browser: "helium",
        executable: () => executable,
        platform: "darwin",
        profileDir: join(dir, "profile"),
        downloadsDir: join(dir, "downloads"),
        env: () => hostEnv(),
        clipboardText: () => "",
        log: () => undefined,
      });
      const open: HostBrowserOpen = {
        viewport: { width: 1280, height: 800 },
        proxy: guard,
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
      let pid: number | undefined;
      let cleanupFailure: unknown;
      let checkedDead = false;
      let ready: (() => void) | undefined;
      const setupReady = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const watcher = watch(dir, (_event, name) => {
        if (name === "setup-ready") ready?.();
      });
      try {
        if (behavior === "times out") vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const opening = engine.open(open).catch((error: unknown) => error);
        if (behavior === "times out") {
          await setupReady;
          await vi.advanceTimersToNextTimerAsync();
        }
        const failure: unknown = await opening;
        pid = Number(await readFile(pidFile, "utf8"));
        expect(failure).toMatchObject({
          reason: "would-not-start",
          ...(behavior === "times out"
            ? { message: expect.stringContaining("did not prepare") }
            : {}),
        });
        const child = pid;
        expect(() => process.kill(child, 0)).toThrow();
        checkedDead = true;
      } finally {
        vi.useRealTimers();
        watcher.close();
        if (!checkedDead)
          pid ??= await readFile(pidFile, "utf8")
            .then(Number)
            .catch(() => undefined);
        if (!checkedDead && pid) {
          try {
            process.kill(pid, "SIGKILL");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") cleanupFailure = error;
          }
        }
        await engine.stop();
        guard.close();
      }
      if (cleanupFailure) throw cleanupFailure;
    },
  );
});
