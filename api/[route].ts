/**
 * One Vercel function for every /api route. Separate files would become separate
 * functions with separate memory, so without a database /api/chat could never see
 * what /api/ingest had stored.
 */
export { route as DELETE, route as GET, route as POST } from '../server/http/handlers.js'
