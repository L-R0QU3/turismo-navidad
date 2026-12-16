# Turismo Navidad en Cloudflare (Worker + D1)

Un solo Worker sirve el sitio (`../dist`) y la API (Hono) con la base D1
`turismo-navidad-db`. Reemplaza a Vercel y Supabase (datos, login e imágenes).

## Primer despliegue (PowerShell)

```powershell
Set-Location C:\Proyectos\turismo-navidad
pnpm install
Set-Location worker
npm install
npx wrangler d1 create turismo-navidad-db   # copia el database_id a wrangler.jsonc
npm run db:migrate:remote
npm run db:seed:remote
npm run deploy                               # compila el frontend y publica
npx wrangler secret put JWT_SECRET           # pega un texto aleatorio largo
npm run admin:remote                         # crea el usuario administrador
```

Queda en `https://turismo-navidad.actualizatech.workers.dev` (panel: `/login`).

## Desarrollo local

```powershell
Set-Location C:\Proyectos\turismo-navidad\worker
Copy-Item .dev.vars.example .dev.vars
npm run db:migrate:local; npm run db:seed:local; npm run admin:local
npm run dev            # API en http://localhost:8787
```

En otra terminal, en la raíz: `pnpm dev` (Vite redirige /api al Worker).

## Después de verificar

- Pausar/eliminar el proyecto Supabase `turismo-navidad`.
- Eliminar el proyecto en Vercel.
