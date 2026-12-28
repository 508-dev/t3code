import * as Schema from "effect/Schema";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { Argument, Command, Flag } from "effect/cli";
import { IntakeError, inspectCheckout, runTrustedSetup } from "../project/ProjectIntake.ts";

const isIntakeError = Schema.is(IntakeError);
const printable = (text: string) => JSON.stringify(text).replace(/[^ -~]/gu, "?");

const command = Command.make(
  "intake",
  {
    directory: Argument.String("checkout"),
    repository: Flag.String("repository").pipe(Flag.withDefault("")),
    trusted: Flag.String("trusted-setup").pipe(Flag.optional),
    isolated: Flag.Boolean("isolated").pipe(Flag.withDefault(false)),
  },
  ({ directory, repository, trusted, isolated }) =>
    Effect.gen(function* () {
      if (isolated)
        return yield* new IntakeError({
          message: "Isolated development unavailable. No setup ran.",
        });
      const main = repository || undefined;
      if (trusted._tag === "Some") {
        yield* Effect.try({
          try: () => runTrustedSetup(directory, main, trusted.value),
          catch: (error) =>
            isIntakeError(error)
              ? error
              : new IntakeError({ message: "Cannot verify checkout or read setup. Review again." }),
        });
        return yield* Console.log("Trusted development • Setup completed once. No trust saved.");
      }
      const view = yield* Effect.try({
        try: () => inspectCheckout(directory, main),
        catch: () =>
          new IntakeError({
            message: "Use a local Linux checkout. Linked worktrees need --repository <main>.",
          }),
      });
      yield* Console.log(
        [
          "508 Code  /  " + (view.linked ? "PR worktree" : "Local project"),
          "Review only  •  No scripts, agents or terminals started",
          printable(view.root),
          "Revision  " + view.revision,
          "",
          "Untrusted top-level names (" + view.inventory.length + ")",
          ...view.inventory.slice(0, 15).map((name) => "  " + printable(name)),
          "",
          "Isolated development  •  Disabled until a sandbox is verified",
          "Trusted development  •  Runs t3.json setup once as your OS user",
          "After independent review, rerun with --trusted-setup <revision>.",
        ].join("\n"),
      );
    }),
);

export async function runIntake(args: readonly string[]) {
  const result = await Effect.runPromiseExit(
    Command.runWith(command, { version: "prototype", renderErrors: false })(args).pipe(
      Effect.provide(NodeServices.layer),
    ),
  );
  if (Exit.isFailure(result)) {
    const reason = Cause.findErrorOption(result.cause);
    process.stderr.write(
      reason._tag === "Some" && isIntakeError(reason.value)
        ? reason.value.message + "\n"
        : "Intake failed. Use a local Linux checkout. Linked worktrees need --repository <main>.\n",
    );
    process.exitCode = 1;
  }
}
