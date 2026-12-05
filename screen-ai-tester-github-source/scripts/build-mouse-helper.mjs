import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const sourceFile = path.resolve(projectRoot, 'native/mouse-hook-helper/Program.cs');
const outDir = path.resolve(projectRoot, 'resources/bin');
const outExe = path.resolve(outDir, 'mouse-hook-helper.exe');

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];

const cscPath = cscCandidates.find((p) => fs.existsSync(p));
if (!cscPath) {
  console.error(
    '[build-mouse-helper] Không tìm thấy trình biên dịch C# (.NET Framework 4.x csc.exe) trên Windows.'
  );
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

if (fs.existsSync(outExe) && fs.existsSync(sourceFile)) {
  const srcTime = fs.statSync(sourceFile).mtimeMs;
  const exeTime = fs.statSync(outExe).mtimeMs;
  if (exeTime >= srcTime) {
    console.log('Win32 mouse hook helper is up to date -> resources/bin/mouse-hook-helper.exe');
    process.exit(0);
  }
}

try {
  execFileSync(
    cscPath,
    ['/nologo', '/optimize+', '/target:exe', `/out:${outExe}`, sourceFile],
    { stdio: 'inherit' }
  );
  const stat = fs.statSync(outExe);
  console.log(
    `Compiled Win32 mouse hook helper -> resources/bin/mouse-hook-helper.exe (${Math.round(
      stat.size / 1024
    )} KB)`
  );
} catch (err) {
  console.error('[build-mouse-helper] Biên dịch thất bại:', err);
  process.exit(1);
}
