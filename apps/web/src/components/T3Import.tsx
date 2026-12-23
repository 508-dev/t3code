import { DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { T, useGT } from "gt-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  CommandId,
  type T3Archive,
  type T3Catalogue,
} from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { FolderIcon, ImportIcon } from "lucide-react";
import { newProjectId } from "../lib/utils";
import { updateClientSettings } from "../hooks/useSettings";
import {
  readProjects,
  useProjects,
  waitForProject,
  useAllEnvironmentProjectSnapshotsReady,
} from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { readEnvironmentScope } from "../state/session";
import { projectEnvironment } from "../state/projects";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogPanel,
} from "./ui/dialog";
import { toastManager } from "./ui/toast";
import type { Project } from "../types";

type Candidate = T3Catalogue["projects"][number];
const requested = "508:open-t3-import";
const dismissed = "508:t3-import-seen";
const pending = new Map<string, Promise<Project>>();
export function T3ImportButton() {
  if (!window.desktopBridge?.t3Catalogue) return null;
  return (
    <Button variant="outline" size="sm" onClick={() => window.dispatchEvent(new Event(requested))}>
      <ImportIcon />
      <T>Import from T3 Code</T>
    </Button>
  );
}

function useImporter() {
  const environmentId = usePrimaryEnvironmentId();
  const create = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  async function createLocal(item: Candidate) {
    if (
      !environmentId ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope) ||
      (await window.desktopBridge?.getHostEnvironmentId?.()) !== environmentId
    )
      throw new Error("Local server unavailable");
    const existing = readProjects().find(
      (p) => p.environmentId === environmentId && p.workspaceRoot === item.path,
    );
    if (existing) return existing;
    if (item.existing || !item.available) throw new Error("Unavailable project");
    const projectId = newProjectId();
    const result = await create({
      environmentId,
      input: {
        projectId,
        commandId: CommandId.make("import:t3:" + projectId),
        title: item.title,
        workspaceRoot: item.path,
        createWorkspaceRootIfMissing: false,
        defaultModelSelection: null,
      },
    });
    if (result._tag !== "Success") throw new Error("Project import failed");
    return waitForProject(scopeProjectRef(environmentId, projectId));
  }
  return (item: Candidate) => {
    const key = JSON.stringify([environmentId, item.path]);
    const active = pending.get(key);
    if (active) return active;
    const promise = createLocal(item).finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  };
}

export async function localCatalogue(environmentId: string, bridge = window.desktopBridge) {
  if ((await bridge?.getHostEnvironmentId?.()) !== environmentId) return [];
  return (await bridge?.t3Catalogue?.())?.projects ?? [];
}

export function shortcutChanges(rules: T3Catalogue["shortcuts"]) {
  const seen = new Set<string>();
  return rules.map((rule) => {
    const missing = seen.has(rule.command)
      ? []
      : DEFAULT_KEYBINDINGS.filter(
          (d) =>
            d.command === rule.command &&
            !rules.some((r) => r.command === d.command && r.key === d.key && r.when === d.when),
        );
    seen.add(rule.command);
    const [replace, ...remove] = missing;
    return { input: replace ? { ...rule, replace } : rule, remove };
  });
}

export function useT3Picker(open: boolean, onSelect: (project: Project) => void) {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const projects = useProjects();
  const add = useImporter();
  const [catalogue, setCatalogue] = useState<{ id: string; items: readonly Candidate[] }>();
  const items = catalogue && catalogue.id === environmentId ? catalogue.items : [];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh the external T3 catalogue while the native picker is open.
  useEffect(() => {
    let live = true;
    if (open && environmentId)
      void localCatalogue(environmentId)
        .then((items) => {
          if (live) setCatalogue({ id: environmentId, items });
        })
        .catch(() => {
          if (live) setCatalogue(undefined);
        });
    return () => {
      live = false;
    };
  }, [open, environmentId]);
  const available = new Map(
    items
      .filter(
        (item) =>
          item.available &&
          !item.existing &&
          !projects.some((p) => p.environmentId === environmentId && p.workspaceRoot === item.path),
      )
      .map((item) => ["t3-import:" + item.id, item]),
  );
  function select(item: Candidate) {
    void add(item)
      .then(onSelect)
      .catch(() =>
        toastManager.add({
          type: "error",
          title: gt`Could not import project. Check the folder and local connection.`,
        }),
      );
  }
  return { available, select };
}

