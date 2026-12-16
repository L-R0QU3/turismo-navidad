// Cliente de la API de Turismo Navidad (Cloudflare Worker + D1).
// Frontend y API comparten dominio en Cloudflare, así que VITE_API_URL suele quedar vacío.
export const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

const TOKEN_KEY = 'tn_admin_token'

export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) } catch { return null } }
const setToken = (t) => { try { localStorage.setItem(TOKEN_KEY, t) } catch { /* modo privado */ } }
export const clearToken = () => { try { localStorage.removeItem(TOKEN_KEY) } catch { /* modo privado */ } }

/** fetch a la API. Lanza Error con el mensaje del servidor si la respuesta no es 2xx. */
export async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {}
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`)
  return data
}

export async function signIn(email, password) {
  const data = await api('/api/auth/login', { method: 'POST', body: { email, password } })
  setToken(data.token)
  return data.user
}

/** Devuelve el usuario si el token guardado sigue siendo válido; si no, null. */
export async function getSessionUser() {
  if (!getToken()) return null
  try {
    const { user } = await api('/api/auth/me', { auth: true })
    return user
  } catch {
    clearToken()
    return null
  }
}

export function signOut() {
  clearToken()
}

/** Reduce la imagen en el navegador (máx. 1600 px) para no superar el límite de D1. */
async function shrinkImage(file, maxSide = 1600, quality = 0.85) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size < 900_000) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', quality))
}

/** Sube una imagen y devuelve su URL pública. */
export async function uploadImage(file) {
  const blob = await shrinkImage(file)
  const form = new FormData()
  form.append('file', blob, file.name)
  const { url } = await api('/api/media', { method: 'POST', body: form, auth: true })
  return url
}
