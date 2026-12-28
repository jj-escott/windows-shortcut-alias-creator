# Shortcut Creator

A lightweight local web utility for creating Windows `.lnk` shortcuts in `C:\_LOCALdata\shortcuts` (useful for registering custom Run dialog aliases).

## Features

- **Clipboard Autofill**: Reads the Windows clipboard on launch (and via the paste button) to auto-populate URLs or local/UNC file and folder paths, and suggests a lowercase alias name.
- **Smart Launcher Selection**: Automatically selects **Direct Path** for local/UNC file or folder paths and **Chrome** for URLs.
- **Launcher Options**:
  - **Chrome** (`C:\Program Files\Google\Chrome\Application\chrome.exe`)
  - **Edge** (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`)
  - **Direct Path** (folders, files, or protocols)
  - **System App** (executables scanned from existing `.lnk` files in `C:\_LOCALdata\shortcuts`)
  - **Custom Executable** (any executable path)
- **Overwrite Warning**: Checks existing `.lnk` aliases in real time and warns before overwriting.
- **Safe PowerShell Escaping**: Uses single-quoted PowerShell literals (`psString`) so backslashes, `$` signs, and quotes in paths or URLs are passed verbatim to `WScript.Shell`.
- **Auto-Shutdown**: Automatically closes the local server after creating a shortcut, when cancelled, or after 3 minutes of inactivity.

## Requirements

- Windows
- [Node.js](https://nodejs.org/) (uses built-in `http`, `fs`, `path`, and `child_process` modules — no `npm install` needed)
- PowerShell (`powershell.exe`)

## Usage

```powershell
node server.js
```

The server starts at `http://localhost:3344` and opens it in your default browser.

1. Enter or review the **Shortcut Alias** (saved as `C:\_LOCALdata\shortcuts\<alias>.lnk`).
2. Enter or paste the **Target URL or Path**.
3. Choose a **Launcher / Target Executable**.
4. Click **Create Shortcut**.

## Files

- `server.js` — Local HTTP server, PowerShell bridge, shortcut scanner, and `.lnk` creator.
- `public/index.html` — Single-page frontend UI.
