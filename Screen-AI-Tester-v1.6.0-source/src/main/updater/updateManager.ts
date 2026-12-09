import { app, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APP_META } from '../../shared/constants/defaults';
import type { UpdateStatusPayload } from '../../shared/types/update';
import { isNewerVersion, normalizeVersionTag } from '../../shared/utils/semver';

interface GitHubAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

export interface UpdateManagerHooks {
  isPortableMode: boolean;
  onStatusChanged: (status: UpdateStatusPayload) => void;
  onQuitForUpdate: () => void;
}

export class UpdateManager {
  private status: UpdateStatusPayload;
  private downloadUrl: string | null = null;
  private downloadedFilePath: string | null = null;
  private activeAbortController: AbortController | null = null;

  constructor(private readonly hooks: UpdateManagerHooks) {
    this.status = {
      phase: 'idle',
      currentVersion: app.getVersion(),
      isPortableMode: hooks.isPortableMode,
    };
    this.cleanupOldTempInstallers();
  }

  private cleanupOldTempInstallers(): void {
    try {
      const tmpDir = os.tmpdir();
      const entries = fs.readdirSync(tmpDir);
      const now = Date.now();
      for (const name of entries) {
        if (!/^Screen-AI-Tester-Setup-v.+\.exe(\.part)?$/i.test(name)) continue;
        const fullPath = path.join(tmpDir, name);
        try {
          const stat = fs.statSync(fullPath);
          if (now - stat.mtimeMs > 60_000) {
            fs.unlinkSync(fullPath);
          }
        } catch {
          // Ignore locked files
        }
      }
    } catch {
      // Ignore temp scan errors
    }
  }

  public getStatus(): UpdateStatusPayload {
    return { ...this.status };
  }

