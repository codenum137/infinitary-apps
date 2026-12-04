import { request } from "node:http";
import { GUARD_SIGN_IN_HOST } from "@core/browser/connectionGuard";
import type { HostBrowserProxy } from "@core/host";

export function verifyHeliumGuard(proxy: HostBrowserProxy): Promise<void> {
  return new Promise((resolve, reject) => {
    const authorization = Buffer.from(`${proxy.username}:${proxy.password}`).toString("base64");
    const probe = request({
      host: proxy.host,
      port: proxy.port,
      method: "CONNECT",
      path: `${GUARD_SIGN_IN_HOST}:443`,
      // i18n-exempt: the HTTP proxy authentication scheme
      headers: { "Proxy-Authorization": `Basic ${authorization}` },
    });
    probe.setTimeout(5_000, () => probe.destroy(new Error("Task guard did not answer")));
    probe.on("connect", (response, socket) => {
      socket.destroy();
      if (response.statusCode === 204) resolve();
      else reject(new Error("Task guard refused its sign-in"));
    });
    probe.on("error", reject);
    probe.end();
  });
}
