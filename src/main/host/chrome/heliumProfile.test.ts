import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../../tests/helpers/scratchDirs";
import { prepareHeliumProfile } from "./heliumProfile";

describe("the approved Helium task browser update control", () => {
  it("creates a fresh profile with Helium browser updates disabled", async () => {
    const profile = scratchDir("helium-profile-");
    await prepareHeliumProfile(profile);
    expect(JSON.parse(await readFile(join(profile, "Default", "Preferences"), "utf8"))).toEqual({
      helium: { services: { browser_updates: false } },
    });
  });

  it("preserves a profile that already disables browser updates", async () => {
    const profile = scratchDir("helium-profile-");
    const directory = join(profile, "Default");
    const preferences = join(directory, "Preferences");
    const saved = '{"helium":{"services":{"browser_updates":false}},"profile":{"name":"Task"}}';
    await mkdir(directory);
    await writeFile(preferences, saved);
    await prepareHeliumProfile(profile);
    expect(await readFile(preferences, "utf8")).toBe(saved);
  });

  it.each([
    '{"helium":{"services":{"browser_updates":true}}}',
    '{"profile":{"name":"Task"}}',
    "not json",
  ])("refuses an existing profile without a provably disabled updater: %s", async (saved) => {
    const profile = scratchDir("helium-profile-");
    const directory = join(profile, "Default");
    const preferences = join(directory, "Preferences");
    await mkdir(directory);
    await writeFile(preferences, saved);
    await expect(prepareHeliumProfile(profile)).rejects.toThrow();
    expect(await readFile(preferences, "utf8")).toBe(saved);
  });
});
