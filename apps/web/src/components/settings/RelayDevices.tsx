import { useEffect, useState } from "react";
import { T, useGT } from "gt-react";
import type { RelayDevice, RelayDeviceAction } from "@t3tools/contracts";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

export const RELAY_PRODUCT_NAME = "508 Relay";
const defaultOrigin = "https://relay.508.dev";

function useDevices(enabled: boolean) {
  const [items, setItems] = useState<readonly RelayDevice[]>([]);
  const [failed, setFailed] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observe the desktop connector while its route is visible
  useEffect(() => {
    const bridge = window.desktopBridge?.relayDevices;
    if (!enabled || !bridge) return;
    let stopped = false;
    const read = () => {
      void bridge({ type: "list" })
        .then((next) => {
          if (!stopped) setItems(next);
        })
        .catch(() => {
          if (!stopped) setFailed(true);
        });
    };
    read();
    const timer = window.setInterval(read, 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled]);
  return { items, setItems, failed, setFailed };
}

export function useRelayRoute(url: string | null) {
  const port = url?.match(/^http:\/\/127\.0\.0\.1:(\d+)\/?$/u)?.[1];
  const { items } = useDevices(Boolean(port));
  const route = items.find((item) => item.port === Number(port))?.route;
  return route === "relay" ? RELAY_PRODUCT_NAME : route === "direct" ? "Tailscale" : null;
}

export function RelayDevices({ onUse }: { readonly onUse: (address: string) => void }) {
  const gt = useGT();
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState(defaultOrigin);
  const [busy, setBusy] = useState(false);
  const { items, setItems, failed, setFailed } = useDevices(true);
  async function dispatch(action: RelayDeviceAction) {
    const bridge = window.desktopBridge?.relayDevices;
    if (!bridge || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      setItems(await bridge(action));
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }
  const modes = [
    ["auto", gt`Automatic`],
    ["direct", gt`Direct only`],
    ["relay", gt`Relay only`],
  ] as const;
  const states = {
    ready: gt`Ready for application pairing`,
    pending: gt`Confirm both devices in your browser, then approve your pair.`,
    review: gt`Check the host and broker fingerprints before connecting.`,
    unavailable: gt`Check the relay address and sign in again.`,
    paused: gt`Paused`,
    expired: gt`Expired or revoked`,
    "no-direct": gt`This host has no Tailscale address.`,
  };
  return (
    <div className="space-y-4">
      {items.map((item) => (
        <div className="space-y-3 rounded-lg border p-3" key={item.id}>
          <div className="flex items-center justify-between gap-2">
            <strong className="truncate text-sm">{item.name}</strong>
            <span className="text-xs text-muted-foreground">
              {item.route === "direct"
                ? "Tailscale"
                : item.route === "relay"
                  ? RELAY_PRODUCT_NAME
                  : item.origin}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {modes.map(([mode, label]) => (
              <Button
                key={mode}
                size="xs"
                variant={item.mode === mode ? "default" : "outline"}
                disabled={busy || item.state === "paused" || item.mode === mode}
                onClick={() => void dispatch({ type: "mode", mode, id: item.id })}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{states[item.state]}</p>
          {item.state === "pending" ? (
            <p className="break-all font-mono text-xs">{item.pin}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {item.state === "ready" && item.port ? (
              <Button size="sm" onClick={() => onUse("http://127.0.0.1:" + item.port)}>
                <T>Pair with 508 Code</T>
              </Button>
            ) : null}
            {item.state === "review" ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void dispatch({ type: "review", id: item.id })}
              >
                <T>Review trust</T>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void dispatch({ type: "portal", id: item.id })}
            >
              <T>Open portal</T>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void dispatch(
                  item.state === "paused"
                    ? { type: "mode", mode: item.mode, id: item.id }
                    : { type: "pause", id: item.id },
                )
              }
            >
              {item.state === "paused" ? gt`Resume` : gt`Pause`}
            </Button>
          </div>
        </div>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <T>Connection name</T>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={gt`Studio Mac`}
            maxLength={60}
          />
        </label>
        <label className="space-y-1 text-xs">
          <T>Relay address</T>
          <Input value={origin} onChange={(e) => setOrigin(e.target.value)} spellCheck={false} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        <T>
          Sign in through your browser. Automatic mode tries Tailscale first, then the encrypted
          relay.
        </T>
      </p>
      {failed ? (
        <p role="alert" className="text-xs text-destructive">
          <T>Could not reach the relay. Check the HTTPS address and try again.</T>
        </p>
      ) : null}
      <Button
        disabled={busy || !name.trim() || !origin.startsWith("https://")}
        onClick={() =>
          void dispatch({
            type: "add",
            origin: origin.trim().replace(/\/$/u, ""),
            name: name.trim(),
          })
        }
      >
        <T>Register this Mac</T>
      </Button>
    </div>
  );
}
