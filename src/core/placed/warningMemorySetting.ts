import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** This computer's choice stays outside the database carried by a home move. */
export class WarningMemorySetting {
  private enabled: boolean;

  constructor(private readonly file: string) {
    try {
      this.enabled = JSON.parse(readFileSync(file, "utf8")) === true;
    } catch {
      this.enabled = false;
    }
  }

  get(): boolean {
    return this.enabled;
  }

  set(enabled: boolean): boolean {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temporary = `${this.file}.new`;
    writeFileSync(temporary, JSON.stringify(enabled), { mode: 0o600 });
    renameSync(temporary, this.file);
    this.enabled = enabled;
    return enabled;
  }
}
