import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Serves `/api/*` from the Vite dev server using the same handlers Vercel runs,
 * so `npm run dev` is the whole stack. Modules load through Vite's SSR pipeline,
 * so server edits are picked up without a restart.
 */
function apiDevServer(): Plugin {
  return {
    name: 'private-rag-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next()
        try {
          const { handleNodeRequest } = (await server.ssrLoadModule(
            '/server/http/nodeAdapter.ts',
          )) as typeof import('./server/http/nodeAdapter.js')
          await handleNodeRequest(req, res)
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Server-side only: copied into process.env, never into `import.meta.env`.
  const env = loadEnv(mode, process.cwd(), '')
  for (const [key, value] of Object.entries(env)) process.env[key] ??= value

  return {
    plugins: [react(), apiDevServer()],
    // Set VITE_BASE when hosting the static build under a sub-path.
    base: env.VITE_BASE || '/',
    server: { watch: { ignored: ['**/.data/**', '**/evals/results*.json'] } },
  }
})
