import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { listRecord } from "../homeMove/record";
import { WarningMemorySetting } from "../placed/warningMemorySetting";
import { openDatabase } from "./db";

it("keeps the approved local warning setting across restart without carrying it to a new home", () => {
  const source = scratchDir("warning-memory-source-");
  const destination = scratchDir("warning-memory-destination-");
  const path = join(source, "load", "warning-memory.json");
  expect(new WarningMemorySetting(path).get()).toBe(false);
  new WarningMemorySetting(path).set(true);
  expect(new WarningMemorySetting(path).get()).toBe(true);
  openDatabase(source).close();
  for (const entry of listRecord(source, null)) {
    const target = join(destination, entry.path);
    mkdirSync(join(target, ".."), { recursive: true });
    copyFileSync(entry.abs, target);
  }
  expect(new WarningMemorySetting(join(destination, "load", "warning-memory.json")).get()).toBe(
    false,
  );
  writeFileSync(path, '"invalid"');
  expect(new WarningMemorySetting(path).get()).toBe(false);
});
