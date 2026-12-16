export type Env = {
  Bindings: {
    DB: D1Database
    JWT_SECRET: string
    /** Orígenes permitidos para CORS, separados por coma (p. ej. el dominio de Vercel). */
    ALLOWED_ORIGINS: string
  }
  Variables: {
    user: { id: string; email: string }
  }
}
