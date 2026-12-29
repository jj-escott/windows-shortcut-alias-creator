# Shortcut Creator

A lightweight local web utility for creating Windows `.lnk` shortcuts in `C:\_LOCALdata\shortcuts` (useful for registering custom Run dialog aliases).

## Features

- **Clipboard Autofill**: Reads the Windows clipboard on launch (and via the paste button) to auto-populate URLs or local/UNC file and folder paths, and suggests a lowercase alias name.
- **Smart Launcher Selection**: Automatically selects **Direct Path** for local/UNC file or folder paths and **Chrome** for URLs.
- **Shortcut Management**: Browse saved shortcuts, edit their target, rename aliases, or delete shortcuts with confirmation.
- **Launcher Options**:
  - **Chrome** (`C:\Program Files\Google\Chrome\Application\chrome.exe`)
  - **Edge** (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`)
  - **Direct Path** (folders, files, or protocols)
  - **System App** (executables scanned from existing `.lnk` files in `C:\_LOCALdata\shortcuts`)
  - **Custom Executable** (any executable path)
- **Overwrite Protection**: Warns before overwriting existing aliases and requires explicit confirmation.
- **Local API Protection**: Binds to loopback and protects API requests with a per-launch token.
- **Safe PowerShell Escaping**: Uses single-quoted PowerShell literals (`psString`) so backslashes, `$` signs, and quotes in paths or URLs are passed verbatim to `WScript.Shell`.
- **Offline-Friendly UI**: Uses system fonts and supports keyboard navigation, screen readers, and reduced-motion preferences.
- **Auto-Shutdown**: Automatically closes the local server after creating a shortcut, when cancelled, or after 3 minutes of inactivity.

## Requirements

- Windows
- [Node.js](https://nodejs.org/) (uses built-in `http`, `fs`, `path`, and `child_process` modules — no `npm install` needed)
- PowerShell (`powershell.exe`)

## Usage

```powershell
node server.js
```

The server starts at `http://127.0.0.1:3344` and opens it in your default browser. It accepts API calls only from the served UI and stops after creating a shortcut, when cancelled, or after 3 minutes of inactivity.

1. Enter or review the **Shortcut Alias** (saved as `C:\_LOCALdata\shortcuts\<alias>.lnk`).
2. Enter or paste the **Target URL or Path**.
3. Choose a **Launcher / Target Executable**.
4. Click **Create Shortcut**.

Use **Existing Shortcuts** below the form to edit, rename, delete, or refresh saved shortcuts. Editing a shortcut loads its current target into the form; saving over the existing alias requires confirmation. Rename and delete actions are also confirmed or conflict-checked.

## Tests

Run the focused validation tests with:

```powershell
node --test shortcut-service.test.js
```

## Files

- `server.js` — Loopback HTTP server, API authorization, and request routing.
- `shortcut-service.js` — PowerShell integration, `.lnk` inventory, validation, and shortcut operations.
- `shortcut-service.test.js` — Focused alias and request-value validation tests.
- `public/index.html` — Single-page frontend UI.
