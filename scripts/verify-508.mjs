// Verify the built desktop bootstrap and exercise the actual bundled policy reader.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeVM from "node:vm";
import * as NodeURL from "node:url";

const assert = NodeAssert;
const { execFileSync } = NodeChildProcess;
const { readFileSync, mkdtempSync, rmSync } = NodeFS;
const { tmpdir } = NodeOS;
const { join } = NodePath;
const { runInNewContext } = NodeVM;
const { fileURLToPath } = NodeURL;

const root = fileURLToPath(new URL("../", import.meta.url));
const home = mkdtempSync(join(tmpdir(), "508-check-"));
try {
  const env = { T3CODE_TELEMETRY_ENABLED: "true", DO_NOT_TRACK: "0", T3CODE_HOME: "/other" };
  let started = false;
  runInNewContext(readFileSync(join(root, "apps/desktop/dist-electron/boot.cjs"), "utf8"), {
    process: { env },
    require(name) {
      if (name === "node:os") return { homedir: () => home };
      if (name === "node:path") return { join };
      assert.ok(["./compileCache.cjs", "./main.cjs"].includes(name));
      assert.equal(env.DO_NOT_TRACK, "1");
      assert.equal(env.T3CODE_TELEMETRY_ENABLED, "false");
      assert.equal(env.T3CODE_OTEL_SDK_DISABLED, "true");
      assert.equal(env.T3CODE_HOME, join(home, ".508-code"));
      if (name === "./main.cjs") started = true;
    },
  });
  assert.ok(started);
  for (const entry of ["main.cjs", "preload.cjs"]) {
    const bundle = readFileSync(join(root, "apps/desktop/dist-electron", entry), "utf8");
    assert.ok(bundle.includes("desktop:relay-devices"), "Missing private relay IPC in " + entry);
    assert.ok(
      !bundle.includes("RELAY_HANDSHAKES_PER_MINUTE"),
      "Broker policy must stay outside the desktop",
    );
  }
  const output = execFileSync(
    process.execPath,
    [join(root, "apps/server/dist/bin.mjs"), "policy", "show"],
    {
      encoding: "utf8",
      env: { HOME: home, PATH: process.env.PATH, T3CODE_TELEMETRY_ENABLED: "true", NO_COLOR: "1" },
    },
  );
  assert.match(output, /Managed by 508-dev/);
  assert.ok(output.includes('agentFeedback.mode = "off" (locked)'));
  const limits = JSON.parse(output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1));
  assert.deepEqual(limits.clients, ["desktop", "local-browser"]);
  for (const key of [
    "telemetry",
    "connect",
    "previewTunnel",
    "linkedEnvironments",
    "webhookTasks",
  ]) {
    assert.equal(limits[key], false);
  }
  assert.deepEqual(limits.updates, { mode: "off", allowNightly: false });
  console.log("508 bootstrap and server policy passed");
} finally {
  rmSync(home, { recursive: true });
}
