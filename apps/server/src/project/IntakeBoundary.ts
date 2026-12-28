import * as Effect from "effect/Effect";

// Intake owns a dedicated short-lived process. No RPC or project setting can turn
// it back into a normal server, even during a locally confirmed setup.
let intake = false;

export function enterIntake() {
  intake = true;
}

export const inIntake = () => intake;

export const requireDevelopmentServer = Effect.suspend(() =>
  intake ? Effect.die("Development services are unavailable during project intake.") : Effect.void,
);
