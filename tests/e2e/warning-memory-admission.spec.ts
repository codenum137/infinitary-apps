import { expect, test } from "@playwright/test";
import { THIS_DESKTOP } from "./desktop";
import { launchApp } from "./launch";
import { settingRow } from "./settings";
import { MAC_ONLY_TAG } from "./tags";
import { pressKey } from "./windowKeys";

test("the captain can enable warning admission by keyboard and keep it across a restart", {
  tag: MAC_ONLY_TAG,
}, async () => {
  test.skip(THIS_DESKTOP.keys !== "mac", "This setting is available on the local Mac.");
  const launched = await launchApp();
  const { userDataDir, homeDir } = launched;
  try {
    const { page } = launched;
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const control = settingRow(page, "warning-memory-admission").getByRole("switch");
    await expect(control).not.toBeChecked();
    for (
      let step = 0;
      step < 40 && !(await control.evaluate((element) => element === document.activeElement));
      step++
    ) {
      await page.keyboard.press("Tab");
    }
    await expect(control).toBeFocused();
    await page.keyboard.press("Space");
    await expect(control).toBeChecked();
  } finally {
    await launched.close();
  }
  const restarted = await launchApp({ userDataDir, homeDir });
  try {
    await restarted.page.getByRole("button", { name: "Settings", exact: true }).click();
    const control = settingRow(restarted.page, "warning-memory-admission").getByRole("switch");
    await expect(control).toBeChecked();
    await pressKey(control, "Space");
    await expect(control).not.toBeChecked();
  } finally {
    await restarted.close();
  }
});
