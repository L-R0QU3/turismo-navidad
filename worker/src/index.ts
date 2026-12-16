import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { Env } from './types'
import { createToken, requireAuth, verifyPassword } from './auth'

const MAX_IMAGE_BYTES = 1_900_000 // D1 admite filas de hasta 2 MB
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
const SERVICIO_COLS = ['nombre', 'descripcion', 'categoria_id', 'localidad', 'direccion', 'telefono', 'email', 'imagen_url'] as const

const app = new Hono<Env>()

// En producción frontend y API comparten dominio; CORS solo para orígenes extra (p. ej. local).
app.use('/api/*', async (c, next) => {
  const allowed = (c.env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean)
  return cors({
    origin: (origin) => (allowed.includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  })(c, next)
})

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: 'Error interno del servidor' }, 500)
})

app.get('/api/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }))

// ── AUTENTICACIÓN ──
app.post('/api/auth/login', async (c) => {
  const { email, password } = await c.req.json<{ email?: string; password?: string }>().catch(() => ({}) as { email?: string; password?: string })
  if (!email || !password) return c.json({ error: 'Correo y contraseña son obligatorios' }, 400)
  const user = await c.env.DB.prepare('SELECT id, email, password_hash FROM admin_users WHERE email = ?')
    .bind(email.trim().toLowerCase())
    .first<{ id: string; email: string; password_hash: string }>()
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return c.json({ error: 'Credenciales inválidas' }, 401)
  }
  return c.json({ token: await createToken(c.env, user), user: { id: user.id, email: user.email } })
})

app.get('/api/auth/me', requireAuth, (c) => c.json({ user: c.get('user') }))

// ── SERVICIOS ──
// Devuelve la misma forma que entregaba Supabase: { ...servicio, categorias: { nombre } }
type ServicioRow = Record<string, unknown> & { categoria_nombre: string | null }
const withCategoria = ({ categoria_nombre, ...s }: ServicioRow) => ({
  ...s,
  categorias: categoria_nombre ? { nombre: categoria_nombre } : null,
})
const SELECT_SERVICIOS = `SELECT s.*, c.nombre AS categoria_nombre FROM servicios s LEFT JOIN categorias c ON c.id = s.categoria_id`

app.get('/api/servicios', async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 500, 1), 500)
  const { results } = await c.env.DB.prepare(`${SELECT_SERVICIOS} ORDER BY s.created_at DESC LIMIT ?`).bind(limit).all<ServicioRow>()
  return c.json(results.map(withCategoria))
})

function pickServicio(body: Record<string, unknown>) {
  const cols: string[] = []
  const values: unknown[] = []
  for (const col of SERVICIO_COLS) {
    if (!(col in body)) continue
    const v = body[col]
    cols.push(col)
    values.push(v === undefined || v === '' ? null : v)
  }
  return { cols, values }
}

app.post('/api/servicios', requireAuth, async (c) => {
  const body = await c.req.json<Record<string, unknown>>()
  if (!body.nombre || !body.localidad) return c.json({ error: 'Nombre y localidad son obligatorios' }, 400)
  const { cols, values } = pickServicio(body)
  const id = crypto.randomUUID()
  await c.env.DB.prepare(`INSERT INTO servicios (id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})`)
    .bind(id, ...values)
    .run()
  const row = await c.env.DB.prepare(`${SELECT_SERVICIOS} WHERE s.id = ?`).bind(id).first<ServicioRow>()
  return c.json(row && withCategoria(row), 201)
})

app.put('/api/servicios/:id', requireAuth, async (c) => {
  const { cols, values } = pickServicio(await c.req.json<Record<string, unknown>>())
  if (cols.length === 0) return c.json({ error: 'Nada que actualizar' }, 400)
  const res = await c.env.DB.prepare(`UPDATE servicios SET ${cols.map((col) => `${col} = ?`).join(', ')} WHERE id = ?`)
    .bind(...values, c.req.param('id'))
    .run()
  if (!res.meta.changes) return c.json({ error: 'Servicio no encontrado' }, 404)
  const row = await c.env.DB.prepare(`${SELECT_SERVICIOS} WHERE s.id = ?`).bind(c.req.param('id')).first<ServicioRow>()
  return c.json(row && withCategoria(row))
})

app.delete('/api/servicios/:id', requireAuth, async (c) => {
  await c.env.DB.prepare('DELETE FROM servicios WHERE id = ?').bind(c.req.param('id')).run()
  return c.json({ success: true })
})

// ── CATEGORÍAS Y LOCALIDADES ──
app.get('/api/categorias', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM categorias ORDER BY nombre').all()
  return c.json(results)
})

app.post('/api/categorias', requireAuth, async (c) => {
  const { nombre, slug } = await c.req.json<{ nombre?: string; slug?: string }>()
  if (!nombre?.trim()) return c.json({ error: 'El nombre es obligatorio' }, 400)
  try {
    const row = await c.env.DB.prepare('INSERT INTO categorias (id, nombre, slug) VALUES (?, ?, ?) RETURNING *')
      .bind(crypto.randomUUID(), nombre.trim(), slug?.trim() || null)
      .first()
    return c.json(row, 201)
  } catch {
    return c.json({ error: 'Esa categoría ya existe' }, 409)
  }
})

app.get('/api/localidades', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM localidades ORDER BY nombre').all()
  return c.json(results)
})

app.post('/api/localidades', requireAuth, async (c) => {
  const { nombre } = await c.req.json<{ nombre?: string }>()
  if (!nombre?.trim()) return c.json({ error: 'El nombre es obligatorio' }, 400)
  try {
    const row = await c.env.DB.prepare('INSERT INTO localidades (id, nombre) VALUES (?, ?) RETURNING *')
      .bind(crypto.randomUUID(), nombre.trim())
      .first()
    return c.json(row, 201)
  } catch {
    return c.json({ error: 'Esa localidad ya existe' }, 409)
  }
})

// ── IMÁGENES (reemplazo de Supabase Storage) ──
app.post('/api/media', requireAuth, async (c) => {
  const form = await c.req.formData()
  const file = form.get('file') as unknown as File | string | null
  if (!file || typeof file === 'string') return c.json({ error: 'Falta el archivo (campo "file")' }, 400)
  if (!IMAGE_TYPES.includes(file.type)) return c.json({ error: 'Formato de imagen no permitido' }, 415)
  if (file.size > MAX_IMAGE_BYTES) return c.json({ error: 'La imagen supera 1,9 MB' }, 413)

  const ext = file.type.split('/')[1].replace('jpeg', 'jpg')
  const key = `servicios/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`
  await c.env.DB.prepare('INSERT INTO media (key, content_type, size, data) VALUES (?, ?, ?, ?)')
    .bind(key, file.type, file.size, await file.arrayBuffer())
    .run()
  return c.json({ key, url: `${new URL(c.req.url).origin}/media/${key}` }, 201)
})

app.get('/media/*', async (c) => {
  const key = decodeURIComponent(c.req.path.replace(/^\/media\//, ''))
  const row = await c.env.DB.prepare('SELECT content_type, data FROM media WHERE key = ?').bind(key).first<{ content_type: string; data: number[] | ArrayBuffer }>()
  if (!row) return c.text('Not Found', 404)
  const bytes = row.data instanceof ArrayBuffer ? row.data : new Uint8Array(row.data)
  return c.body(bytes, 200, {
    'Content-Type': row.content_type,
    'Cache-Control': 'public, max-age=31536000, immutable',
  })
})

app.all('/api/*', (c) => c.json({ error: 'Not Found' }, 404))

export default app
