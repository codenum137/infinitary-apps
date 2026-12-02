import type { Card } from "@shared/cards";
import {
  type ComputerResourcesView,
  FSEVENTSD_AUTO_OFF_ORDER,
  FSEVENTSD_RESTART_ORDER,
  fseventsdAutoOffResultSchema,
  fseventsdRestartResultSchema,
} from "@shared/resources";
import { FSEVENTSD_AUTO_RESTART } from "../connection/cardCompatibility";
import { listsChange } from "../connection/contractChanges";
import type { HostOps } from "../orchestrator/hostOps";
import type { StandIns } from "../standIns";
import type { SettingsStore } from "../storage/settingsStore";
import { fseventsdHelperPath } from "./fseventsdAutoRestart";
import { FseventsdCards } from "./fseventsdCards";
import { FseventsdOffCards } from "./fseventsdOffCards";
import { requestAutoRestartOff, requestFseventsdRestart } from "./fseventsdRestart";
import type { WorkDevices } from "./workDevices";

type FseventsdOptions = ConstructorParameters<typeof FseventsdCards>[0];

/**
 * The home's file change service cards: the restart card and, when Computer
 * cleanup goes off, the card that offers to remove each opted-in Mac's automatic
 * restart (docs/fseventsd.md). Answers the observer each resource view goes to.
 */
export function startFseventsdCards(deps: {
  homeName: string;
  raise: FseventsdOptions["raise"];
  withdraw: (id: string) => void;
  chosen: (id: string) => string | undefined;
  existing: Iterable<Card>;
  hostOps: Pick<HostOps, "setFseventsd" | "setFseventsdOff">;
  settings: SettingsStore;
  watched: () => boolean;
  inFrontOf: (computerId: string | null) => boolean;
  standIns: Pick<StandIns, "isolatedResources" | "fseventsdFixture" | "fseventsdFixturePrompt">;
  app: Parameters<typeof fseventsdHelperPath>[0];
  workDevices: Pick<WorkDevices, "ask" | "version">;
}): (view: ComputerResourcesView) => void {
  const { settings, standIns, workDevices } = deps;
  const fileEvents = new FseventsdCards({
    homeName: deps.homeName,
    raise: deps.raise,
    chosen: deps.chosen,
    pending: (id) => settings.fseventsdRestartPending(id),
    keepPending: (id, incident) => settings.setFseventsdRestartPending(id, incident),
    autoNoted: (id) => settings.fseventsdAutoNoted(id),
    keepAutoNoted: (id, at) => settings.setFseventsdAutoNoted(id, at),
    withdraw: deps.withdraw,
    watched: deps.watched,
    inFrontOf: deps.inFrontOf,
    restart: async (computerId, { pid, started }, automatic) => {
      if (computerId === null) {
        if (standIns.isolatedResources && !standIns.fseventsdFixture) return "failed";
        return requestFseventsdRestart(
          { pid, started },
          standIns.fseventsdFixture,
          standIns.fseventsdFixturePrompt,
          automatic ? fseventsdHelperPath(deps.app) : undefined,
        );
      }
      const raw = await workDevices.ask(
        computerId,
        FSEVENTSD_RESTART_ORDER,
        automatic ? [{ pid, started }, { automatic: true }] : [{ pid, started }],
      );
      return fseventsdRestartResultSchema.parse(raw);
    },
  });
  const automaticOff = new FseventsdOffCards({
    homeName: deps.homeName,
    raise: deps.raise,
    chosen: deps.chosen,
    withdraw: deps.withdraw,
    watched: deps.watched,
    optedIn: () => settings.fseventsdOptedIn(),
    keepOptedIn: (id, name) => settings.setFseventsdOptedIn(id, name),
    canTurnOff: (id) =>
      id === null || listsChange(workDevices.version(id)?.changes, FSEVENTSD_AUTO_RESTART),
    inFrontOf: deps.inFrontOf,
    turnOff: async (computerId) => {
      if (computerId !== null)
        return fseventsdAutoOffResultSchema.parse(
          await workDevices.ask(computerId, FSEVENTSD_AUTO_OFF_ORDER, []),
        );
      if (standIns.isolatedResources && !standIns.fseventsdFixture) return "failed";
      return requestAutoRestartOff(
        fseventsdHelperPath(deps.app),
        standIns.fseventsdFixture,
        standIns.fseventsdFixturePrompt,
      );
    },
  });
  const existing = [...deps.existing];
  fileEvents.restore(existing);
  automaticOff.restore(existing);
  deps.hostOps.setFseventsd(fileEvents);
  deps.hostOps.setFseventsdOff(automaticOff);
  return (view) => {
    fileEvents.observe(view);
    automaticOff.observe(view);
  };
}
