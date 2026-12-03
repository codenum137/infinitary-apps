import { join } from "node:path";
import { RESOURCE_MAX_AGE_MS, type ResourceObservation } from "@shared/resources";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  evaluatePlacement,
  type PlacementCandidate,
  resolvePlacementRequirements,
} from "../routing/placementEngine";
import { LoadLine } from "./loadLine";
import { admissionMemoryUsedBytes, memoryUsedBytes } from "./memoryUsed";
import { processesFromPs } from "./processResources";

// The Mac memory values are recorded; the pressure state exercises the approved warning scenario.
const memory = {
  totalBytes: 25_769_803_776,
  freeBytes: 12_451 * 16_384,
  speculativeBytes: 3_279 * 16_384,
  inactiveBytes: 553_947 * 16_384,
  purgeableBytes: 23_061 * 16_384,
  fileBackedBytes: 353_399 * 16_384,
  memoryPressure: "warning" as const,
};
const observation: Extract<ResourceObservation, { status: "sampled" }> = {
  epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
  sequence: 1,
  status: "sampled",
  sampleMs: 2000,
  cpu: { logicalCpus: 10, idleFraction: 0.77 },
  memory,
};
const candidate: PlacementCandidate = {
  computerId: null,
  inReach: true,
  workEnabled: true,
  system: "macos",
  chip: "arm64",
  tools: { git: "available" },
  projectAccess: "available",
  physicalComputerId: "a".repeat(64),
  resources: { status: "fresh", ageMs: 50, observation, memoryUsedBytes: 25_769_803_776 },
  model: {
    result: {
      choice: { provider: "anthropic-claude", id: "claude-opus-5-5" },
      bucket: "high",
      rule: "R1a",
    },
    reasons: [],
    preferenceRank: 0,
    requiresReasoningWait: false,
  },
};

