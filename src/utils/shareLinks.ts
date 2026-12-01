import { AppItem } from '../types/store';
import { getAppPackageFile } from './fileStore';

/**
 * Checks if the current browser location is a private AI Studio dev sandbox
 * (ais-dev-* URLs return 403 Forbidden to other users).
 */
export function isPrivatePreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host.startsWith('ais-dev-') || host === 'localhost' || host === '127.0.0.1';
}

/**
 * Converts a private ais-dev-* origin into a public shareable origin
 * so shared links never cause a 403 Forbidden error for external users.
 */
export function getPublicBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const { origin, pathname, hostname } = window.location;

  let publicOrigin = origin;
  if (hostname.startsWith('ais-dev-')) {
    publicOrigin = origin.replace('://ais-dev-', '://ais-pre-');
  }

  return `${publicOrigin}${pathname}`;
}

/**
 * Normalizes external download URLs (e.g., converts Google Drive view links
 * into direct download links when possible).
 */
export function normalizeExternalDownloadUrl(rawUrl: string): string {
  const url = rawUrl.trim();
  if (!url) return '';

  // Convert Google Drive share link: https://drive.google.com/file/d/FILE_ID/view...
  const gdriveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (gdriveMatch && gdriveMatch[1]) {
    return `https://drive.google.com/uc?export=download&id=${gdriveMatch[1]}`;
  }

  // Convert Dropbox ?dl=0 to ?dl=1
  if (url.includes('dropbox.com/') && url.includes('dl=0')) {
    return url.replace('dl=0', 'dl=1');
  }

  return url;
}

/**
 * UTF-8 safe base64url encoding/decoding for compact self-contained share links.
 */
function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeShareApp(app: AppItem): string {
  const compact = {
    id: app.id,
    t: app.title,
    tg: app.tagline,
    d: app.description,
    tp: app.type,
    c: app.category,
    dn: app.developer.name,
    v: app.version,
    s: app.sizeMb,
    p: app.price,
    ar: app.ageRating,
    pf: app.packageFileName,
    dl: app.downloadUrl && !app.downloadUrl.startsWith('#') && !app.downloadUrl.includes('ais-dev-')
      ? app.downloadUrl
      : undefined,
    hd: app.hasPlayableDemo,
    pg: app.playableGameType,
    iu: app.iframeUrl,
    // Include icon only if it is an external URL or small SVG (skip large base64 PNGs to keep link short)
    ic: app.iconUrl && app.iconUrl.length < 600 ? app.iconUrl : undefined,
  };
  return toBase64Url(JSON.stringify(compact));
}

export function decodeShareApp(encoded: string): AppItem | null {
  try {
    const json = fromBase64Url(encoded);
    const data = JSON.parse(json);
    if (!data || !data.id || !data.t) return null;

    const firstChar = (data.t.charAt(0) || 'P').toUpperCase();
    const fallbackIcon = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="%230086F8"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="64" font-weight="bold" fill="white">${encodeURIComponent(firstChar)}</text></svg>`;

    return {
      id: data.id,
      title: data.t,
      tagline: data.tg || '',
      description: data.d || data.tg || '',
      type: data.tp || 'app',
      category: data.c || 'Tools',
      developer: {
        name: data.dn || 'مطور معتمد',
        verified: true,
      },
      iconUrl: data.ic || fallbackIcon,
      coverUrl: data.ic || fallbackIcon,
      screenshots: [],
      rating: 5.0,
      ratingCount: 0,
      downloadCount: 0,
      sizeMb: data.s || 10,
      version: data.v || '1.0.0',
      minAndroid: 'Android 8.0+',
      platforms: ['android', 'web'],
      releaseDate: new Date().toISOString().split('T')[0],
      updatedDate: new Date().toISOString().split('T')[0],
      changelog: 'نسخة مشاركة مباشرة عبر متجر Play.',
      price: data.p || 0,
      ageRating: data.ar || '3+',
      downloadUrl: data.dl,
      packageFileName: data.pf || `${data.t.replace(/\s+/g, '_')}.apk`,
      hasPlayableDemo: Boolean(data.hd),
      playableGameType: data.pg,
      iframeUrl: data.iu,
      isUserUploaded: true,
      reviews: [],
    };
  } catch {
    return null;
  }
}

/**
 * Generates a public, 403-free URL to view this app in the store.
 */
export function buildAppStoreShareLink(app: AppItem): string {
  const base = getPublicBaseUrl();
  if (app.isUserUploaded) {
    const payload = encodeShareApp(app);
    return `${base}?share=${payload}`;
  }
  return `${base}?app=${encodeURIComponent(app.id)}`;
}

/**
 * Generates a public, 403-free direct download URL.
 * Prefers a real external HTTPS link if the developer provided one;
 * otherwise generates a self-contained ?share=...&dl=1 link on the public store URL.
 */
export function buildPublicDownloadLink(app: AppItem): string {
  const raw = app.downloadUrl?.trim() || '';
  if (
    raw &&
    !raw.startsWith('#') &&
    !raw.includes('ais-dev-') &&
    /^https?:\/\//i.test(raw) &&
    !raw.includes('?download=')
  ) {
    return normalizeExternalDownloadUrl(raw);
  }

  const base = getPublicBaseUrl();
  if (app.isUserUploaded) {
    const payload = encodeShareApp(app);
    return `${base}?share=${payload}&dl=1`;
  }
  return `${base}?download=${encodeURIComponent(app.id)}`;
}

/**
 * Executes the actual file download safely:
 * 1) Uses cached real File from IndexedDB if uploaded locally
 * 2) Otherwise redirects/downloads real external http(s) URL if provided
 * 3) Otherwise downloads a clean package file
 */
export async function executeAppDownload(app: AppItem): Promise<void> {
  const cachedFile = await getAppPackageFile(app.id);
  if (cachedFile) {
    const url = URL.createObjectURL(cachedFile);
    const a = document.createElement('a');
    a.href = url;
    a.download = cachedFile.name || app.packageFileName || `${app.title}.apk`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return;
  }

  const raw = app.downloadUrl?.trim() || '';
  const isExternalFile =
    raw &&
    !raw.startsWith('#') &&
    !raw.includes('ais-dev-') &&
    /^https?:\/\//i.test(raw) &&
    !raw.includes('?download=') &&
    !raw.includes('?share=');

  if (isExternalFile) {
    const normalized = normalizeExternalDownloadUrl(raw);
    const a = document.createElement('a');
    a.href = normalized;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  // Fallback downloadable package manifest for built-in demos
  const blob = new Blob(
    [
      `Play Store Package\nTitle: ${app.title}\nVersion: ${app.version}\nDeveloper: ${app.developer.name}\nSize: ${app.sizeMb} MB\nPackage: ${app.packageFileName || 'app.apk'}\n`
    ],
    { type: 'application/octet-stream' }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = app.packageFileName || `${app.title.replace(/\s+/g, '_')}.apk`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
