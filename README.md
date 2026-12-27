# Host Dock · 主机坞

**v0.1.0** is a read-only Linux monitor for Herdr. Open a native pane beside your terminal, select a connected remote and inspect resource usage, services, containers, guests and mounts. The pane starts in English. Select **ZH** for simplified Chinese or **EN** to switch back.

| ZIP | Folder in the archive | Command palette |
| --- | --- | --- |
| `host-dock-v0.1.0.zip` | `mods/host-dock/` | **Host Dock · Open in right split** |
| `host-dock-dev-v0.1.0.zip` | `mods/host-dock-dev/` | **Host Dock DEV · Offline preview in right split** |

Choose the first package for connected hosts. The optional [development preview](#offline-development-preview) uses fictional data only. Both packages use `place: none` and register separate commands. Opening either command keeps the focused terminal on the left.

## Install, upgrade and roll back

You need Herdr with support for GPUI mods, palette commands and `pane.split`. The packaged mod runs inside Herdr without Node.js or npm. The SDK can change between Herdr releases. Check the public mod development guide and type declarations supplied with your version.

1. **Inspect before installing.** Review the source and ZIP entries. Mods execute with your account's privileges. Verify the SHA-256 against your trusted build or release digest. Each ZIP should contain one `mods/<id>/` directory with only `mod.json`, JavaScript and SVGs. Extract it into a fresh staging folder outside the application home.
2. **Locate the destination.** Use the `mods` folder in the target Herdr app home. The default home is `~/.config/herdr-app`. A custom `HERDR_APP_HOME` takes precedence. Confirm the desktop app and your shell refer to the same location. Avoid replacing the entire `mods` folder.
3. **Back up for upgrades.** Close Host Dock panes and exit Herdr. If the destination ID already exists, verify its ownership and move that entire mod folder to a new backup location outside the app home. Confirm the backup is complete and the original destination is absent. Installing over an old folder can leave obsolete files behind.
4. **Install one mod.** Copy only the staged `mods/host-dock` folder into the app's `mods` directory. Check that `mods/host-dock/main.js` and `mods/host-dock/mod.json` are direct children of the mod directory. Leave other mods, settings, keybindings and layouts untouched.
5. **Verify.** Start Herdr, focus a terminal and run the matching command. Check that the right pane shows the host picker, that the language button works and that the terminal remains available. With no ready remote, the picker explains how to connect a Linux host. No sample is taken before a selection.
6. **Roll back if needed.** Close the pane and exit Herdr. Confirm the exact ID, move the new or incomplete folder outside the app home and restore the verified backup to its original location. For a first install, leave the destination absent. Restart Herdr and verify the previous behavior.

For a read-only package inspection on Windows with PowerShell 7, run the following from the source root after building. Compare the digest before copying files.

```powershell
$zip = (Resolve-Path -LiteralPath './dist/host-dock-v0.1.0.zip' -ErrorAction Stop).Path
Get-FileHash -LiteralPath $zip -Algorithm SHA256
$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
try { $archive.Entries | Select-Object FullName, Length }
finally { $archive.Dispose() }
```

## Use the monitor

- **Choose a host.** Connect a Linux remote in Herdr, refresh the list and click its card. Only ready, non-temporary connections with valid names appear. Confirm the target runs Linux. Host Dock never creates connections, chooses the first entry automatically or falls back to local execution.
- **Refresh or stop.** The first sample runs immediately, then every 10 seconds while Herdr reports the window as visible. Use the refresh icon for an extra sample. Switching tabs can leave the window visible. Choose **Switch host** or close the pane to stop. After a detected disconnect the pane clears the snapshot, histories and logs and requires a new selection. A restored split starts with a fresh selection.
- **Read the charts.** CPU and network rates need consecutive samples. A dash means the value is unavailable. Network history spans up to 60 samples. Mint shows receive and violet shows send, both rising from the same zero baseline with local clock labels. Gaps break the line. At 680 logical pixels or wider, CPU and memory show up to 32 recent samples and disk usage has a segmented bar. Usage at 90% or higher is amber. A snapshot becomes stale after 30 seconds without a successful sample.
- **Inspect workloads.** Services, Docker and PVE guests sort issues first, then running, transitioning or paused, and completed or stopped entries. Within a group, names sort case-insensitively. Each list pages independently in groups of three. Issue totals include every page. Hover a compact status icon or truncated name for its full label. Use Herdr's pane zoom to expand the view.
- **View logs deliberately.** Only a service or container in the current list has a log action. Click **Logs** or its icon for one request. Refreshing metrics does not fetch logs. Close the panel or change its list page to clear it. The pane also clears logs automatically after 60 seconds.

## Permissions and privacy

Host Dock uses Herdr's `machines()` for the picker and runs fixed read-only commands through `exec` on the selected remote. It checks readiness before each request, uses separate argument arrays with a minimal environment and never requests elevation. Commands already in flight can finish after a switch. Their results are discarded.

| Data | Remote requirements |
| --- | --- |
| CPU, memory, uptime, network | Linux procfs, `/usr/bin/env` and `awk` |
| Disk and mounts | `df -l -P -k` for local capacity. Known network mounts come from the kernel mount table and may show unknown capacity. |
| Services and journal | systemd with `systemctl` and permission to use `journalctl` for logs |
| Docker | Docker CLI and access to the remote's local Docker socket |
| PVE guests | Permission to list guests with `qm` or `pct` |

Core sampling and log requests have a three-second deadline. Optional queries have a 2.5-second deadline. Missing tools or insufficient permissions can leave sections unavailable. An empty list means the query succeeded without entries. Use existing least-privilege access. Docker socket access in particular can grant broad control, so leave unsupported sections unavailable if necessary.

Selection, language, metrics and logs stay in pane memory. The mod writes no snapshots, credentials, host inventory or telemetry. Herdr and the remote system can have their own auditing policies. Log requests ask for the last 30 lines and display up to 240 characters per line. Redaction is best effort. Sensitive content can still appear, so review access and screen sharing before opening logs.

## Offline development preview

Build the preview explicitly from the source root with Node.js 22.15+ on Windows, macOS or Linux. These commands work in PowerShell 7 and POSIX shells.

```sh
node scripts/package.mjs preview
```

Use the installation steps above with **host-dock-dev** throughout, including the backup and rollback paths. Use the generated ZIP, since `preview/` contains only the development-specific sources. Both IDs can coexist. The preview never changes production files.

Run **Host Dock DEV · Offline preview in right split**. A persistent **DEV · Offline demo** banner identifies the pane. It opens directly on fictional, locally generated readings. Try refreshing, resizing, switching language, paging and opening synthetic logs. **Exit preview** returns to the offline start screen. No machine discovery, remote commands or network connection are needed. The preview omits the collector and remote command modules.

## Build and test from source

Use Node.js 22.15+ for the built-in test runner, module hooks and ZIP writer. No package installation is required. Run each step from the source root and stop on any failure.

```sh
node --version
node --test
node scripts/package.mjs release
node scripts/package.mjs preview
node scripts/check-host-dock.mjs --packages
```

- **Tests** run on synthetic inputs without Herdr. They cover collection, disconnects, late replies, log limits, sorting, chart geometry, status icons and both packaged entry points. Tests read the ZIP directories, validate checksums and load modules directly from archive entries with a recording SDK substitute.
- **Packaging** writes versioned ZIPs to `dist/` and prints SHA-256 digests. Each build uses explicit filenames, LF text, sorted entries, a fixed timestamp and uncompressed ZIP records. Generated SDK files, configuration, checks, tests and unrelated files are excluded. Repeating an identical build verifies the existing bytes. Move a conflicting archive aside before rebuilding.
- **Native checks** require `herdr-app` on PATH. The `--packages` flag first compares both ZIPs with the source builds. Without it, `node scripts/check-host-dock.mjs` works directly from source. Each check uses its own app, core, user and temporary directories under the ignored `.checks/` folder. Copies are retained for inspection. The checks render the real empty picker, a static preview, eight additional synthetic views and all 18 compact status rows. They start no sampling timers or host discovery.
- **Scope** includes module loading and construction of eager native elements. Actual window layout, SVG rasterization, interaction timing and remote tool compatibility require separate manual validation.
