import type { RelayDevice, RelayDeviceAction } from "@t3tools/contracts";

export function desktop(
  root: string,
  ui: {
    open: (url: string) => Promise<void>;
    confirm: (title: string, detail: string) => Promise<boolean>;
  },
): RelayService;
interface RelayService {
  run: (action: RelayDeviceAction) => Promise<readonly RelayDevice[]>;
  stop: () => void;
}
