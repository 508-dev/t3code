// oxlint-disable effecttsgo/node-builtin-import -- Node IPC lets the scan process detect parent death even during a blocked filesystem read.
import * as NodeChildProcess from "node:child_process";
import * as NodeURL from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectTrackedFolder } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { discoverFolders } from "./WorkspaceFolders.ts";

const scanResult = Schema.decodeUnknownSync(Schema.Array(ProjectTrackedFolder));

export function serveProjectScans() {
  if (!process.connected) throw new Error("Project scans require an IPC channel");
  // A graceful Node shutdown joins libuv workers, which can be stuck on a disconnected mount.
  process.once("disconnect", () => process.kill(process.pid, "SIGKILL"));
  process.on("message", (root) => {
    if (typeof root !== "string") return;
    void Effect.runPromise(discoverFolders(root).pipe(Effect.provide(NodeServices.layer))).then(
      (folders) => process.send?.(folders),
      () => process.send?.(null),
    );
  });
}

export const makeProjectScan = Effect.gen(function* () {
  const executable = yield* HostProcess.ExecutablePath;
  const bundled = yield* HostProcess.IsExecutable;
  const environment = yield* HostProcess.Environment;
  const entry = NodeURL.fileURLToPath(
    new URL(import.meta.url.endsWith(".ts") ? "../bin.ts" : "./bin.mjs", import.meta.url),
  );
  const lock = yield* Semaphore.make(1);
  let worker: NodeChildProcess.ChildProcess | undefined;
  function stop() {
    worker?.kill("SIGKILL");
    worker = undefined;
  }
  yield* Effect.addFinalizer(() => Effect.sync(stop));
  return (root: string) =>
    Effect.tryPromise({
      try: (signal) =>
        new Promise<ReadonlyArray<ProjectTrackedFolder>>((resolve, reject) => {
          if (!worker?.connected) {
            worker = NodeChildProcess.fork(
              bundled ? "__project-scan" : entry,
              bundled ? [] : ["__project-scan"],
              {
                execPath: executable,
                execArgv: [],
                env: { ...environment, ELECTRON_RUN_AS_NODE: "1" },
                stdio: ["ignore", "ignore", "ignore", "ipc"],
              },
            );
          }
          const child = worker;
          function cleanup() {
            signal.removeEventListener("abort", fail);
            child.off("exit", fail);
            child.off("error", fail);
            child.off("message", receive);
          }
          function fail() {
            cleanup();
            stop();
            reject(new Error("Project scan interrupted"));
          }
          function receive(message: unknown) {
            try {
              const folders = scanResult(message);
              cleanup();
              resolve(folders);
            } catch {
              fail();
            }
          }
          child.once("message", receive);
          child.once("exit", fail);
          child.once("error", fail);
          signal.addEventListener("abort", fail);
          child.send(root);
        }),
      catch: (cause) => new ProjectScanError({ cause }),
    }).pipe(Effect.timeout("15 seconds"), lock.withPermits(1));
});

class ProjectScanError extends Schema.TaggedError<ProjectScanError>()("ProjectScanError", {
  cause: Schema.Defect(),
}) {}
