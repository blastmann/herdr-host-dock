# Host Dock · 主机坞

**v0.1.0** is a read-only Linux monitor for Herdr. Open a native pane beside your terminal, select a connected remote and inspect resource usage, services, containers, guests and mounts. The pane starts in English. Select **ZH** for simplified Chinese or **EN** to switch back.

| ZIP | Folder in the archive | Command palette |
| --- | --- | --- |
| `host-dock-v0.1.0.zip` | `mods/host-dock/` | **Host Dock · Open in right split** |
| `host-dock-dev-v0.1.0.zip` | `mods/host-dock-dev/` | **Host Dock DEV · Offline preview in right split** |

Choose the first package for connected hosts. The optional [development preview](#offline-development-preview) uses fictional data only. Both packages use `place: none` and register separate commands. Opening either command keeps the focused terminal on the left.

## Install, upgrade and roll back

Follow the instructions for the **computer running the Herdr desktop app**. Keep your monitored Linux servers unchanged. The packaged mods need Herdr with GPUI mod and `pane.split` support. They run without Node.js or npm.

**[Linux · Bash](#linux-bash)** · **[Windows · PowerShell 7](#windows-powershell-7)** · [Release files and checksums](https://github.com/blastmann/herdr-host-dock/releases/tag/v0.1.0)

- Run the commands as your normal user in a separate terminal outside Herdr. Keep the same shell open for all steps. Use the same `HERDR_APP_HOME` as the desktop app, if set.
- Choose `host-dock` for monitoring or `host-dock-dev` for the offline preview. Each has its own folder. To upgrade, select the new release tag and repeat the download and verification steps.
- Check the printed destination and ZIP contents before changing anything. Mods run with your account's privileges. Expect one `mods/<id>/` folder containing only `mod.json`, JavaScript and SVGs. **Stop on any error.**
- Close the Host Dock panes and quit the desktop app before installing, upgrading or rolling back. Run **either** the first install **or** the upgrade block. Keep the printed work directory until you have verified the result.

### Linux (Bash)

Use Bash with `curl`, GNU coreutils, `awk` and `unzip`. The default destination is `~/.config/herdr-app/mods/host-dock`.

#### Download and verify

```bash
id=host-dock  # or host-dock-dev
version=v0.1.0
base="https://github.com/blastmann/herdr-host-dock/releases/download/$version"
zip="$id-$version.zip"
app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
dest="$app/mods/$id"
work=$(mktemp -d "$HOME/$id.XXXXXXXX")
printf 'Destination: %s\nKeep for rollback: %s\n' "$dest" "$work"
(
  set -eu
  cd "${work:?}"
  curl -fsSL "$base/$zip" -o "$zip"
  curl -fsSL "$base/SHA256SUMS.txt" -o SHA256SUMS.txt
  awk -v file="$zip" '$2 == file {print $1 "  " file}' SHA256SUMS.txt | sha256sum --check -
  unzip -l "$zip"
  unzip -q "$zip"
  test -f "mods/$id/main.js"
  test -f "mods/$id/mod.json"
)
```

Check for `OK` next to the selected ZIP. The other ZIP is optional.

#### First install

```bash
(
  set -eu
  [[ ! -e "$dest" && ! -L "$dest" ]] || { echo "Already installed. Use Upgrade."; exit 1; }
  [[ -f "${work:?}/mods/$id/mod.json" ]]
  mkdir -p -- "$app/mods"
  mv -T -- "${work:?}/mods/$id" "$dest"
)
```

#### Upgrade

The complete previous folder moves to `$work/previous`. This keeps obsolete files out of the new version.

```bash
(
  set -eu
  [[ -f "$dest/mod.json" && ! -L "$dest" ]]
  [[ -f "${work:?}/mods/$id/main.js" && -f "$work/mods/$id/mod.json" ]]
  [[ ! -e "$work/previous" && ! -L "$work/previous" ]]
  mv -T -- "$dest" "$work/previous"
  mv -T -- "$work/mods/$id" "$dest"
)
```

#### Roll back an upgrade

Use the **same** `work` and `dest` values printed above. If you reopened the shell, set them to those saved paths. The commands preserve the replacement in `$work/withdrawn` and also work if the upgrade stopped after making the backup.

```bash
(
  set -eu
  [[ -f "${work:?}/previous/mod.json" && ! -e "$work/withdrawn" ]]
  [[ ! -L "${dest:?}" && ! -L "$work/withdrawn" ]]
  if [[ -d "$dest" ]]; then
    [[ -f "$dest/mod.json" ]]
    mv -T -- "$dest" "$work/withdrawn"
  fi
  mv -T -- "$work/previous" "$dest"
)
```

### Windows (PowerShell 7)

Use PowerShell 7. The default destination is `$HOME\.config\herdr-app\mods\host-dock`.

#### Download and verify

```powershell
$id = 'host-dock'  # or host-dock-dev
$version = 'v0.1.0'
$base = "https://github.com/blastmann/herdr-host-dock/releases/download/$version"
$zip = "$id-$version.zip"
$app = $env:HERDR_APP_HOME ? $env:HERDR_APP_HOME : (Join-Path $HOME '.config/herdr-app')
$dest = Join-Path $app "mods/$id"
$work = Join-Path $HOME "$id-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
"Destination: $dest"
"Keep for rollback: $work"
& {
    $ErrorActionPreference = 'Stop'
    $file = Join-Path $work $zip
    $sums = Join-Path $work 'SHA256SUMS.txt'
    Invoke-WebRequest "$base/$zip" -OutFile $file
    Invoke-WebRequest "$base/SHA256SUMS.txt" -OutFile $sums
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    if ((Get-Content -LiteralPath $sums) -notcontains "$hash  $zip") {
        throw "Missing or mismatched SHA-256 for $zip"
    }
    "SHA-256 OK: $zip"
    $archive = [System.IO.Compression.ZipFile]::OpenRead($file)
    try { $archive.Entries | Select-Object FullName, Length }
    finally { $archive.Dispose() }
    Expand-Archive -LiteralPath $file -DestinationPath $work
    Get-Item -LiteralPath "$work/mods/$id/main.js", "$work/mods/$id/mod.json" | Select-Object Name
}
```

#### First install

```powershell
& {
    $ErrorActionPreference = 'Stop'
    if (Test-Path -LiteralPath $dest) { throw 'Already installed. Use Upgrade.' }
    if (!(Test-Path -LiteralPath "$work/mods/$id/mod.json")) { throw 'Missing staged mod.' }
    New-Item -ItemType Directory -Path (Join-Path $app 'mods') -Force | Out-Null
    Move-Item -LiteralPath (Join-Path $work "mods/$id") -Destination $dest
}
```

#### Upgrade

The complete previous folder moves to `$work\previous`. Keep it outside Herdr's mod directory.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $previous = Join-Path $work 'previous'
    $staged = Join-Path $work "mods/$id"
    if (Test-Path -LiteralPath $previous) { throw 'Backup already exists.' }
    if (!(Test-Path -LiteralPath "$staged/main.js") -or !(Test-Path -LiteralPath "$staged/mod.json")) {
        throw 'Missing staged mod.'
    }
    if (!(Test-Path -LiteralPath "$dest/mod.json") -or (Get-Item -LiteralPath $dest).LinkType) {
        throw 'Check the installed mod folder.'
    }
    Move-Item -LiteralPath $dest -Destination $previous
    Move-Item -LiteralPath $staged -Destination $dest
}
```

#### Roll back an upgrade

Use the **same** `$work` and `$dest` values printed above. If you reopened PowerShell, set them to those saved paths. The replacement is preserved in `$work\withdrawn`.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $previous = Join-Path $work 'previous'
    $withdrawn = Join-Path $work 'withdrawn'
    if (!(Test-Path -LiteralPath "$previous/mod.json")) { throw 'Missing backup.' }
    if (Test-Path -LiteralPath $withdrawn) { throw 'Rollback folder already exists.' }
    if (Test-Path -LiteralPath $dest) {
        if ((Get-Item -LiteralPath $dest).LinkType -or !(Test-Path -LiteralPath "$dest/mod.json")) {
            throw 'Check the destination.'
        }
        Move-Item -LiteralPath $dest -Destination $withdrawn
    }
    Move-Item -LiteralPath $previous -Destination $dest
}
```

### Verify in Herdr

Start Herdr, focus a terminal and search the command palette for **Host Dock**. The production command opens the host picker on the right. With no connected hosts it shows connection guidance. The DEV command opens a pane marked **DEV · Offline demo**. Check the language toggle and confirm the terminal remains available.

After a rollback, restart Herdr and check the previous version. A first install has no backup. To undo it, quit Herdr and move only the newly installed mod folder out of `mods`.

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

For the published preview, follow the [Linux](#linux-bash) or [Windows](#windows-powershell-7) steps above with the ID `host-dock-dev`. To build it yourself, run the following from the source root with Node.js 22.15+ on Windows, macOS or Linux.

```sh
node scripts/package.mjs preview
```

For a local build, use the ZIP in `dist/`. Verify it against the SHA-256 printed by the build, extract it into a fresh work directory and use the install or upgrade block for your platform. The `preview/` folder alone lacks the shared UI files. Both IDs can coexist.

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
