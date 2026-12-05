import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface DataDirectoryInfo {
  dataDir: string;
  isPortableMode: boolean;
}

/**
 * Resolves where settings.json and secrets.dat are stored.
 * Supports Portable Mode when launched via electron-builder portable (PORTABLE_EXECUTABLE_DIR)
 * or when a "portable.flag" file exists alongside the application executable.
 */
export function resolveDataDirectory(): DataDirectoryInfo {
  const portableEnvDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableEnvDir && portableEnvDir.trim()) {
    const dir = path.join(portableEnvDir.trim(), 'data');
    try {
      fs.mkdirSync(dir, { recursive: true });
      return { dataDir: dir, isPortableMode: true };
    } catch {
      // Fallback to standard userData if directory is read-only
    }
  }

  if (app.isPackaged) {
    const exeDir = path.dirname(app.getPath('exe'));
    const flagPath = path.join(exeDir, 'portable.flag');
    if (fs.existsSync(flagPath)) {
      const dir = path.join(exeDir, 'data');
      try {
        fs.mkdirSync(dir, { recursive: true });
        return { dataDir: dir, isPortableMode: true };
      } catch {
        // Fallback to userData if read-only location
      }
    }
  }

  return {
    dataDir: app.getPath('userData'),
    isPortableMode: false,
  };
}
