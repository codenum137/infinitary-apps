import type { LoadDemand } from "@shared/load";
import type { ComputerResourceReading, ResourceMemory } from "@shared/resources";
import { admissionMemoryUsedBytes, warningRoomEligible } from "./memoryUsed";

export { warningRoomEligible } from "./memoryUsed";

/** Memory kept back from placement and admission: the greater of 512 MiB or 10 percent. */
export function memoryMarginBytes(totalBytes: number): number {
  return Math.max(512 * 1024 ** 2, totalBytes * 0.1);
}

/** The existing placement margins, shared with declared heavy-run admission. */
export function resourceCapacity(
  reading: ComputerResourceReading,
  warningRoom = false,
): LoadDemand | null {
  if (reading.status !== "fresh") return null;
  const { cpu, memory } = reading.observation;
  const used = warningRoomEligible(memory, warningRoom)
    ? admissionMemoryUsedBytes(memory, true)
    : reading.memoryUsedBytes;
  if (used === undefined) return null;
  const usable = memory.totalBytes - used;
  return {
    cpu: cpu.logicalCpus * cpu.idleFraction * 0.8,
    memoryBytes: Math.max(0, Math.floor(usable - memoryMarginBytes(memory.totalBytes))),
  };
}

/** A pressure warning blocks heavy-run admission unless the local policy permits its measured room. */
export function pressureBlocksAdmission(memory: ResourceMemory, warningRoom = false): boolean {
  return (
    memory.memoryPressure === "critical" ||
    (memory.memoryPressure === "warning" && !warningRoomEligible(memory, warningRoom))
  );
}
