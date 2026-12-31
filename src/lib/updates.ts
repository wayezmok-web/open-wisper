export const APP_VERSION = '1.7.1';

const RELEASES_API = 'https://api.github.com/repos/wayezmok-web/open-wisper/releases/latest';
const RELEASES_URL = 'https://github.com/wayezmok-web/open-wisper/releases/latest';

export function compareVersions(a: string, b: string): number {
  const left = String(a)
    .replace(/^v/i, '')
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
  const right = String(b)
    .replace(/^v/i, '')
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export async function checkForUpdates(api?: OpenWisperDesktopApi): Promise<UpdateInfo> {
  if (api?.checkUpdate) {
    try {
      const info = await api.checkUpdate();
      if (info && typeof info === 'object') return info;
    } catch {
      // Use the public GitHub API below.
    }
  }

  const current = APP_VERSION;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    const data = (await response.json()) as { tag_name?: string; html_url?: string };
    const latest = String(data.tag_name || '').replace(/^v/i, '');
    if (!latest) throw new Error('The release has no tag.');
    const url =
      typeof data.html_url === 'string' &&
      data.html_url.startsWith('https://github.com/wayezmok-web/open-wisper/')
        ? data.html_url
        : RELEASES_URL;
    return {
      ok: true,
      current,
      latest,
      updateAvailable: compareVersions(latest, current) > 0,
      url,
    };
  } catch {
    return {
      ok: false,
      current,
      error: 'Could not check for updates. Check your internet connection and try again.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function openUpdatePage(api: OpenWisperDesktopApi | undefined, url?: string): Promise<void> {
  const safe =
    url && url.startsWith('https://github.com/wayezmok-web/open-wisper/') ? url : RELEASES_URL;
  if (api?.openUpdate) {
    try {
      const opened = await api.openUpdate(safe);
      if (opened) return;
    } catch {
      // Open the page directly below.
    }
  }
  window.open(safe, '_blank', 'noopener,noreferrer');
}
