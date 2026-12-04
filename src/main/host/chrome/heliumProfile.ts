import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

function updatesDisabled(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const helium = (value as Record<string, unknown>).helium;
  if (!helium || typeof helium !== "object") return false;
  const services = (helium as Record<string, unknown>).services;
  if (!services || typeof services !== "object") return false;
  return (services as Record<string, unknown>).browser_updates === false;
}

export async function prepareHeliumProfile(profileDir: string): Promise<void> {
  const directory = join(profileDir, "Default");
  // i18n-exempt: Chromium's profile file name
  const preferences = join(directory, "Preferences");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(
      preferences,
      JSON.stringify({ helium: { services: { browser_updates: false } } }),
      { flag: "wx", mode: 0o600 },
    );
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const saved: unknown = JSON.parse(await readFile(preferences, "utf8"));
  if (!updatesDisabled(saved)) throw new Error("Helium updates are not disabled in this profile");
}
