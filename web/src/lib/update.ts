/** Checks GitHub Releases for a newer NEXORA Live phone app. */

const LATEST_API = 'https://api.github.com/repos/ismail8162/nexora-live/releases/latest'

export interface LatestRelease {
  version: string
  /** Direct link to the .apk file. */
  apkUrl: string
  /** Release page. */
  pageUrl: string
}

/** "v0.2.0" or "0.2.0" -> [0, 2, 0]; null when not a plain version. */
export function parseVersion(v: string): number[] | null {
  const m = v.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)$/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** True when `latest` is a higher version than `current`. Unknown formats never count as newer. */
export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}

export function parseRelease(json: unknown): LatestRelease | null {
  const r = json as { tag_name?: string; html_url?: string; assets?: { name?: string; browser_download_url?: string }[] }
  if (!r?.tag_name || !parseVersion(r.tag_name)) return null
  const apk = r.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk') && a.browser_download_url)
  if (!apk?.browser_download_url) return null
  return {
    version: r.tag_name.replace(/^v/i, ''),
    apkUrl: apk.browser_download_url,
    pageUrl: r.html_url ?? apk.browser_download_url,
  }
}

export async function fetchLatestRelease(): Promise<LatestRelease | null> {
  try {
    const res = await fetch(LATEST_API, { headers: { Accept: 'application/vnd.github+json' } })
    if (!res.ok) return null
    return parseRelease(await res.json())
  } catch {
    return null
  }
}
