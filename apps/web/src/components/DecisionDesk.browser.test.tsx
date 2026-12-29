import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "../index.css";
import { render } from "../../test/render";
import { makeThreadFixture } from "../test-fixtures";
import { DecisionDesk } from "./DecisionDesk";
import { useComposerDraftStore } from "../composerDraftStore";

it("keeps a project manager and its unsent brief on the selected machine", async () => {
  await page.viewport(1440, 630);
  const host = EnvironmentId.make("local");
  const second = EnvironmentId.make("remote");
  const pm = makeThreadFixture({
    environmentId: host,
    title: "Release coordinator",
    pendingSubagentRequest: "approval",
  });
  const worker = makeThreadFixture({
    environmentId: host,
    id: ThreadId.make("worker"),
    title: "Review the Linux installer",
    hasPendingApprovals: true,
    lineage: {
      ...pm.lineage,
      rootThreadId: pm.id,
      parentThreadId: pm.id,
      relationshipToParent: "subagent",
    },
  });
  const ask = makeThreadFixture({
    environmentId: host,
    id: ThreadId.make("question"),
    title: "Which devices should join the beta?",
    pullRequests: [
      {
        host: "github.com",
        repository: "studio/desktop",
        number: 42,
        url: "https://github.com/studio/desktop/pull/42",
        linkedAt: "2026-01-01T00:00:00Z",
        source: "manual",
        stack: null,
        snapshot: {
          state: "open",
          title: "Preview",
          headBranch: "preview",
          baseBranch: "main",
          isDraft: false,
          updatedAt: null,
          syncedAt: "2026-01-01T00:10:00Z",
          checksState: "failing",
        },
      },
    ],
    hasPendingUserInput: true,
  });
  const action = makeThreadFixture({
    environmentId: host,
    id: ThreadId.make("manual"),
    title: "Device setup",
    hasPendingUserInput: true,
    pendingBackgroundTasks: [
      {
        kind: "command",
        taskId: "login",
        needsUserAction: true,
        description: "Sign in on the test device",
      },
    ],
  });
  const other = { ...pm, environmentId: second, title: "Other host", hasPendingUserInput: true };
  const onOpen = vi.fn();
  const props = {
    threads: [pm, worker, ask, action, other],
    connected: [host, second],
    operable: new Set([host]),
    projects: new Map([
      ["local:" + pm.projectId, { title: "Desktop preview" }],
      ["remote:" + pm.projectId, { title: "Mobile pilot" }],
    ]),
    scope: null,
    labels: new Map([
      [host, "Studio"],
      [second, "Laptop"],
    ]),
    now: "2026-01-01T00:15:00Z",
    active: null,
    wide: true,
    onOpen,
    onClose: vi.fn(),
  };
  await using screen = await render(<DecisionDesk {...props} />);
  await page.getByRole("button", { name: /Projects 2/ }).click();
  await page.getByRole("button", { name: /Desktop preview · Studio/ }).click();
  await expect.element(page.getByRole("button", { name: /Decisions 2/ })).toBeVisible();
  await page.getByRole("button", { name: /^Actions 1$/ }).click();
  await expect.element(page.getByText("Sign in on the test device")).toBeVisible();
  await page.getByRole("button", { name: /Inbox 3/ }).click();
  await userEvent.keyboard("jj");
  await expect.element(page.getByRole("button", { name: /Which devices/ })).toHaveFocus();
  await expect.element(page.getByText(/studio\/desktop #42/)).toBeVisible();
  await userEvent.keyboard("k");
  await expect.element(page.getByRole("button", { name: /Review the Linux/ })).toHaveFocus();
  expect(onOpen).not.toHaveBeenCalled();
  await page.getByRole("combobox", { name: "Project manager" }).click();
  await page.getByRole("option", { name: "Release coordinator" }).click();
  await page.getByRole("button", { name: /Review the Linux/ }).click();
  expect(onOpen).toHaveBeenLastCalledWith({ environmentId: host, threadId: worker.id });
  await screen.rerender(<DecisionDesk {...props} operable={new Set()} />);
  await expect
    .element(page.getByRole("button", { name: "Draft delegation brief" }))
    .not.toBeInTheDocument();
  await screen.rerender(<DecisionDesk {...props} />);
  await page.getByRole("button", { name: "Draft delegation brief" }).click();
  const ref = { environmentId: host, threadId: pm.id };
  expect(onOpen).toHaveBeenLastCalledWith(ref);
  expect(useComposerDraftStore.getState().getComposerDraft(ref)?.prompt).toContain(
    '["worker","approval"]',
  );
  await expect.element(page.getByRole("button", { name: "Draft delegation brief" })).toBeDisabled();
  await screen.rerender(<DecisionDesk {...props} connected={[second]} />);
  await expect
    .element(page.getByRole("button", { name: "Draft delegation brief" }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("status")).toHaveTextContent("Offline · Studio");
  await expect.element(page.getByText("Other host")).not.toBeInTheDocument();
  useComposerDraftStore.getState().setPrompt(ref, "");
  localStorage.removeItem("508.desk.managers");
});
