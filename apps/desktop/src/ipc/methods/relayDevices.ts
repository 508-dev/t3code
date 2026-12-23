import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Path from "effect/Path";
import { RelayDevice, RelayDeviceAction } from "@t3tools/contracts";
import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { desktop } from "../../../vendor/relay/desktop.mjs";
import type { desktop as createConnector } from "../../../vendor/relay/desktop.d.mts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { RELAY_DEVICES_CHANNEL } from "../channels.ts";

class RelayRequestError extends Schema.TaggedError<RelayRequestError>()("RelayRequestError", {}) {}

export const installRelayDevices = Effect.fn("desktop.ipc.installRelayDevices")(function* () {
  if ((yield* HostProcess.Platform) !== "darwin") return;
  const path = yield* Path.Path;
  const ipc = yield* DesktopIpc.DesktopIpc;
  const devices: ReturnType<typeof createConnector> = yield* Effect.acquireRelease(
    Effect.sync(() =>
      desktop(path.join(Electron.app.getPath("userData"), "relay-devices"), {
        open: (url) => Electron.shell.openExternal(url),
        confirm: async (message, detail) => {
          const result = await Electron.dialog.showMessageBox({
            type: "question",
            message,
            detail,
            buttons: ["Cancel", "Continue"],
            defaultId: 0,
            cancelId: 0,
          });
          return result.response === 1;
        },
      }),
    ),
    (service) => Effect.sync(() => service.stop()),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: RELAY_DEVICES_CHANNEL,
      payload: RelayDeviceAction,
      result: Schema.Array(RelayDevice),
      handler: (action) =>
        Effect.tryPromise({
          try: () => devices.run(action),
          catch: () => new RelayRequestError(),
        }),
    }),
  );
});
