// oxlint-disable effecttsgo/node-builtin-import -- Exercise a real on-disk SQLite fixture.
import * as NodeSqlite from "node:sqlite";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import { expect, it } from "vite-plus/test";
import { archive, catalogue } from "./t3Import.ts";

it("keeps T3 intact, collapses aliases, excludes deleted data and never resumes a session", async () => {
  const home = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-import-"));
  try {
    const target = NodePath.join(home, ".508-code", "userdata"),
      dir = NodePath.join(home, ".t3", "userdata");
    await NodeFSP.mkdir(target, { recursive: true });
    expect(await catalogue(home, target)).toBeNull();
    await NodeFSP.mkdir(dir, { recursive: true });
    const file = NodePath.join(dir, "statev2.sqlite");
    const db = new NodeSqlite.DatabaseSync(file);
    try {
      db.exec(
        "CREATE TABLE projection_projects(project_id,title,workspace_root,deleted_at,archived_at); CREATE TABLE orchestration_v2_projection_threads(thread_id,project_id,title,deleted_at); CREATE TABLE orchestration_v2_projection_messages(message_id,thread_id,role,payload_json,created_at,streaming);",
      );
      await NodeFSP.symlink(home, NodePath.join(home, "alias"));
      const add = db.prepare("INSERT INTO projection_projects VALUES(?,?,?,?,?)");
      add.run("a", "Alpha", home, null, null);
      add.run("b", "Beta", NodePath.join(home, "alias"), null, null);
      add.run("c", "Gone", dir, null, "yesterday");
      add.run("d", "Deleted", target, "yesterday", null);
      db.exec(`INSERT INTO orchestration_v2_projection_threads VALUES('t','a','Welcome',null);
 INSERT INTO orchestration_v2_projection_messages VALUES('m','t','user','{"text":"Hello","session":"ignored"}','today',0),('p','t','assistant','{"text":"Partial"}','today',1)`);
    } finally {
      db.close();
    }
    const before = await NodeFSP.readFile(file);
    await NodeFSP.writeFile(
      NodePath.join(dir, "client-settings.json"),
      '{"settings":{"fontSizeCode":14,"telemetry":true}}',
    );
    await NodeFSP.writeFile(
      NodePath.join(dir, "keybindings.json"),
      '[{"command":"script.test.run","key":"ctrl+k"}]',
    );
    const preview = await catalogue(home, target);
    expect(preview?.projects).toHaveLength(1);
    expect(preview?.appearance).toEqual({ fontSizeCode: 14 });
    expect(preview?.shortcuts).toEqual([]);
    expect(await archive(home, target, [])).toEqual([]);
    const rows = await archive(home, target, ["a"]);
    expect(rows).toEqual([
      { id: "m", title: "Welcome", project: "Alpha", role: "user", text: "Hello", date: "today" },
    ]);
    expect(await archive(home, target, ["a"])).toEqual(rows);
    expect(await NodeFSP.readFile(file)).toEqual(before);
    const dest = new NodeSqlite.DatabaseSync(NodePath.join(target, "statev2.sqlite"));
    dest.exec("CREATE TABLE projection_projects(project_id,title,workspace_root,deleted_at)");
    dest.prepare("INSERT INTO projection_projects VALUES('x','Existing',?,null)").run(home);
    dest.close();
    expect((await catalogue(home, target))?.projects[0]?.existing).toBe(true);
  } finally {
    await NodeFSP.rm(home, { recursive: true, force: true });
  }
});
