import type { EnvironmentThreadShell as Thread } from "@t3tools/client-runtime/state/models";
import { resolveThreadListStatus, threadInbox } from "@t3tools/client-runtime/state/thread-status";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";

export function deskProject(thread: Thread) {
  return JSON.stringify([thread.environmentId, thread.projectId]);
}

export function deskRequests(pending: ReturnType<typeof threadInbox>) {
  const mirrored = new Set<string>();
  for (const { thread, kind } of pending) {
    if (thread.lineage.relationshipToParent === "subagent" && thread.lineage.parentThreadId) {
      mirrored.add(JSON.stringify([deskProject(thread), thread.lineage.parentThreadId, kind]));
    }
  }
  return pending
    .filter(
      ({ thread, kind }) =>
        !thread.pendingSubagentRequest ||
        thread.hasPendingApprovals ||
        thread.hasPendingUserInput ||
        !mirrored.has(JSON.stringify([deskProject(thread), thread.id, kind])),
    )
    .map((row) => {
      if (row.kind === "input" && row.thread.source?.pendingRuntimeRequest == null) {
        const task = row.thread.pendingBackgroundTasks.find((t) => t.needsUserAction);
        if (task) return { ...row, kind: "action" as const, description: task.description };
      }
      return row;
    });
}

function deliveryIssues(thread: Thread) {
  return thread.pullRequests.flatMap((pr) => {
    const snapshot = pr.snapshot;
    if (pr.source === "stack-dismissed" || snapshot?.state !== "open") return [];
    const checks = snapshot.checksState === "failing";
    const conflict = snapshot.mergeability === "conflicting";
    const changes = snapshot.reviewDecision === "changes-requested";
    return checks || conflict || changes
      ? [{ pr, checks, conflict, changes, syncedAt: snapshot.syncedAt }]
      : [];
  });
}

export function deskRows(
  threads: readonly Thread[],
  connected: readonly string[],
  now: string,
  project: string,
) {
  const online = new Set(connected);
  const visible = threads.filter(
    (t) =>
      online.has(t.environmentId) &&
      (!project || deskProject(t) === project) &&
      !t.hidden &&
      !t.deletedAt &&
      !t.archivedAt &&
      t.handoff?.state !== "departed" &&
      !effectiveSnoozed(t, { now }),
  );
  const pending = threadInbox(visible, connected, now);
  const requests = deskRequests(pending);
  const families = new Map<string, typeof requests>();
  for (const row of requests) {
    const { thread, kind } = row;
    const parent =
      thread.lineage.relationshipToParent === "subagent" ? thread.lineage.parentThreadId : null;
    const key = JSON.stringify([kind, deskProject(thread), parent ?? thread.id]);
    const family = families.get(key);
    if (family) family.push(row);
    else families.set(key, [row]);
  }
  const inbox = [...families.values()].flat();
  const decisions = inbox.filter((row) => row.kind === "approval" || row.kind === "input");
  const actions = inbox.filter(
    (row) =>
      row.kind === "action" ||
      row.kind === "request" ||
      row.kind === "failed" ||
      row.kind === "limited",
  );
  const delivery = new Map<Thread, ReturnType<typeof deliveryIssues>>();
  const blocked: Thread[] = [];
  const running: Thread[] = [];
  for (const thread of visible) {
    const issues = deliveryIssues(thread);
    if (issues.length) delivery.set(thread, issues);
    const status = resolveThreadListStatus(thread);
    const waiting =
      thread.blockedOnThreadWait ||
      status === "failed" ||
      status === "limited" ||
      (thread.source?.pendingRuntimeRequest?.blocking !== false &&
        (status === "input" || status === "approval"));
    if (waiting || issues.length > 0) blocked.push(thread);
    if (
      !waiting &&
      (status === "working" ||
        status === "preparing" ||
        (thread.runtime?.status === "running" &&
          thread.source?.pendingRuntimeRequest?.blocking === false))
    ) {
      running.push(thread);
    }
  }
  return { visible, inbox, decisions, actions, blocked, running, delivery };
}

export function canManageProject(thread: Thread) {
  return (
    !thread.linkOrigin &&
    !thread.delegatedFrom &&
    !thread.workflowRun &&
    !thread.lineage.sideChat &&
    thread.lineage.relationshipToParent !== "subagent" &&
    !thread.handoff
  );
}

export function projectSummaries(
  rows: ReturnType<typeof deskRows>,
  managers: Readonly<Record<string, string>>,
) {
  const byProject = new Map<
    string,
    { thread: Thread; manager?: Thread; inbox: number; blocked: number; running: number }
  >();
  const requests = new Set(rows.inbox.map((row) => row.thread));
  const blocked = new Set(rows.blocked);
  const running = new Set(rows.running);
  for (const thread of rows.visible) {
    const key = deskProject(thread);
    const entry = byProject.get(key) ?? { thread, inbox: 0, blocked: 0, running: 0 };
    if (thread.id === managers[key] && canManageProject(thread)) entry.manager = thread;
    if (thread.updatedAt > entry.thread.updatedAt) entry.thread = thread;
    if (requests.has(thread)) entry.inbox++;
    if (blocked.has(thread)) entry.blocked++;
    if (running.has(thread)) entry.running++;
    byProject.set(key, entry);
  }
  return [...byProject.values()].sort(
    (a, b) =>
      b.inbox - a.inbox ||
      b.blocked - a.blocked ||
      b.thread.updatedAt.localeCompare(a.thread.updatedAt),
  );
}
