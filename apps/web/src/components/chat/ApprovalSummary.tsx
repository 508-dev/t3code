import { msg, useMessages } from "gt-react";
import type { PendingApproval } from "../../session-logic";

const questions = {
  command: msg("Allow the agent to run this command?"),
  "file-change": msg("Allow the agent to change these files?"),
  "file-read": msg("Allow the agent to read this file?"),
  permission: msg("Grant the app these permissions?"),
  "mcp-elicitation": msg("Allow the app to request this information?"),
} satisfies Record<PendingApproval["requestKind"], string>;

export function ApprovalSummary({ approval }: { approval: PendingApproval }) {
  const m = useMessages();
  if (approval.pushHooks || approval.responseCapability !== "live") return null;
  return <p className="mb-1 text-sm text-foreground">{m(questions[approval.requestKind])}</p>;
}
