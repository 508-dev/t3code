// oxlint-disable effecttsgo/node-builtin-import -- Intake needs nanosecond lstat, O_NOFOLLOW and an exact, empty-by-default child environment.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Schema from "effect/Schema";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import * as NodeChildProcess from "node:child_process";
import { T3_PROJECT_FILE_NAME } from "@t3tools/contracts";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";
import { projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { inIntake } from "./IntakeBoundary.ts";

function regularFile(path: string) {
  const fd = NodeFS.openSync(
    path,
    NodeFS.constants.O_RDONLY | NodeFS.constants.O_NOFOLLOW | NodeFS.constants.O_NONBLOCK,
  );
  try {
    const stat = NodeFS.fstatSync(fd);
    if (!stat.isFile() || stat.size > 65536 || stat.nlink !== 1) throw new Error("Unsafe file");
    return NodeFS.readFileSync(fd, "utf8");
  } finally {
    NodeFS.closeSync(fd);
  }
}

// No Git invocation, config discovery, filters or credential helpers. Count dirty
// and ignored files too. ctime is a local change detector, not a signed Git ID.
export function inspectCheckout(directory: string, repository?: string) {
  if (!inIntake() || HostProcess.Platform.defaultValue() !== "linux")
    throw new Error("Dedicated intake process required");
  const root = NodeFS.realpathSync(directory);
  const hash = NodeCrypto.createHash("sha256");
  let count = 0;
  const inventory: string[] = [];
  function visit(path: string, depth: number, git = false) {
    if (++count > 100000 || depth > 80) throw new Error("Checkout too large");
    const stat = NodeFS.lstatSync(path, { bigint: true });
    hash.update(
      JSON.stringify([
        path,
        String(stat.dev),
        String(stat.ino),
        String(stat.ctimeNs),
        String(stat.size),
        String(stat.mode),
      ]),
    );
    if (!stat.isDirectory()) {
      if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error("Unsupported file");
      return;
    }
    for (const name of NodeFS.readdirSync(path).sort()) {
      if (name.includes("\uFFFD")) throw new Error("Invalid filename");
      if (depth === 0 && !git && name !== ".git") inventory.push(name);
      if (git && (depth === 0 || path === dotGit) && name === "objects") continue;
      visit(NodePath.join(path, name), depth + 1, git || (depth === 0 && name === ".git"));
    }
  }
  const dotGit = NodePath.join(root, ".git");
  const linked = NodeFS.lstatSync(dotGit).isFile();
  if (linked) {
    if (!repository) throw new Error("Linked worktree needs the main repository");
    const common = NodePath.join(NodeFS.realpathSync(repository), ".git");
    const pointer = regularFile(dotGit).trimEnd();
    const prefix = "gitdir: " + NodePath.join(common, "worktrees") + "/";
    if (
      !pointer.startsWith(prefix) ||
      !/^[a-zA-Z0-9_-]+$/.test(pointer.slice(prefix.length)) ||
      !NodeFS.lstatSync(common).isDirectory() ||
      !NodeFS.lstatSync(NodePath.join(common, "worktrees")).isDirectory() ||
      !NodeFS.lstatSync(pointer.slice(8)).isDirectory()
    )
      throw new Error("Unsupported worktree");
    if (!NodeFS.lstatSync(NodePath.join(pointer.slice(8), "HEAD")).isFile())
      throw new Error("Missing HEAD");
    visit(common, 0, true);
  } else if (
    !NodeFS.lstatSync(dotGit).isDirectory() ||
    !NodeFS.lstatSync(NodePath.join(dotGit, "HEAD")).isFile() ||
    repository
  ) {
    throw new Error("Unsupported checkout");
  }
  visit(root, 0);
  return { root, linked, inventory, revision: hash.digest("hex") };
}

export class IntakeError extends Schema.TaggedError<IntakeError>()("IntakeError", {
  message: Schema.String,
}) {}

export function runTrustedSetup(
  directory: string,
  repository: string | undefined,
  revision: string,
) {
  const current = inspectCheckout(directory, repository);
  if (current.revision !== revision)
    throw new IntakeError({ message: "Checkout changed or revision mismatch. Review again." });
  const config = parseT3ProjectFile(regularFile(NodePath.join(current.root, T3_PROJECT_FILE_NAME)));
  const script = config?.scripts?.find((entry) => entry.runOnWorktreeCreate);
  if (!script || inspectCheckout(directory, repository).revision !== revision)
    throw new IntakeError({ message: "Setup unavailable. Review the checkout and t3.json again." });
  const result = NodeChildProcess.spawnSync("/bin/sh", ["-c", script.command], {
    cwd: current.root,
    env: {
      PATH: "/usr/bin:/bin",
      ...projectScriptRuntimeEnv({ project: { cwd: current.root }, worktreePath: current.root }),
    },
    stdio: "ignore",
    timeout: 60000,
    killSignal: "SIGKILL",
  });
  if (result.status !== 0)
    throw new IntakeError({ message: "Trusted setup ran but did not complete successfully." });
}
