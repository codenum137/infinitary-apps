import { z } from "zod";
import type { ActionLine } from "./actions";
import { inLanguage } from "./i18n/current";
import * as m from "./i18n/messages.generated";
import { enabledValue } from "./settingValues";

export const warningMemoryLines = {
  "warning-memory-admission": {
    area: "general",
    tier: "yours",
    change: "inf:settings:warning-memory:set",
    current: "inf:settings:warning-memory:get",
    value: z.strictObject({ enabled: z.boolean() }),
    line: inLanguage("en", () => m.settingsGeneralWarningMemoryDescription()),
    toRequest: (value) => [value.enabled],
    readValue: enabledValue,
    done: (value) =>
      value.enabled
        ? m.settingsGeneralWarningMemoryEnabled()
        : m.settingsGeneralWarningMemoryDisabled(),
  },
} satisfies Record<string, ActionLine>;