  public async checkForUpdates(silent = false): Promise<UpdateStatusPayload> {
    if (this.status.phase === 'checking' || this.status.phase === 'downloading') {
      return this.getStatus();
    }

    const currentVersion = app.getVersion();
    if (!silent) {
      this.updateStatus({
        phase: 'checking',
        currentVersion,
        isPortableMode: this.hooks.isPortableMode,
      });
    }

    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), 12_000);

    try {
      const apiUrl = `https://api.github.com/repos/${APP_META.githubRepo}/releases/latest`;
      const response = await fetch(apiUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Screen-AI-Tester/${currentVersion}`,
        },
        signal: abortController.signal,
      });

      if (response.status === 404) {
        return this.updateStatus({
          phase: 'up_to_date',
          currentVersion,
          isPortableMode: this.hooks.isPortableMode,
          lastCheckedAt: Date.now(),
        });
      }

      if (!response.ok) {
        throw new Error(`GitHub trả về mã HTTP ${response.status}`);
      }

      const release = (await response.json()) as GitHubReleaseResponse;
      const latestTag = release.tag_name ?? '';
      const latestVersion = normalizeVersionTag(latestTag);

      if (!latestVersion || !isNewerVersion(latestVersion, currentVersion)) {
        this.downloadUrl = null;
        return this.updateStatus({
          phase: 'up_to_date',
          currentVersion,
          latestVersion: latestVersion || currentVersion,
          releaseUrl: release.html_url,
          isPortableMode: this.hooks.isPortableMode,
          lastCheckedAt: Date.now(),
        });
      }

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const selectedAsset = this.selectBestAsset(assets);

      this.downloadUrl = selectedAsset?.browser_download_url ?? null;
      this.downloadedFilePath = null;

      return this.updateStatus({
        phase: 'available',
        currentVersion,
        latestVersion,
        releaseTitle: release.name || `Screen AI Tester v${latestVersion}`,
        releaseNotes:
          (release.body ?? '').trim() ||
          'Bản cập nhật mới đã sẵn sàng với các cải tiến và sửa lỗi.',
        releaseUrl:
          release.html_url || `https://github.com/${APP_META.githubRepo}/releases/latest`,
        publishedAt: release.published_at,
        assetName: selectedAsset?.name,
        assetSizeBytes: selectedAsset?.size,
        isPortableMode: this.hooks.isPortableMode,
        lastCheckedAt: Date.now(),
      });
    } catch (err) {
      if (silent) {
        // Stay completely quiet on background startup check failures (e.g. offline)
        return this.getStatus();
      }
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Quá thời gian kiểm tra cập nhật từ GitHub.'
          : 'Không thể kiểm tra cập nhật. Vui lòng kiểm tra kết nối Internet.';
      return this.updateStatus({
        phase: 'error',
        currentVersion,
        isPortableMode: this.hooks.isPortableMode,
        error: msg,
        lastCheckedAt: Date.now(),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  public async downloadAndInstall(): Promise<UpdateStatusPayload> {
    if (this.status.phase === 'downloading') {
      return this.getStatus();
    }

    if (
      this.status.phase === 'ready' &&
      this.downloadedFilePath &&
      fs.existsSync(this.downloadedFilePath)
    ) {
      await this.launchDownloadedUpdate();
      return this.getStatus();
    }

    if (!this.downloadUrl || !this.status.assetName) {
      // Fallback: open GitHub Release page in browser if no matching asset was attached
      if (this.status.releaseUrl) {
        await shell.openExternal(this.status.releaseUrl);
      }
      return this.updateStatus({
        ...this.status,
        phase: 'error',
        error:
          'Không tìm thấy tệp cài đặt tương thích trong bản phát hành GitHub. Đã mở trang Releases để bạn tải thủ công.',
      });
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;

    const targetDir = this.hooks.isPortableMode ? app.getPath('downloads') : os.tmpdir();
    const safeVersion = (this.status.latestVersion ?? 'latest').replace(/[^0-9A-Za-z._-]/g, '');
    const finalFileName = this.hooks.isPortableMode
      ? `Screen-AI-Tester-Portable-v${safeVersion}.zip`
      : `Screen-AI-Tester-Setup-v${safeVersion}.exe`;
    const finalPath = path.join(targetDir, finalFileName);
    const partPath = `${finalPath}.part`;

    this.updateStatus({
      ...this.status,
      phase: 'downloading',
      downloadPercent: 0,
      downloadedBytes: 0,
      totalBytes: this.status.assetSizeBytes ?? 0,
      error: undefined,
    });

    try {
      const response = await fetch(this.downloadUrl, {
        headers: {
          'User-Agent': `Screen-AI-Tester/${this.status.currentVersion}`,
        },
        signal: abortController.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`Tải bản cập nhật thất bại (HTTP ${response.status}).`);
      }

      const contentLengthHeader = response.headers.get('content-length');
      const totalBytes =
        contentLengthHeader && Number.isFinite(Number(contentLengthHeader))
          ? Number(contentLengthHeader)
          : this.status.assetSizeBytes ?? 0;

      fs.mkdirSync(targetDir, { recursive: true });
      const writeStream = fs.createWriteStream(partPath);
      const reader = response.body.getReader();

      let downloadedBytes = 0;
      let lastEmit = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;

          downloadedBytes += value.byteLength;
          if (!writeStream.write(value)) {
            await new Promise<void>((resolve) => writeStream.once('drain', resolve));
          }

          const now = Date.now();
          if (now - lastEmit >= 150) {
            lastEmit = now;
            const percent =
              totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
            this.updateStatus({
              ...this.status,
              phase: 'downloading',
              downloadPercent: percent,
              downloadedBytes,
              totalBytes,
            });
          }
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });
      }

      // Basic integrity sanity check (> 1 MB)
      const stat = fs.statSync(partPath);
      if (stat.size < 1024 * 1024) {
        throw new Error('Tệp tải về bị lỗi hoặc không đầy đủ. Vui lòng thử lại.');
      }

      if (fs.existsSync(finalPath)) {
        fs.unlinkSync(finalPath);
      }
      fs.renameSync(partPath, finalPath);

      this.downloadedFilePath = finalPath;
      this.activeAbortController = null;

      this.updateStatus({
        ...this.status,
        phase: 'ready',
        downloadPercent: 100,
        downloadedBytes: stat.size,
        totalBytes: stat.size,
      });

      // Automatically trigger installation / reveal file
      await this.launchDownloadedUpdate();
      return this.getStatus();
    } catch (err) {
      this.activeAbortController = null;
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // Ignore cleanup errors
      }

      if (err instanceof Error && err.name === 'AbortError') {
        return this.updateStatus({
          ...this.status,
          phase: 'available',
          downloadPercent: undefined,
          downloadedBytes: undefined,
          error: undefined,
        });
      }

      return this.updateStatus({
        ...this.status,
        phase: 'error',
        error:
          err instanceof Error
            ? `Lỗi tải bản cập nhật: ${err.message}`
            : 'Không thể tải bản cập nhật từ GitHub.',
      });
    }
  }

  public cancelDownload(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
  }

  public async launchDownloadedUpdate(): Promise<void> {
    if (!this.downloadedFilePath || !fs.existsSync(this.downloadedFilePath)) {
      return;
    }

    if (this.hooks.isPortableMode) {
      // Portable users extract the downloaded ZIP cleanly over their folder
      shell.showItemInFolder(this.downloadedFilePath);
      return;
    }

    // Launch the NSIS Setup.exe and exit the running app so files are unlocked cleanly
    const openError = await shell.openPath(this.downloadedFilePath);
    if (openError) {
      this.updateStatus({
        ...this.status,
        phase: 'error',
        error: `Không thể tự mở bộ cài cập nhật: ${openError}`,
      });
      return;
    }

    setTimeout(() => {
      this.hooks.onQuitForUpdate();
    }, 500);
  }

  public async openReleasePage(): Promise<void> {
    const url =
      this.status.releaseUrl || `https://github.com/${APP_META.githubRepo}/releases/latest`;
    await shell.openExternal(url);
  }

  private selectBestAsset(assets: GitHubAsset[]): GitHubAsset | undefined {
    if (this.hooks.isPortableMode) {
      return (
        assets.find((a) => /portable.*\.zip$/i.test(a.name)) ??
        assets.find((a) => /\.zip$/i.test(a.name))
      );
    }

    return (
      assets.find((a) => /setup.*\.exe$/i.test(a.name)) ??
      assets.find((a) => /\.exe$/i.test(a.name))
    );
  }

  private updateStatus(next: UpdateStatusPayload): UpdateStatusPayload {
    this.status = next;
    this.hooks.onStatusChanged({ ...next });
    return { ...next };
  }

  public dispose(): void {
    this.cancelDownload();
  }
}