describe("The approved warning-only admission setting", () => {
  it("keeps the ordinary usage reading and counts only reclaimable memory for admission", () => {
    expect(memoryUsedBytes(memory)).toBe(25_769_803_776);
    expect(admissionMemoryUsedBytes(memory, false)).toBe(25_769_803_776);
    expect(admissionMemoryUsedBytes(memory, true)).toBe(19_397_885_952);
    expect(admissionMemoryUsedBytes({ ...memory, memoryPressure: "critical" }, true)).toBe(
      25_769_803_776,
    );
  });

  it("lets Automatic choose this Mac only when the warning setting is enabled and room fits", () => {
    const requirements = resolvePlacementRequirements({
      home: { system: "macos", chip: "arm64" },
      workingCopy: true,
    });
    const evaluate = (warningRoom: boolean) =>
      evaluatePlacement({ requirements, candidates: [candidate], reservations: [], warningRoom });
    expect(evaluate(false).status).not.toBe("chosen");
    expect(evaluate(true).status).toBe("chosen");
    const red = {
      ...candidate,
      resources: {
        status: "fresh" as const,
        ageMs: 50,
        observation: { ...observation, memory: { ...memory, memoryPressure: "critical" as const } },
        memoryUsedBytes: memory.totalBytes,
      },
    };
    expect(
      evaluatePlacement({ requirements, candidates: [red], reservations: [], warningRoom: true })
        .status,
    ).not.toBe("chosen");
  });

  it("still requires fresh readings and subtracts existing reservations", () => {
    const requirements = resolvePlacementRequirements({
      home: { system: "macos", chip: "arm64" },
      workingCopy: true,
    });
    const stale: PlacementCandidate = {
      ...candidate,
      resources: {
        status: "fresh",
        observation,
        memoryUsedBytes: memory.totalBytes,
        ageMs: RESOURCE_MAX_AGE_MS + 1,
      },
    };
    expect(
      evaluatePlacement({ requirements, candidates: [stale], reservations: [], warningRoom: true })
        .status,
    ).not.toBe("chosen");
    expect(
      evaluatePlacement({
        requirements,
        candidates: [candidate],
        reservations: [
          {
            orderId: "waiting-work",
            physicalComputerId: "a".repeat(64),
            demand: { cpu: 1, memoryBytes: 4 * 1024 ** 3 },
          },
        ],
        warningRoom: true,
      }).status,
    ).not.toBe("chosen");
  });

  it("keeps a paired user on the same Mac under the original warning protection", () => {
    const requirements = resolvePlacementRequirements({
      home: { system: "macos", chip: "arm64" },
      workingCopy: true,
    });
    const paired = { ...candidate, computerId: "paired" };
    const decision = evaluatePlacement({
      requirements,
      candidates: [candidate, paired],
      reservations: [],
      warningRoom: true,
    });
    expect(decision.chosen?.computerId).toBeNull();
    expect(
      decision.candidates.find((row) => row.computerId === "paired")?.remaining?.memoryBytes,
    ).toBe(0);
  });

  it("does not relax warning pressure on a different physical computer", () => {
    const requirements = resolvePlacementRequirements({
      home: { system: "macos", chip: "arm64" },
      workingCopy: true,
    });
    const remote = { ...candidate, computerId: "remote", physicalComputerId: "b".repeat(64) };
    const localUnavailable = { ...candidate, inReach: false };
    const decision = evaluatePlacement({
      requirements,
      candidates: [localUnavailable, remote],
      reservations: [],
      warningRoom: true,
    });
    expect(decision.status).not.toBe("chosen");
  });

  it("waits when a fitting warning sample expires while moving runs leave the line", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    const clock = { now: 0 };
    let enabled = false;
    let moving = false;
    let expireOnChange = false;
    const line = new LoadLine({
      stateFile: join(scratchDir("warning-cleanup-expiry-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => enabled,
      moving: (taskId) => moving && taskId === "moving",
      overridden: (taskId) => taskId === "override",
      now: () => clock.now,
      changed: () => {
        if (expireOnChange) clock.now = RESOURCE_MAX_AGE_MS + 1;
      },
    });
    try {
      line.observe(observation, rows, 0);
      const demand = { cpu: 1, memoryBytes: 1024 ** 3 };
      expect((await line.forTask("moving").claim({ pid: 118, demand })).state).toBe("waiting");
      expect((await line.forTask("fitting").claim({ pid: 119, demand })).state).toBe("waiting");
      enabled = true;
      moving = true;
      clock.now = RESOURCE_MAX_AGE_MS;
      expireOnChange = true;
      line.reconsider();
      expect(
        line.snapshot().runs.map(({ taskId, state, reason }) => ({ taskId, state, reason })),
      ).toEqual([{ taskId: "fitting", state: "waiting", reason: "unavailable" }]);
      expect((await line.forTask("override").claim({ pid: 118, demand })).state).toBe("running");
    } finally {
      line.dispose();
    }
  });

  it("does not switch to installed memory when a warning sample expires during admission", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    let enabled = false;
    let crossing = false;
    let reads = 0;
    const line = new LoadLine({
      stateFile: join(scratchDir("warning-expiry-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => enabled,
      now: () =>
        crossing && ++reads > 2 ? RESOURCE_MAX_AGE_MS + 1 : crossing ? RESOURCE_MAX_AGE_MS : 0,
    });
    try {
      line.observe(observation, rows, 0);
      expect(
        (
          await line
            .forTask("large")
            .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 4 * 1024 ** 3 } })
        ).state,
      ).toBe("waiting");
      enabled = true;
      crossing = true;
      line.reconsider();
      expect(line.snapshot().runs.find((run) => run.taskId === "large")?.state).toBe("waiting");
    } finally {
      line.dispose();
    }
  });

  it("uses one warning sample to explain a wait when the reading expires during snapshot", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    let crossing = false;
    let reads = 0;
    const line = new LoadLine({
      stateFile: join(scratchDir("warning-snapshot-expiry-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => false,
      now: () =>
        crossing && ++reads > 1 ? RESOURCE_MAX_AGE_MS + 1 : crossing ? RESOURCE_MAX_AGE_MS : 0,
    });
    try {
      line.observe(observation, rows, 0);
      expect(
        (
          await line
            .forTask("waiting")
            .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 1024 ** 3 } })
        ).state,
      ).toBe("waiting");
      crossing = true;
      expect(line.snapshot().runs.find((run) => run.taskId === "waiting")?.reason).toBe("pressure");
    } finally {
      line.dispose();
    }
  });

  it("keeps an explicit override on the ordinary credit path when warning room is too small", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    const line = new LoadLine({
      stateFile: join(scratchDir("warning-override-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => true,
      overridden: (taskId) => taskId === "override",
    });
    try {
      line.observe(observation, rows);
      expect(
        (
          await line
            .forTask("override")
            .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 4 * 1024 ** 3 } })
        ).state,
      ).toBe("running");
      const unread = {
        ...observation,
        sequence: 2,
        memory: {
          ...memory,
          memoryPressure: undefined,
          fileBackedBytes: memory.fileBackedBytes + 2 * 1024 ** 3,
        },
      };
      line.observe(unread, rows);
      line.observe(
        {
          ...unread,
          sequence: 3,
          memory: { ...unread.memory, fileBackedBytes: unread.memory.fileBackedBytes - 1024 ** 3 },
        },
        rows,
      );
      expect(
        (await line.forTask("next").claim({ pid: 119, demand: { cpu: 1, memoryBytes: 1024 ** 3 } }))
          .state,
      ).toBe("running");
    } finally {
      line.dispose();
    }
  });

  it("credits the newer run first when an earlier warning run receives its baseline later", async () => {
    const rows = processesFromPs(
      "    1 0 1 2:01.03 23008 Tue Oct 27 11:03:29 2026\n  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    let enabled = true;
    const options = {
      stateFile: join(scratchDir("warning-order-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => enabled,
    };
    let line = new LoadLine(options);
    try {
      line.observe(observation, rows);
      expect(
        (
          await line
            .forTask("older")
            .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 512 * 1024 ** 2 } })
        ).state,
      ).toBe("running");
      enabled = false;
      const unread = {
        ...observation,
        sequence: 2,
        memory: { ...memory, memoryPressure: undefined },
      };
      line.observe(unread, rows);
      expect(
        (
          await line
            .forTask("newer")
            .claim({ pid: 119, demand: { cpu: 1, memoryBytes: 1024 ** 3 } })
        ).state,
      ).toBe("running");
      line.dispose();
      line = new LoadLine(options);
      line.observe(unread, rows);
      const normal = {
        ...observation,
        sequence: 3,
        memory: {
          ...memory,
          memoryPressure: "normal" as const,
          inactiveBytes:
            memory.purgeableBytes + memory.fileBackedBytes + 1024 ** 3 - memory.speculativeBytes,
        },
      };
      line.observe(normal, rows);
      line.observe(
        {
          ...normal,
          sequence: 4,
          memory: {
            ...normal.memory,
            inactiveBytes: normal.memory.inactiveBytes - 2 * 1024 ** 3,
            fileBackedBytes: normal.memory.fileBackedBytes - 1024 ** 3,
          },
        },
        rows,
      );
      expect(
        (
          await line
            .forTask("next")
            .claim({ pid: 1, demand: { cpu: 1, memoryBytes: 2_500_000_000 } })
        ).state,
      ).toBe("running");
    } finally {
      line.dispose();
    }
  });

  it("preserves outside-memory credit for ordinary runs when Mac pressure is unavailable", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    const line = new LoadLine({
      stateFile: join(scratchDir("ordinary-baseline-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => false,
    });
    try {
      const unread = { ...observation, memory: { ...memory, memoryPressure: undefined } };
      line.observe(unread, rows);
      expect(
        (
          await line
            .forTask("model")
            .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 1024 ** 3 } })
        ).state,
      ).toBe("running");
      line.observe(
        {
          ...unread,
          sequence: 2,
          memory: { ...unread.memory, fileBackedBytes: unread.memory.fileBackedBytes - 1024 ** 3 },
        },
        rows,
      );
      expect(
        (
          await line
            .forTask("next")
            .claim({ pid: 119, demand: { cpu: 1, memoryBytes: 2 * 1024 ** 3 } })
        ).state,
      ).toBe("running");
    } finally {
      line.dispose();
    }
  });

  it("uses the first normal sample as the outside-memory baseline after warning admission is switched off", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    let enabled = true;
    const options = {
      stateFile: join(scratchDir("warning-baseline-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => enabled,
    };
    let line = new LoadLine(options);
    try {
      line.observe(observation, rows);
      expect(
        (
          await line
            .forTask("model")
            .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 3 * 1024 ** 3 } })
        ).state,
      ).toBe("running");
      enabled = false;
      line.reconsider();
      line.dispose();
      line = new LoadLine(options);
      line.observe(observation, rows);
      line.observe(
        { ...observation, sequence: 2, memory: { ...memory, memoryPressure: undefined } },
        rows,
      );
      const normal = {
        ...observation,
        sequence: 3,
        memory: { ...memory, memoryPressure: "normal" as const },
      };
      line.observe(normal, rows);
      line.observe(
        {
          ...normal,
          sequence: 4,
          memory: { ...normal.memory, inactiveBytes: normal.memory.inactiveBytes - 1024 ** 3 },
        },
        rows,
      );
      expect(
        (
          await line
            .forTask("next")
            .claim({ pid: 119, demand: { cpu: 1, memoryBytes: 2_600_000_000 } })
        ).state,
      ).toBe("running");
    } finally {
      line.dispose();
    }
  });

  it("admits a fitting first run under warning, without the lone-run exception for a run that exceeds measured room", async () => {
    const rows = processesFromPs(
      "  118 1 118 1:17.87 45040 Tue Oct 27 11:03:36 2026\n  119 1 119 0:01.46 6320 Tue Oct 27 11:03:36 2026\n",
    );
    if (!rows) throw new Error("Recorded process rows could not be read");
    let enabled = false;
    const line = new LoadLine({
      stateFile: join(scratchDir("warning-admission-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => enabled,
    });
    try {
      line.observe(observation, rows);
      const small = await line
        .forTask("small")
        .claim({ pid: 118, demand: { cpu: 1, memoryBytes: 1024 ** 3 } });
      expect(small.state).toBe("waiting");
      enabled = true;
      line.reconsider();
      expect(line.snapshot().runs.find((run) => run.taskId === "small")?.state).toBe("running");
      enabled = false;
      line.reconsider();
      expect(line.snapshot().runs.find((run) => run.taskId === "small")?.state).toBe("running");
    } finally {
      line.dispose();
    }
    const largeLine = new LoadLine({
      stateFile: join(scratchDir("warning-admission-large-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => true,
    });
    try {
      largeLine.observe(observation, rows);
      const large = await largeLine
        .forTask("large")
        .claim({ pid: 119, demand: { cpu: 1, memoryBytes: 4 * 1024 ** 3 } });
      expect(large.state).toBe("waiting");
      await expect(
        largeLine
          .forTask("too-large")
          .claim({ pid: 118, demand: { cpu: 1, memoryBytes: memory.totalBytes } }),
      ).rejects.toThrow();
    } finally {
      largeLine.dispose();
    }
    const redLine = new LoadLine({
      stateFile: join(scratchDir("critical-admission-"), "holds.json"),
      processes: async () => rows,
      groupExists: () => true,
      warningRoom: () => true,
    });
    try {
      redLine.observe({ ...observation, memory: { ...memory, memoryPressure: "critical" } }, rows);
      expect(
        (
          await redLine
            .forTask("red")
            .claim({ pid: 119, demand: { cpu: 1, memoryBytes: 1024 ** 3 } })
        ).state,
      ).toBe("waiting");
    } finally {
      redLine.dispose();
    }
  });
});
