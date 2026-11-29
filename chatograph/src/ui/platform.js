// Where the page runs decides how a file leaves it:
//   - inside a claude.ai Artifact, downloads go through the host's `downloads` capability;
//   - on a phone, the native share sheet takes the file straight to a chat or a story;
//   - everywhere else, an ordinary download.

/* global __STANDALONE__, __SITE__, __REPO__ */

export const STANDALONE = typeof __STANDALONE__ === 'undefined' ? true : __STANDALONE__;
export const REPO = typeof __REPO__ === 'undefined' ? '' : __REPO__;

/** Address printed on the share cards: the build-time one, or wherever the page is hosted. */
export function siteLabel() {
  const fixed = typeof __SITE__ === 'undefined' ? '' : __SITE__;
  if (fixed) return fixed.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (!STANDALONE) return '';
  try {
    const { protocol, hostname, host, pathname } = window.location;
    if (!/^https?:$/.test(protocol) || hostname === 'localhost' || /^[\d.]+$/.test(hostname) || hostname.endsWith('.local')) return '';
    const path = pathname.replace(/\/(index\.html)?$/, '');
    return host.replace(/^www\./, '') + path;
  } catch {
    return '';
  }
}

const inArtifact = () => typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function';

let downloadsPromise = null;
function hostDownloads() {
  if (!inArtifact()) return Promise.resolve(null);
  if (!downloadsPromise) downloadsPromise = window.claude.use('downloads').catch(() => null);
  return downloadsPromise;
}

/**
 * Hand a generated file to the viewer.
 * @returns {Promise<'saved'|'declined'|'failed'>}
 */
export async function saveBlob(filename, blob) {
  if (inArtifact()) {
    const downloads = await hostDownloads();
    if (!downloads) return 'failed';
    try {
      await downloads.save({ filename, data: blob });
      return 'saved';
    } catch (err) {
      return err && err.code === 'declined' ? 'declined' : 'failed';
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'saved';
  } catch {
    return 'failed';
  }
}

/** Can the native share sheet take an image file? (Phones, mostly.) */
export function canShareFiles() {
  if (inArtifact() || typeof navigator === 'undefined' || !navigator.canShare || typeof File === 'undefined') return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

/** @returns {Promise<'saved'|'declined'|'failed'>} */
export async function shareBlob(filename, blob, text) {
  try {
    const file = new File([blob], filename, { type: blob.type });
    await navigator.share({ files: [file], text });
    return 'saved';
  } catch (err) {
    return err && err.name === 'AbortError' ? 'declined' : 'failed';
  }
}

export const store = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* private mode, blocked storage: the preference just does not stick */
    }
  },
};

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
