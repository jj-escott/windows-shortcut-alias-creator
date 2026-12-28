const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 3344;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Ensure public directory exists
if (!fs.existsSync(PUBLIC_DIR)) {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
}

// Idle timeout management (auto-shutdown if inactive for 3 minutes)
let idleTimer;
function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    console.log('Shutting down server due to inactivity...');
    process.exit(0);
  }, 180000); // 3 minutes
}

// Helper to run PowerShell commands safely via stdin
function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-Command', '-']);
    let stdout = '';
    let stderr = '';
    
    ps.stdout.on('data', (data) => { stdout += data.toString(); });
    ps.stderr.on('data', (data) => { stderr += data.toString(); });
    
    ps.on('close', (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(stderr || `PowerShell exited with code ${code}`));
      }
    });
    
    ps.stdin.write(script);
    ps.stdin.end();
  });
}

// Read the clipboard content using PowerShell
function getClipboard() {
  return runPowerShell('Get-Clipboard');
}

// Scan the C:\_LOCALdata\shortcuts folder for unique launchers and list of aliases
function getLaunchers() {
  const script = `
    $sh = New-Object -ComObject WScript.Shell
    Get-ChildItem "C:\\_LOCALdata\\shortcuts\\*.lnk" | ForEach-Object {
      try {
        $shortcut = $sh.CreateShortcut($_.FullName)
        [PSCustomObject]@{
          Name = $_.Name
          Target = $shortcut.TargetPath
          Arguments = $shortcut.Arguments
        }
      } catch {}
    } | ConvertTo-Json -Compress
  `;
  
  return runPowerShell(script).then(output => {
    if (!output) return { launchers: [], existingAliases: [] };
    try {
      const raw = JSON.parse(output);
      const list = Array.isArray(raw) ? raw : [raw];
      
      const counts = {};
      list.forEach(item => {
        const target = item.Target || '';
        // Only count executable files as launchers
        if (target.toLowerCase().endsWith('.exe')) {
          counts[target] = (counts[target] || 0) + 1;
        }
      });
      
      // Map to sorted list
      const launchers = Object.keys(counts).map(targetPath => {
        const parts = targetPath.split('\\');
        const fileName = parts[parts.length - 1];
        return {
          path: targetPath,
          name: fileName,
          count: counts[targetPath]
        };
      }).sort((a, b) => b.count - a.count);

      // Get list of existing aliases without extension, in lowercase
      const existingAliases = list.map(item => {
        const name = item.Name || '';
        return name.toLowerCase().endsWith('.lnk') ? name.slice(0, -4).toLowerCase() : name.toLowerCase();
      }).filter(Boolean);

      return {
        launchers,
        existingAliases
      };
    } catch (e) {
      console.error('Error parsing JSON from launchers scan:', e);
      return { launchers: [], existingAliases: [] };
    }
  });
}

// Escape a value safely as a PowerShell single-quoted literal
// (JSON.stringify escapes backslashes as \\ and uses double quotes, which
// PowerShell interprets literally as double backslashes and expands $vars.)
function psString(value) {
  return `'${String(value ?? '').replace(/'/g, "''")}'`;
}

// Create a Windows Shortcut (.lnk)
function createShortcut(name, targetPath, launcherPath, argumentsString) {
  let shortcutName = name.endsWith('.lnk') ? name : `${name}.lnk`;
  let shortcutFile = path.join('C:\\_LOCALdata\\shortcuts', shortcutName);
  
  const script = `
    $sh = New-Object -ComObject WScript.Shell
    $lnk = $sh.CreateShortcut(${psString(shortcutFile)})
    ${launcherPath ? `
      $lnk.TargetPath = ${psString(launcherPath)}
      $lnk.Arguments = ${psString(argumentsString)}
    ` : `
      $lnk.TargetPath = ${psString(targetPath)}
    `}
    $lnk.Save()
  `;
  
  return runPowerShell(script);
}

const server = http.createServer((req, res) => {
  resetIdleTimer();
  
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }
  
  if (req.method === 'GET' && req.url === '/') {
    fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err, content) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Error loading index.html');
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(content);
      }
    });
  } else if (req.method === 'GET' && req.url === '/api/clipboard') {
    getClipboard().then(text => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ text }));
    }).catch(err => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    });
  } else if (req.method === 'GET' && req.url === '/api/launchers') {
    getLaunchers().then(data => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    }).catch(err => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    });
  } else if (req.method === 'POST' && req.url === '/api/create') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const { name, target, launcher, customLauncher } = data;
        
        if (!name || !target) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Name and target path/URL are required.' }));
          return;
        }
        
        let launcherPath = null;
        let argumentsString = null;
        
        if (launcher === 'chrome') {
          launcherPath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
          argumentsString = target;
        } else if (launcher === 'edge') {
          launcherPath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
          argumentsString = target;
        } else if (launcher === 'custom') {
          launcherPath = customLauncher;
          argumentsString = target;
        } else {
          // direct launch: target is TargetPath itself
          launcherPath = null;
          argumentsString = null;
        }
        
        createShortcut(name, target, launcherPath, argumentsString).then(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
          
          // Shut down the server shortly after successful creation
          setTimeout(() => {
            console.log(`Shortcut "${name}" created successfully. Shutting down...`);
            process.exit(0);
          }, 1500);
        }).catch(err => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message }));
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
      }
    });
  } else if (req.method === 'POST' && req.url === '/api/shutdown') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true }));
    setTimeout(() => {
      console.log('Shutdown requested via client API. Exiting...');
      process.exit(0);
    }, 500);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`Shortcut Creator server is running at http://localhost:${PORT}`);
  // Open in default browser
  spawn('cmd.exe', ['/c', `start http://localhost:${PORT}`]);
  resetIdleTimer();
});
