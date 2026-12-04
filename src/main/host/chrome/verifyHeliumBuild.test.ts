import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchesHeliumMetadata } from "./verifyHeliumBuild";

const metadata = readFileSync("tests/fixtures/helium/info-0.22.6.1.plist", "utf8");

describe("the approved Helium build identity", () => {
  it("recognizes the metadata of the locally tested Helium release", () => {
    expect(matchesHeliumMetadata(metadata)).toBe(true);
  });

  it.each([
    ["net.imput.helium", "net.imput.other"],
    ["0.22.6.1", "0.22.6.2"],
    [
      "<key>CFBundleExecutable</key>\n\t<string>Helium</string>",
      "<key>CFBundleExecutable</key>\n\t<string>Other</string>",
    ],
  ])("rejects a changed identity field %s", (original, changed) => {
    const modified = metadata.replace(original, changed);
    expect(modified).not.toBe(metadata);
    expect(matchesHeliumMetadata(modified)).toBe(false);
  });
});
