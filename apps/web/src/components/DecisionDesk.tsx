import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { formatRelativeTimeLabel } from "../timestampFormat";
import { useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CircleHelpIcon,
  CirclePauseIcon,
  CirclePlayIcon,
  HandIcon,
  InboxIcon,
  XIcon,
} from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  useThreadHasUnsentDraft,
} from "../composerDraftStore";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { canManageProject, deskProject, deskRows, projectSummaries } from "./decisionDesk.logic";
import { Button } from "./ui/button";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "./ui/select";

function navigateRows(event: KeyboardEvent<HTMLElement>) {
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.nativeEvent.isComposing ||
    (event.key !== "j" && event.key !== "k")
  )
    return;
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches("[data-desk-row], [data-desk-tab]"))
    return;
  const rows = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-desk-row]"),
  );
  if (!rows.length) return;
  const index = rows.findIndex((row) => row === target);
  const forward = event.key === "j";
  event.preventDefault();
  event.stopPropagation();
  rows[
    index < 0
      ? forward
        ? 0
        : rows.length - 1
      : Math.max(0, Math.min(rows.length - 1, index + (forward ? 1 : -1)))
  ]?.focus();
}

const managersSchema = Schema.Record(Schema.String, Schema.String);
type DeskProps = {
  threads: readonly Thread[];
  connected: readonly EnvironmentId[];
  operable: ReadonlySet<EnvironmentId>;
  projects: ReadonlyMap<string, { readonly title: string }>;
  scope: ReadonlySet<string> | null;
  labels: ReadonlyMap<EnvironmentId, string>;
  now: string;
  active: ScopedThreadRef | null;
  wide: boolean;
  onClose: () => void;
  onOpen: (ref: ScopedThreadRef) => void;
};

