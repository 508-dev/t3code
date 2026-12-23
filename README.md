<p align="center"><img src="assets/prod/508.png" width="96" alt="508"></p>

<h1 align="center">508 Code</h1>

<p align="center">Run coding agents beside your local repositories, review their changes and use a terminal in the same workspace.</p>

<p align="center"><a href="#build-the-desktop">Build the desktop</a> · <a href="#what-stays-local">Privacy</a> · <a href="#pair-a-device">Device pairing</a> · <a href="#development">Development</a></p>

**Desktop preview** · Linux x86-64 and Apple Silicon build targets. The Linux setup screen below comes from an offline smoke test in network-isolated Xvfb with the Electron sandbox disabled. Normal sandboxed launch remains unverified. The agent checks failed in that session.

![508 Code showing the agent setup screen during the offline Linux smoke test](.github/readme/508-linux.png)

## What stays local

Each desktop starts its own server and keeps a separate profile under `~/.508-code`. Two installations do not sync automatically. Choose a project on your machine and sign in through the agent CLI you want to use.

| Surface         | Desktop default                                                             |
| --------------- | --------------------------------------------------------------------------- |
| Access          | Desktop and local browser                                                   |
| Reporting       | Product telemetry, feedback and OpenTelemetry export disabled               |
| Remote features | T3 Connect, linked environments, preview tunnels and webhook tasks disabled |
| Updates         | Desktop auto-updates and provider update checks disabled                    |

The [embedded policy](packages/shared/src/managedPolicyFile.ts) stops startup if machine policy conflicts. Model providers still receive requests. Agent tools, authentication and dependencies can access the network.

## Build the desktop

Install Git, Node 26.14.0, pnpm 12.26.0 and the [platform prerequisites](docs/operations/00_development.md). From a fresh checkout run

```sh
git clone https://github.com/508-dev/t3code.git
cd t3code
./build-508.sh
```

The script builds this checkout, checks the desktop bootstrap and server policy, and places an AppImage or unsigned arm64 DMG in `release/`. On Linux, make the AppImage executable and open it from your desktop. For a local Ubuntu 26.04 build only, `CODE508_MINIBOX=1 ./build-508.sh` raises the allowed glibc ceiling from 2.39 to 2.43.

Use a fresh profile and a sample project for evaluation. Keep binaries private while upstream artwork and labels remain. Packaging resolves staged dependencies separately, so output can vary between builds.

## Pair a device

For optional remote access, follow the [508 relay setup](https://github.com/508-dev/t3code-relay) on both devices. From your project directory run `/path/to/t3code/serve-508.sh /path/to/t3code` after building. The separate host uses `~/.508-code-paired` and listens on loopback port 35080. Keep the pairing link private. Paired users can operate your coding environment. Stop the host and both connectors when finished.

### Private team relay on Mac

1. Start the paired Linux host above and [enroll its host profile](https://github.com/508-dev/t3code-relay/blob/6ef73604e8b1f744e0664f09f386e22fe93c110a/docs/managed.md). Each pair needs a new profile.
2. On the Mac, open **Settings → Environments → Add Environment → 508 Relay**. Give the connection a name and use your operator’s HTTPS address. The proposed 508 address is a placeholder until rollout. Verify the address before registering.
3. Sign in through the browser, confirm your devices, compare the fingerprints, then approve your own pair. Check both local trust prompts. No administrator ticket or Devbox account is required.
4. Select **Pair with 508 Code**. Enter the separate application pairing code from the host. For an existing environment use **Add route** to verify the same environment ID. Grant application access only to a trusted host.
5. **Automatic** tries direct Tailscale first on each new stream, then the private encrypted broker. **Direct only** and **Relay only** restrict the transport. SSH stays independent. Changing modes closes existing streams. Pause stops this connector, while revocation in the portal retires the pair. Neither removes separate application or SSH grants.

The native connector stores a distinct profile per pair in Electron user data. The MIT-licensed connector sources under `apps/desktop/vendor/relay` come from [508 Relay](https://github.com/508-dev/t3code-relay). Only the endpoint code is included. Keep the license, reapply the Node namespace import style and omit broker and allowlist functions when updating.

## Development

The default branch `508` contains the full source. Start with [desktop](apps/desktop), [server](apps/server), [web](apps/web) or [shared policy](packages/shared). Run `pnpm exec vp test run packages/shared/src/managedPolicyFile.test.ts` to exercise the policy. Submit changes against `508`.

This independent fork starts at [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff). Bring upstream releases into a review branch and verify policy, packaging and sandboxed launch before merging. T3 Tools, Inc. has no affiliation with this project. See the [MIT license](LICENSE) and [upstream trademark terms](TRADEMARK.md).

## Reviewing upstream releases

Run `./scripts/check-508-upstream.sh <fetched-upstream-ref>` from a committed 508 branch with Git 2.38 or newer. It previews merge conflicts and flags changes to startup, packaging, managed policy and common reporting integrations. Review flagged files manually. This heuristic can miss new reporting paths. Run `./build-508.sh` on the integration branch to check the bundled privacy defaults.

## Workflow features

Right-click a thread and choose **Hide thread** to silence its desktop notifications and move it to **Hidden**. Open that shelf to read or unhide it. Hiding does not stop work or restrict access. MCP callers can create threads with `hidden: true` and use `t3_thread_organize` to hide or unhide them.

For operating MCP sessions, `auth session issue --subject mcp-client` accepts `--runtime-mode-ceiling`. The default remains `approval-required`. Higher modes allow more autonomous actions within the managed policy.

Thanks to Kenneth Ballenegger for the ideas behind thread hiding, project scan isolation and cleanup, MCP permission ceilings, approval summaries and upstream compatibility and telemetry checks.