export function T3ImportHost() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const ready = useAllEnvironmentProjectSnapshotsReady();
  const [data, setData] = useState<T3Catalogue | null>(null);
  const [history, setHistory] = useState<T3Archive>([]);
  const add = useImporter();
  const unbind = useAtomCommand(serverEnvironment.removeKeybinding, { reportFailure: false });
  const bind = useAtomCommand(serverEnvironment.upsertKeybinding, { reportFailure: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Subscribe to Settings requests and query the native profile when the local server connects.
  useEffect(() => {
    const bridge = window.desktopBridge;
    if (!bridge?.t3Catalogue) return;
    let live = true;
    const load = async (manual: boolean) => {
      try {
        if (!environmentId || (await bridge.getHostEnvironmentId?.()) !== environmentId) {
          if (manual && live)
            toastManager.add({
              title: gt`Connect the local 508 Code server to import projects.`,
              type: "error",
            });
          return;
        }
        const profile = await bridge.t3Catalogue?.();
        const saved = manual ? await bridge.t3Archive?.([]) : [];
        if (!live) return;
        if (
          !manual &&
          (!profile?.projects.some((p) => p.available && !p.existing) ||
            localStorage.getItem(dismissed))
        )
          return;
        if (!profile && !saved?.length) {
          toastManager.add({ title: gt`No local T3 Code profile found`, type: "info" });
          return;
        }
        setHistory(saved ?? []);
        setData(profile ?? { projects: [], warnings: [], appearance: {}, shortcuts: [] });
      } catch {
        if (manual && live)
          toastManager.add({
            title: gt`Check the local 508 Code connection and T3 profile format.`,
            type: "error",
          });
      }
    };
    const show = () => {
      void load(true);
    };
    window.addEventListener(requested, show);
    if (ready && environmentId && !localStorage.getItem(dismissed)) void load(false);
    return () => {
      live = false;
      window.removeEventListener(requested, show);
    };
  }, [environmentId, ready, gt]);
  if (!data) return null;
  function close() {
    setData(null);
    setHistory([]);
    localStorage.setItem(dismissed, "1");
  }
  return (
    <T3ImportDialog
      data={data}
      history={history}
      close={close}
      submit={async (selection, appearance, shortcuts, archive) => {
        if (
          !environmentId ||
          (await window.desktopBridge?.getHostEnvironmentId?.()) !== environmentId
        )
          throw new Error("Disconnected");
        for (const item of selection) if (!item.existing) await add(item);
        if (appearance) await updateClientSettings(data.appearance);
        if (shortcuts)
          for (const { input, remove } of shortcutChanges(data.shortcuts)) {
            const result = await bind({ environmentId, input });
            if (result._tag !== "Success") throw new Error("Shortcut unavailable");
            for (const target of remove) {
              const removed = await unbind({ environmentId, input: target });
              if (removed._tag !== "Success") throw new Error("Shortcut unavailable");
            }
          }
        if (archive) {
          const saved = await window.desktopBridge?.t3Archive?.(selection.map((item) => item.id));
          if (!saved) throw new Error("History unavailable");
          setHistory(saved);
        }
        localStorage.setItem(dismissed, "1");
        toastManager.add({
          title: gt`Import complete`,
          type: "success",
          description: archive
            ? gt`Read your imported conversations in Settings → Projects → Import from T3 Code.`
            : gt`Your T3 Code profile is unchanged.`,
        });
      }}
    />
  );
}

export function T3ImportDialog({
  data,
  history,
  close,
  submit,
}: {
  data: T3Catalogue;
  history: T3Archive;
  close: () => void;
  submit: (
    selection: Candidate[],
    appearance: boolean,
    shortcuts: boolean,
    archive: boolean,
  ) => Promise<void>;
}) {
  const gt = useGT();
  const [selected, setSelected] = useState(
    () => new Set(data.projects.filter((p) => p.available && !p.existing).map((p) => p.id)),
  );
  const [appearance, setAppearance] = useState(false);
  const [keys, setKeys] = useState(false);
  const [archive, setArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const [query, setQuery] = useState("");
  const selection = data.projects.filter((p) => selected.has(p.id) && (!p.existing || archive));
  const start = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await submit(selection, appearance, keys, archive);
      close();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  const matches = reading
    ? history.filter((m) =>
        (m.project + " " + m.title + " " + m.text).toLowerCase().includes(query.toLowerCase()),
      )
    : [];
  const [count, setCount] = useState(50);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {reading ? gt`Imported conversations` : gt`Import from T3 Code`}
          </DialogTitle>
          <DialogDescription>
            {reading
              ? gt`Read-only text archive. No sessions are running here.`
              : gt`Use the same local folders in 508 Code. Your T3 Code profile stays unchanged.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {reading ? (
            <div className="space-y-3 text-sm">
              <input
                className="w-full rounded-lg border p-2"
                placeholder={gt`Search conversations`}
                aria-label={gt`Search conversations`}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCount(50);
                }}
              />
              {matches.slice(0, count).map((m) => (
                <article key={m.id} className="border-b pb-3">
                  <div className="text-muted-foreground mb-1 text-xs">
                    {m.project} · {m.title} · {m.role}
                  </div>
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                </article>
              ))}
              {matches.length === 0 ? gt`No matches` : null}
              {matches.length > count ? (
                <Button onClick={() => setCount(count + 50)}>
                  <T>Show more</T>
                </Button>
              ) : null}
            </div>
          ) : (
            <fieldset disabled={busy} className="space-y-4 text-sm">
              <div className="flex items-center justify-between">
                <strong>
                  <T>Local projects</T>
                </strong>
                <button
                  type="button"
                  className="text-muted-foreground text-xs hover:underline"
                  onClick={() =>
                    setSelected(
                      selected.size
                        ? new Set()
                        : new Set(
                            data.projects
                              .filter((p) => p.available && (!p.existing || archive))
                              .map((p) => p.id),
                          ),
                    )
                  }
                >
                  {selected.size ? gt`Clear selection` : gt`Select all`}
                </button>
              </div>
              <div className="max-h-56 divide-y overflow-auto rounded-xl border">
                {data.projects.map((p) => (
                  <label key={p.id} className="hover:bg-muted flex items-center gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      disabled={!p.available || (p.existing && !archive)}
                      checked={selected.has(p.id) && (!p.existing || archive)}
                      onChange={() => {
                        const next = new Set(selected);
                        if (next.has(p.id)) next.delete(p.id);
                        else next.add(p.id);
                        setSelected(next);
                      }}
                    />
                    <FolderIcon className="text-muted-foreground size-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.title}</span>
                      <span className="text-muted-foreground block break-all text-xs">
                        {p.path}
                      </span>
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {!p.available ? gt`Missing folder` : p.existing ? gt`Already added` : ""}
                    </span>
                  </label>
                ))}
              </div>
              {Object.keys(data.appearance).length > 0 ? (
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={appearance}
                    onChange={(e) => setAppearance(e.target.checked)}
                  />
                  <T>Apply T3 fonts and contrast</T>
                </label>
              ) : null}
              {data.shortcuts.length ? (
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={keys}
                    onChange={(e) => setKeys(e.target.checked)}
                  />
                  <T>Apply custom keyboard shortcuts</T> ({data.shortcuts.length})
                </label>
              ) : null}
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  checked={archive}
                  onChange={(e) => setArchive(e.target.checked)}
                />
                <T>Copy conversation text for selected projects</T>
              </label>
              <p className="text-muted-foreground text-xs">
                <T>
                  History stays on this computer as a read-only archive. Attachments, credentials
                  and agent permissions stay in T3.
                </T>
              </p>
              {history.length ? (
                <Button variant="outline" size="sm" onClick={() => setReading(true)}>
                  <T>Read imported conversations</T>
                </Button>
              ) : null}
              {data.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
              {failed ? (
                <p role="alert">
                  <T>
                    Import stopped. Completed steps were kept. Check folder access and the local
                    connection, or retry without history (16 MB limit).
                  </T>
                </p>
              ) : null}
            </fieldset>
          )}
        </DialogPanel>
        <DialogFooter>
          {reading ? (
            <Button onClick={() => setReading(false)}>
              <T>Back</T>
            </Button>
          ) : (
            <>
              <Button variant="ghost" disabled={busy} onClick={close}>
                <T>Skip for now</T>
              </Button>
              <Button
                disabled={
                  busy ||
                  (!selection.length && !appearance && !keys) ||
                  (archive && !selection.length)
                }
                onClick={() => void start()}
              >
                {busy ? gt`Importing…` : gt`Import selected`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
