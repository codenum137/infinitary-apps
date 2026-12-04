import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DomUtils, parseDocument } from "htmlparser2";

const EXECUTABLE_DIGEST = "63f45ff70209d5edef2ec3a395ca7fb85f97d29efa62295eabd0881a687b2775";
const FRAMEWORK_DIGEST = "df56f38faceb701faae674f8dbcca1bf9a211936a04c4cc9cea078e1e8de0607";
const FRAMEWORK_VERSION = "158.0.8127.107";

export function matchesHeliumMetadata(xml: string): boolean {
  const document = parseDocument(xml, { xmlMode: true });
  const plist = document.children.find((node) => node.type === "tag" && node.name === "plist");
  if (plist?.type !== "tag") return false;
  const dict = plist.children.find((node) => node.type === "tag" && node.name === "dict");
  if (dict?.type !== "tag") return false;
  const entries = dict.children.filter((node) => node.type === "tag");
  // i18n-exempt: exact values from the verified application's metadata
  const expected = new Map([
    ["CFBundleIdentifier", "net.imput.helium"],
    ["CFBundleShortVersionString", "0.22.6.1"],
    ["CFBundleExecutable", "Helium"],
  ]);
  for (let i = 0; i < entries.length; i += 2) {
    const key = entries[i];
    const value = entries[i + 1];
    if (key?.type !== "tag" || key.name !== "key" || value?.type !== "tag") return false;
    const name = DomUtils.textContent(key);
    if (expected.has(name)) {
      if (value.name !== "string" || DomUtils.textContent(value) !== expected.get(name))
        return false;
      expected.delete(name);
    } else if (
      ["CFBundleIdentifier", "CFBundleShortVersionString", "CFBundleExecutable"].includes(name)
    ) {
      return false;
    }
  }
  return expected.size === 0;
}

async function digest(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function verifyHeliumBuild(executable: string): Promise<boolean> {
  try {
    const contents = dirname(dirname(executable));
    const metadata = await readFile(join(contents, "Info.plist"), "utf8");
    if (!matchesHeliumMetadata(metadata) || (await digest(executable)) !== EXECUTABLE_DIGEST)
      return false;
    // i18n-exempt: exact path inside the verified application's bundle
    const framework = join(
      contents,
      "Frameworks",
      "Helium Framework.framework",
      "Versions",
      FRAMEWORK_VERSION,
      "Helium Framework",
    );
    return (await digest(framework)) === FRAMEWORK_DIGEST;
  } catch {
    return false;
  }
}
