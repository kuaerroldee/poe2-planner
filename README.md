# POE2Planner

POE2Planner is a local desktop app for comparing a Path of Building 2 (**PoB2**) character Snapshot with a Target Build and planning affordable upgrades. Live Search and Discord alerts are optional.

## Install from a friend build

1. Open the [project’s GitHub Releases](https://github.com/kuaerroldee/poe2-planner/releases) or use the build link your friend sent you. Download the file for your system and the **SHA256SUMS.txt** from that same build. GitHub Actions downloads arrive as a ZIP. Extract it before verifying the files.
2. Compare the SHA-256 hash of your download with the line for that exact filename in **SHA256SUMS.txt**. If it differs, discard the download. A matching digest checks the file against the manifest. Use a manifest from a source you trust.

| System | Download | Verify the file |
| --- | --- | --- |
| Windows x64 | `-setup.exe` to install or `-portable.exe` to run directly | PowerShell: `Get-FileHash -Algorithm SHA256 -LiteralPath '.\YOUR-FILE.exe'` |
| macOS | `.dmg` for Apple silicon (`arm64`) or Intel (`x64`) | Terminal: `shasum -a 256 "YOUR-FILE.dmg"` |
| Linux x64 | `.AppImage` | Terminal: `sha256sum "YOUR-FILE.AppImage"` |

- **Windows.** Run the verified executable. For the unsigned build, SmartScreen may show **Windows protected your PC**. If you trust the source and the checksum matches, choose **More info → Run anyway** when Windows offers it. If a device policy blocks unsigned apps, ask the device administrator. [Microsoft’s SmartScreen guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)
- **macOS.** Open the disk image and drag **POE2Planner** into **Applications**. Try opening it once. The build uses an ad-hoc signature and is unnotarized. For an unidentified developer warning on a verified build you trust, open **System Settings → Privacy & Security**, then choose **Open Anyway** for POE2Planner and confirm. Use this exception for that app only. [Apple’s Gatekeeper steps](https://support.apple.com/en-us/102445)
- **Linux.** Mark the AppImage executable in your file manager or run `chmod +x "YOUR-FILE.AppImage"`. Open it with FUSE available. If your desktop lacks a tray indicator, launch POE2Planner again to restore the running dashboard.

## First launch and background watches

1. Use the **Setup Wizard** to set your league. Import your character’s PoB2 export with **Sync PoB2**, then add a Target Build or import a friend’s **Guide Preset**.
2. Use **Sign in & Verify Trade2** in Setup if you want Live Search or hit a Cloudflare verification prompt (while signed in, that built-in browser session is used for Trade2 search, fetch, and Live Search requests to `pathofexile.com`, never for public catalog endpoints or `poe.ninja`). Manual `POESESSID` entry remains an optional fallback for Live Search and is not attached to unauthenticated Trade2 search or fetch requests. Add your own Discord webhook only if you want Discord notifications. The wizard explains these options. On Linux, use a desktop keyring such as GNOME Keyring or KWallet for encrypted credential storage.
3. Minimize or close the dashboard to keep Live Search running in the tray. The tray shows the connected watch count, opens the dashboard, and pauses or resumes all watches for the current app session. When paused, the **Live Alerts** drawer also shows the paused status and offers **Resume All Watches** without changing saved slot settings. **Quit POE2Planner** in the tray stops watching and closes the app.

## Where your data stays

| System | Data directory |
| --- | --- |
| Windows | `%LOCALAPPDATA%\POE2Planner` (or `%APPDATA%\POE2Planner` if Local AppData is unavailable) |
| macOS | `~/Library/Application Support/POE2Planner` |
| Linux | `${XDG_CONFIG_HOME:-$HOME/.config}/poe2planner` |

To verify isolation, create a profile, quit, and reopen the app. Your profile should still be available and `poe2planner.sqlite` should be in the OS directory above. Windows portable does the same. Share a **Guide Preset** and the original release download with friends. Keep your SQLite files and credentials private.

## Build desktop artifacts

Run `npm ci` with Node 22, then `npm run package:desktop` and `npm run release:checksums` on the target OS. These produce the configured formats in `release/`. Run **Build desktop artifacts** manually from the repository’s **Actions** page for clean Windows, macOS, and Linux builds. The workflow uploads platform bundles and their manifests for inspection. Attach verified artifacts to a GitHub Release when ready to distribute them.
