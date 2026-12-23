import { DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
// oxlint-disable effecttsgo/node-builtin-import -- Desktop-only native read-only SQLite snapshot and private archive.
import * as NodeSqlite from "node:sqlite";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import * as Schema from "effect/Schema";
import { KeybindingsConfig, T3Appearance, T3Archive, T3Catalogue } from "@t3tools/contracts";

const parseJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const parseAppearance = Schema.decodeUnknownSync(T3Appearance);
const parseKeys = Schema.decodeUnknownSync(KeybindingsConfig);
const parseHistory = Schema.decodeUnknownSync(T3Archive);
const parseRoots = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, path: Schema.String })),
);
const limit = 16 * 1024 * 1024;
const source = (home: string) => NodePath.join(home, ".t3", "userdata");
async function located(path: string) {
  try {
    return await NodeFSP.realpath(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}
async function json(path: string) {
  if (!(await located(path))) return undefined;
  if ((await NodeFSP.stat(path)).size > limit) throw new Error("Import size exceeded");
  return parseJson(await NodeFSP.readFile(path, "utf8"));
}
function snapshot<A>(file: string, read: (db: NodeSqlite.DatabaseSync) => A) {
  const db = new NodeSqlite.DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN");
    return read(db);
  } finally {
    db.close();
  }
}
function roots(db: NodeSqlite.DatabaseSync) {
  const cols = db.prepare("pragma table_info(projection_projects)").all();
  const sql = cols.some((c) => c.name === "archived_at") ? " AND archived_at IS NULL" : "";
  return parseRoots(
    db
      .prepare(
        "SELECT project_id AS id,title,workspace_root AS path FROM projection_projects WHERE deleted_at IS NULL" +
          sql +
          " ORDER BY title",
      )
      .all(),
  );
}
export async function catalogue(home: string, destination: string): Promise<T3Catalogue | null> {
  const dir = source(home);
  const file = await located(NodePath.join(dir, "statev2.sqlite"));
  if (!file) return null;
  const candidates = snapshot(file, roots);
  const target = await located(NodePath.join(destination, "statev2.sqlite"));
  if (file === target) throw new Error("Shared profiles cannot be imported");
  const current = target ? snapshot(target, roots) : [];
  const seen = new Set<string>();
  for (const item of current) seen.add((await located(item.path).catch(() => null)) ?? item.path);
  const projects = [];
  const found = new Set<string>();
  for (const item of candidates) {
    if (!NodePath.isAbsolute(item.path)) continue;
    const path = (await located(item.path).catch(() => null)) ?? item.path;
    if (found.has(path)) continue;
    found.add(path);
    projects.push({
      ...item,
      path,
      available: await NodeFSP.stat(path).then(
        (s) => s.isDirectory(),
        () => false,
      ),
      existing: seen.has(path),
    });
  }
  const warnings: string[] = [];
  let appearance: T3Catalogue["appearance"] = {};
  let shortcuts: T3Catalogue["shortcuts"] = [];
  try {
    const raw = await json(NodePath.join(dir, "client-settings.json"));
    if (raw !== undefined)
      appearance = parseAppearance(
        raw && typeof raw === "object" && "settings" in raw ? raw.settings : raw,
      );
  } catch {
    warnings.push("Appearance settings could not be read.");
  }
  try {
    const raw = await json(NodePath.join(dir, "keybindings.json"));
    if (raw !== undefined) {
      const rules = parseKeys(raw).filter((rule) => !rule.command.startsWith("script."));
      // Keep siblings explicitly retained by T3 when a command has an override.
      const modified = new Set(
        rules
          .filter(
            (rule) =>
              !DEFAULT_KEYBINDINGS.some(
                (d) => d.command === rule.command && d.key === rule.key && d.when === rule.when,
              ),
          )
          .map((rule) => rule.command),
      );
      shortcuts = rules.filter((rule) => modified.has(rule.command));
    }
  } catch {
    warnings.push("Shortcuts could not be read.");
  }
  return { projects, appearance, shortcuts, warnings };
}

function messages(db: NodeSqlite.DatabaseSync, ids: readonly string[]) {
  const modern = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='orchestration_v2_projection_threads'",
    )
    .get();
  const query = modern
    ? `SELECT m.message_id AS id,t.title,p.title AS project,m.role,json_extract(m.payload_json,'$.text') AS text,m.created_at AS date
 FROM orchestration_v2_projection_messages m JOIN orchestration_v2_projection_threads t ON t.thread_id=m.thread_id
 JOIN projection_projects p ON t.project_id=p.project_id WHERE m.streaming=0`
    : `SELECT m.message_id AS id,t.title,p.title AS project,m.role,m.text,m.created_at AS date
 FROM projection_thread_messages m JOIN projection_threads t ON t.thread_id=m.thread_id
 JOIN projection_projects p ON t.project_id=p.project_id WHERE m.is_streaming=0`;
  const rows = [];
  let size = 0;
  for (const row of db
    .prepare(
      query +
        ` AND t.deleted_at IS NULL AND p.deleted_at IS NULL AND m.role IN ('assistant','user') AND p.project_id IN (SELECT value FROM json_each(?)) ORDER BY m.created_at`,
    )
    .iterate(JSON.stringify(ids))) {
    size += JSON.stringify(row).length;
    if (size > limit) throw new Error("Choose fewer projects");
    rows.push(row);
  }
  return parseHistory(rows);
}
export async function archive(
  home: string,
  destination: string,
  ids: readonly string[],
): Promise<T3Archive> {
  const path = NodePath.join(destination, "t3-history.json");
  const previous = parseHistory((await json(path)) ?? []);
  if (!ids.length) return previous;
  if ((await located(destination)) === (await located(source(home))))
    throw new Error("Shared profile");
  const next = snapshot(NodePath.join(source(home), "statev2.sqlite"), (db) => messages(db, ids));
  const merged = Array.from(new Map([...previous, ...next].map((m) => [m.id, m])).values()).sort(
    (a, b) => a.date.localeCompare(b.date),
  );
  const content = JSON.stringify(merged);
  if (Buffer.byteLength(content) > limit) throw new Error("Archive size exceeded");
  const tmp = path + "." + NodeCrypto.randomUUID();
  try {
    await NodeFSP.writeFile(tmp, content, { flag: "wx", mode: 0o600 });
    await NodeFSP.rename(tmp, path);
  } finally {
    await NodeFSP.unlink(tmp).catch(() => undefined);
  }
  return merged;
}
