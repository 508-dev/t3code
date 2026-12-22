// Verify the built desktop bootstrap and exercise the actual bundled policy reader.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeVM from "node:vm";
import * as NodeURL from "node:url";

const root = NodeURL.fileURLToPath(new URL("../", import.meta.url));
const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "508-check-"));
try {
  const env = { T3CODE_TELEMETRY_ENABLED: "true", DO_NOT_TRACK: "0", T3CODE_HOME: "/other" };
  let started = false;
  NodeVM.runInNewContext(
    NodeFS.readFileSync(NodePath.join(root, "apps/desktop/dist-electron/boot.cjs"), "utf8"),
    {
      process: { env },
      require(name) {
        if (name === "node:os") return { homedir: () => home };
        if (name === "node:path") return { join: NodePath.join };
        NodeAssert.ok(["./compileCache.cjs", "./main.cjs"].includes(name));
        NodeAssert.equal(env.DO_NOT_TRACK, "1");
        NodeAssert.equal(env.T3CODE_TELEMETRY_ENABLED, "false");
        NodeAssert.equal(env.T3CODE_OTEL_SDK_DISABLED, "true");
        NodeAssert.equal(env.T3CODE_HOME, NodePath.join(home, ".508-code"));
        if (name === "./main.cjs") started = true;
      },
    },
  );
  NodeAssert.ok(started);
  const output = NodeChildProcess.execFileSync(
    process.execPath,
    [NodePath.join(root, "apps/server/dist/bin.mjs"), "policy", "show"],
    {
      encoding: "utf8",
      env: { HOME: home, PATH: process.env.PATH, T3CODE_TELEMETRY_ENABLED: "true", NO_COLOR: "1" },
    },
  );
  NodeAssert.match(output, /Managed by 508-dev/);
  NodeAssert.ok(output.includes('agentFeedback.mode = "off" (locked)'));
  const limits = JSON.parse(output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1));
  NodeAssert.deepEqual(limits.clients, ["desktop", "local-browser"]);
  for (const key of [
    "telemetry",
    "connect",
    "previewTunnel",
    "linkedEnvironments",
    "webhookTasks",
  ]) {
    NodeAssert.equal(limits[key], false);
  }
  NodeAssert.deepEqual(limits.updates, { mode: "off", allowNightly: false });
  console.log("508 bootstrap and server policy passed");
} finally {
  NodeFS.rmSync(home, { recursive: true });
}
