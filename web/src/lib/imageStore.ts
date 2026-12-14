import { useEffect, useState } from 'react'
import { newId } from './scene'

/**
 * Overlay images (logos etc.) live in this browser's IndexedDB on the phone, never on a server.
 * The overlay page (compositor.html) is on the same site, so it reads the same store.
 */

const DB_NAME = 'nxl-images'
const STORE = 'images'
const MAX_SIDE = 1600
const MAX_FILE_BYTES = 25 * 1024 * 1024

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbPromise = null
      reject(req.error)
    }
  })
  return dbPromise
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      }),
  )
}

export async function putImage(blob: Blob): Promise<string> {
  const id = newId()
  await run('readwrite', (s) => s.put(blob, id))
  return id
}

export function getImage(id: string): Promise<Blob | undefined> {
  return run<Blob | undefined>('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>)
}

/** Deletes every stored image whose id is not in `keep`. */
export async function pruneImages(keep: Set<string>): Promise<void> {
  const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys())
  await Promise.all(keys.filter((k) => !keep.has(String(k))).map((k) => run('readwrite', (s) => s.delete(k))))
}

/** Shrinks a picked picture to at most 1600 px and keeps transparency (PNG) unless it was a JPEG. */
export async function prepareImage(file: File): Promise<{ blob: Blob; aspect: number; name: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('Choose a PNG, JPG or WebP picture.')
  if (file.size > MAX_FILE_BYTES) throw new Error('This picture is too large (over 25 MB).')
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error('This picture could not be opened. Try a PNG or JPG.')
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const jpeg = file.type === 'image/jpeg'
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, jpeg ? 'image/jpeg' : 'image/png', 0.9))
  if (!blob) throw new Error('This picture could not be saved.')
  const name = file.name.replace(/\.[a-z0-9]+$/i, '')
  return { blob, aspect: h / w, name }
}

/** Object URLs for the given image ids, loaded from the store. */
export function useImageUrls(ids: string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = [...new Set(ids)].sort().join(',')

  useEffect(() => {
    let cancelled = false
    const made: string[] = []
    const wanted = key ? key.split(',') : []
    Promise.all(
      wanted.map(async (id) => {
        const blob = await getImage(id).catch(() => undefined)
        if (!blob) return null
        const url = URL.createObjectURL(blob)
        made.push(url)
        return [id, url] as const
      }),
    ).then((pairs) => {
      if (cancelled) return
      setUrls(Object.fromEntries(pairs.filter((p) => p !== null)))
    })
    return () => {
      cancelled = true
      // Give the new set a moment to render before freeing the old pictures.
      window.setTimeout(() => made.forEach((u) => URL.revokeObjectURL(u)), 1000)
    }
  }, [key])

  return urls
}
