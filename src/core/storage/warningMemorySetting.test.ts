import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { openDatabase } from "./db";
import { SettingsStore } from "./settingsStore";

it("keeps the approved warning setting across restart and falls back to original protection for invalid records", () => {
  const dir = scratchDir("warning-memory-setting-");
  let db = openDatabase(dir);
  expect(new SettingsStore(db).getWarningMemoryAdmission()).toBe(false);
  new SettingsStore(db).setWarningMemoryAdmission(true);
  db.close();
  db = openDatabase(dir);
  expect(new SettingsStore(db).getWarningMemoryAdmission()).toBe(true);
  db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(
    '"invalid"',
    "warning-memory-admission",
  );
  expect(new SettingsStore(db).getWarningMemoryAdmission()).toBe(false);
  db.close();
});