function Picker({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: Map<string, string>;
  change: (value: string) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (next !== null) change(next);
      }}
    >
      <SelectTrigger size="compact" aria-label={label}>
        <SelectValue>{options.get(value)}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {Array.from(options, ([id, title]) => (
          <SelectItem key={id} value={id}>
            {title}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function refFor(thread: Thread) {
  return scopeThreadRef(thread.environmentId, thread.id);
}

type Section = "inbox" | "decisions" | "actions" | "blocked" | "running" | "history" | "projects";

export function DecisionDesk({
  threads,
  connected,
  operable,
  projects,
  scope,
  labels,
  now,
  active,
  wide,
  onClose,
  onOpen,
}: DeskProps) {
  const gt = useGT();
  const resolve = useMessages();
  const [project, setProject] = useState("");
  const [section, setSection] = useState<Section>("inbox");
  const [managers, setManagers] = useLocalStorage(
    "508.desk.managers",
    {} as Record<string, string>,
    managersSchema,
  );
  const scoped = threads.filter((t) => !scope || scope.has(t.environmentId + ":" + t.projectId));
  const title = (thread: Thread) =>
    [
      projects.get(thread.environmentId + ":" + thread.projectId)?.title,
      labels.get(thread.environmentId) ?? thread.environmentId,
    ]
      .filter(Boolean)
      .join(" · ");
  const allProjects = new Map([["", gt`All projects`]]);
  for (const thread of scoped) {
    if (
      !thread.hidden &&
      !thread.archivedAt &&
      !thread.deletedAt &&
      connected.includes(thread.environmentId)
    )
      allProjects.set(deskProject(thread), title(thread));
  }
  const offline = Array.from(labels)
    .filter(([id]) => !connected.includes(id))
    .map(([, label]) => label);
  const missing = !allProjects.has(project);
  if (missing) allProjects.set(project, gt`Unavailable`);
  const rows = deskRows(scoped, connected, now, project);
  const parents = new Map(
    rows.visible.map((t) => [JSON.stringify([deskProject(t), t.id]), t.title]),
  );
  const parentTitle = (t: Thread) =>
    t.lineage.relationshipToParent === "subagent"
      ? parents.get(JSON.stringify([deskProject(t), t.lineage.parentThreadId]))
      : undefined;
  const candidates = project
    ? rows.visible.filter((t) => operable.has(t.environmentId) && canManageProject(t))
    : [];
  const manager = candidates.find((t) => t.id === managers[project]);
  const managerRef = manager ? refFor(manager) : null;
  const hasDraft = useThreadHasUnsentDraft(managerRef);
  const tabs: Record<Section, string> = {
    inbox: gt`Inbox`,
    decisions: gt`Decisions`,
    actions: gt`Actions`,
    blocked: gt`Blocked`,
    running: gt`Running`,
    history: gt`Threads`,
    projects: gt`Projects`,
  };
  const icons = {
    inbox: InboxIcon,
    decisions: CircleHelpIcon,
    actions: HandIcon,
    blocked: CirclePauseIcon,
    running: CirclePlayIcon,
  };
  const kinds = {
    action: gt`Action`,
    approval: gt`Approval`,
    input: gt`Decision`,
    request: gt`Request`,
    failed: gt`Failed`,
    limited: gt`Usage limit`,
    completed: gt`Done`,
  };
  const summaries = section === "projects" ? projectSummaries(rows, managers) : [];
  const items = {
    projects: summaries.map((entry) => entry.thread),
    inbox: rows.inbox.map((i) => i.thread),
    decisions: rows.decisions.map((i) => i.thread),
    actions: rows.actions.map((i) => i.thread),
    blocked: rows.blocked,
    running: rows.running,
    history:
      section === "history"
        ? rows.visible.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : rows.visible,
  };
  const requests = new Map(rows.inbox.map((i) => [i.thread, i]));
  const running = new Set(rows.running);
  const blocked = new Set(rows.blocked);
  const pinned =
    section === "inbox" && rows.inbox[0]?.kind === "approval" ? rows.inbox[0].thread : null;
  const draftBrief = () => {
    if (!managerRef || !manager) return;
    const drafts = useComposerDraftStore.getState();
    if (composerDraftHasUserContent(drafts.getComposerDraft(managerRef))) return;
    const workers = rows.visible
      .filter(
        (t) =>
          t.lineage.relationshipToParent === "subagent" &&
          (t.lineage.parentThreadId === manager.id || t.lineage.rootThreadId === manager.id),
      )
      .sort(
        (a, b) =>
          Number(requests.has(b)) - Number(requests.has(a)) ||
          b.updatedAt.localeCompare(a.updatedAt),
      );
    const snapshot = workers
      .slice(0, 30)
      .map((t) => [
        t.id,
        requests.get(t)?.kind ??
          (blocked.has(t)
            ? "blocked"
            : running.has(t)
              ? "running"
              : (t.latestRun?.status ?? "idle")),
      ]);
    drafts.setPrompt(
      managerRef,
      [
        "Manage this project on this host. Confirm the goal if unclear. Review existing assignments before starting work.",
        "For authorized work, use delegate_task for independent tasks, follow each worker’s next step and wait for its result without polling. Avoid duplicate assignments. Respect approvals and ask me about decisions or manual steps. Never grant access, merge or publish on my behalf.",
        "Report outcomes, blockers, and next steps together. Include the worker thread for each open decision.",
        "Worker IDs and last visible states (verify before acting): " + JSON.stringify(snapshot),
        "Goal: " + (manager.goal?.objective ?? ""),
      ].join("\n\n"),
    );
    onOpen(managerRef);
  };
  return (
    <aside
      onKeyDown={navigateRows}
      aria-label={gt`Decision desk`}
      className={
        wide
          ? "flex h-dvh w-[clamp(22rem,34vw,40rem)] flex-col border-r bg-background"
          : "flex min-h-0 flex-1 flex-col bg-background"
      }
    >
      <header className="flex max-h-[60%] shrink-0 flex-col gap-2 overflow-y-auto border-b p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-semibold">{gt`Decision desk`}</h2>
          <Button size="icon-sm" variant="ghost" aria-label={gt`Close`} onClick={onClose}>
            <XIcon />
          </Button>
        </div>
        {offline.length > 0 && (!project || missing) && (
          <div role="status" className="text-xs wrap-anywhere text-warning-foreground">
            {gt`Offline`} · {offline.join(", ")}
          </div>
        )}
        <Picker
          label={gt`Project`}
          value={project}
          change={(value) => {
            setProject(value);
            if (section === "projects") setSection("inbox");
          }}
          options={allProjects}
        />
        {project && !missing && candidates.length > 0 && (
          <div className="grid gap-2">
            <span className="text-xs font-medium text-muted-foreground">{gt`Project manager`}</span>
            <Picker
              label={gt`Project manager`}
              value={manager?.id ?? ""}
              options={
                new Map([
                  ["", gt`None`],
                  ...candidates.map((t) => [String(t.id), t.title] as const),
                ])
              }
              change={(id) =>
                setManagers((prev) => {
                  const next = { ...prev };
                  if (id) next[project] = id;
                  else delete next[project];
                  return next;
                })
              }
            />
            {managerRef && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="compact"
                  variant="outline"
                  onClick={() => onOpen(managerRef)}
                >{gt`Open thread`}</Button>
                <Button
                  size="compact"
                  disabled={hasDraft}
                  onClick={draftBrief}
                >{gt`Draft delegation brief`}</Button>
              </div>
            )}
            {hasDraft && <span className="text-xs text-muted-foreground">{gt`Unsent draft`}</span>}
          </div>
        )}
        <div className="flex flex-wrap gap-x-3">
          {(Object.keys(icons) as (keyof typeof icons)[]).map((key) => {
            const Icon = icons[key];
            return (
              <button
                type="button"
                key={key}
                data-desk-tab=""
                aria-pressed={section === key}
                onClick={() => setSection(key)}
                className="flex items-center gap-1 border-b-2 border-transparent py-2 text-xs text-muted-foreground hover:text-foreground aria-pressed:border-foreground aria-pressed:text-foreground"
              >
                <Icon className="size-3.5" />
                {tabs[key]} <span className="tabular-nums opacity-75">{items[key].length}</span>
              </button>
            );
          })}
        </div>
        {pinned && (
          <button
            type="button"
            className="flex items-center gap-2 rounded-md bg-accent px-2 py-2 text-left text-xs hover:bg-muted"
            data-desk-row=""
            onClick={() => onOpen(refFor(pinned))}
          >
            <span className="shrink-0 font-medium text-warning-foreground">{gt`Approval needed`}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{pinned.title}</span>
              <span className="block truncate text-muted-foreground">
                {[parentTitle(pinned), title(pinned)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <ArrowUpRightIcon className="ml-auto size-4 shrink-0" />
          </button>
        )}
      </header>
      <div key={JSON.stringify([project, section])} className="min-h-0 flex-1 overflow-y-auto">
        {items[section].length === 0 && (
          <p className="p-5 text-center text-sm text-muted-foreground">
            {missing ? gt`Unavailable` : gt`No results`}
          </p>
        )}
        {summaries.map(
          ({ thread, manager: lead, inbox, blocked: waiting, running: activeCount }) => (
            <button
              type="button"
              data-desk-row=""
              key={deskProject(thread)}
              className="grid w-full gap-1 border-b px-4 py-3 text-left hover:bg-accent"
              onClick={() => {
                setProject(deskProject(thread));
                setSection(inbox ? "inbox" : "history");
              }}
            >
              <span className="truncate text-sm font-medium">{title(thread)}</span>
              {lead && (
                <span className="truncate text-xs text-muted-foreground">
                  {gt`Project manager`} · {lead.title}
                </span>
              )}
              {lead?.goal?.objective && (
                <span className="line-clamp-2 text-sm">{lead.goal.objective}</span>
              )}
              <span className="text-xs text-muted-foreground">
                {tabs.inbox} {inbox} · {tabs.blocked} {waiting} · {tabs.running} {activeCount}
              </span>
            </button>
          ),
        )}
        {section !== "projects" &&
          items[section]
            .filter((t) => t !== pinned)
            .map((thread) => {
              const request = requests.get(thread);
              const kind = request?.kind;
              const message = thread.source?.latestVisibleMessage;
              const selected =
                active?.environmentId === thread.environmentId && active.threadId === thread.id;
              return (
                <button
                  key={JSON.stringify([thread.environmentId, thread.id])}
                  type="button"
                  data-desk-row=""
                  aria-current={selected}
                  className="block w-full border-b px-4 py-3 text-left hover:bg-accent aria-[current=true]:bg-accent"
                  onClick={() => onOpen(refFor(thread))}
                >
                  <span className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <span
                      className={
                        kind === "approval" || kind === "action"
                          ? "font-medium text-warning-foreground"
                          : "font-medium text-info"
                      }
                    >
                      {kind
                        ? kinds[kind]
                        : blocked.has(thread)
                          ? tabs.blocked
                          : running.has(thread)
                            ? tabs.running
                            : tabs.history}
                    </span>
                    <time dateTime={thread.updatedAt}>
                      {formatRelativeTimeLabel(thread.updatedAt, Date.parse(now), resolve)}
                    </time>
                  </span>
                  <span className="mt-1 line-clamp-2 text-sm font-medium wrap-anywhere">
                    {request?.kind === "action"
                      ? (request.description ?? thread.title)
                      : thread.title}
                  </span>
                  {message?.role === "assistant" &&
                    !thread.source?.pendingRuntimeRequest?.userOnly && (
                      <span className="mt-1 line-clamp-2 text-sm wrap-anywhere text-muted-foreground">
                        {message.text.slice(0, 240)}
                      </span>
                    )}
                  {rows.delivery.get(thread)?.map(({ pr, checks, changes, conflict, syncedAt }) => (
                    <span
                      key={JSON.stringify([pr.host, pr.repository, pr.number])}
                      className="mt-2 block text-xs wrap-anywhere text-warning-foreground"
                    >
                      {[
                        pr.host + "/" + pr.repository + " #" + pr.number,
                        checks && [gt`Checks`, gt`Failed`].join(" · "),
                        changes && gt`Changes requested`,
                        conflict && gt`Has conflicts`,
                        formatRelativeTimeLabel(syncedAt, Date.parse(now), resolve),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  ))}
                  <span className="mt-2 block truncate text-xs text-muted-foreground">
                    {[parentTitle(thread), title(thread)].filter(Boolean).join(" · ")}
                  </span>
                </button>
              );
            })}
      </div>
      <footer className="flex items-center justify-between border-t p-2">
        <kbd className="text-xs text-muted-foreground">J ↓ K ↑</kbd>
        {!project && (
          <Button
            size="compact"
            variant={section === "projects" ? "secondary" : "ghost"}
            onClick={() => setSection("projects")}
          >
            {tabs.projects} {allProjects.size - 1}
          </Button>
        )}
        <Button
          size="compact"
          variant={section === "history" ? "secondary" : "ghost"}
          onClick={() => setSection("history")}
        >
          {tabs.history} {items.history.length}
        </Button>
      </footer>
    </aside>
  );
}
