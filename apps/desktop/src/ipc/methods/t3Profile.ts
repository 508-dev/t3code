import { T3Catalogue, T3Archive } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { catalogue, archive } from "../../settings/t3Import.ts";

export const t3Catalogue = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.T3_CATALOGUE_CHANNEL,
  payload: Schema.Void,
  result: Schema.NullOr(T3Catalogue),
  handler: Effect.fn("desktop.t3.catalogue")(function* () {
    const env = yield* DesktopEnvironment.DesktopEnvironment;
    return yield* Effect.promise(() => catalogue(env.homeDirectory, env.stateDir));
  }),
});
export const t3Archive = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.T3_ARCHIVE_CHANNEL,
  payload: Schema.Array(Schema.String),
  result: T3Archive,
  handler: Effect.fn("desktop.t3.archive")(function* (projects) {
    const env = yield* DesktopEnvironment.DesktopEnvironment;
    return yield* Effect.promise(() => archive(env.homeDirectory, env.stateDir, projects));
  }),
});
