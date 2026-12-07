import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const unpackedDir = path.resolve(projectRoot, 'release/win-unpacked');
const stagingDir = path.resolve(projectRoot, 'release/Screen-AI-Tester-Portable');
const outZip = path.resolve(projectRoot, 'release/Screen-AI-Tester-Portable.zip');

if (!fs.existsSync(unpackedDir)) {
  console.error(
    '[package-portable] Không tìm thấy thư mục release/win-unpacked. Hãy chạy electron-builder trước.'
  );
  process.exit(1);
}

// Clean previous portable artifacts
fs.rmSync(stagingDir, { recursive: true, force: true });
fs.rmSync(outZip, { force: true });

// Copy unpacked Electron app into portable staging folder
fs.cpSync(unpackedDir, stagingDir, { recursive: true });

// Place portable.flag beside Screen AI Tester.exe so resolveDataDirectory() stores settings in ./data/
fs.writeFileSync(
  path.join(stagingDir, 'portable.flag'),
  [
    'Screen AI Tester — Portable Mode',
    'Xoa file nay neu ban muon ung dung luu cau hinh vao %APPDATA% cua Windows.',
    'Luu y bao mat: API Key duoc ma hoa bang Windows DPAPI gan voi tai khoan Windows hien tai.',
    'Khi copy thu muc Portable sang may tinh khac, ban can nhap lai Gemini API Key tren may moi.',
  ].join('\r\n'),
  'utf8'
);

// Create clean ZIP archive via PowerShell Compress-Archive
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path "${stagingDir}\\*" -DestinationPath "${outZip}" -CompressionLevel Optimal -Force`,
  ],
  { stdio: 'inherit' }
);

// Remove temporary staging directory to keep release/ clean
fs.rmSync(stagingDir, { recursive: true, force: true });

const stat = fs.statSync(outZip);
console.log(
  `Created Portable archive -> release/Screen-AI-Tester-Portable.zip (${(
    stat.size /
    (1024 * 1024)
  ).toFixed(1)} MB)`
);
