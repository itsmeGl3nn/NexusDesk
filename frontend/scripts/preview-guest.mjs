import { preview } from 'vite';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { localGuestApi } from '../../backend/scripts/local-guest.mjs';

// Serve the exact public artifact and use the same guest API as Supabase Edge.
// Binding loopback and the test database guard prevent remote writes.
export async function previewGuest(project) {
  const local = await localGuestApi({ isolatedDrafts: true });
  const config = JSON.parse(await readFile(join(project, '.vercel/output/config.json'), 'utf8'));
  const headers = config.routes.find(route => route.src === '/(.*)').headers;
  const server = await preview({
    configFile: false, envFile: false,
    build: { outDir: join(project, '.vercel/output/static') },
    preview: { host: '127.0.0.1', port: 0, cors: false, headers },
    plugins: [{
      name: 'local-guest-api',
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url.startsWith('/api/')) return next();
          const origin = 'http://127.0.0.1:' + req.socket.localPort;
          try {
            const api = local.create(origin, {
              generate: async body => {
                const { subject, history } = JSON.parse(JSON.parse(body).input);
                return { reply: 'Local draft for ' + subject, ...(history && {
                  priority:'medium', category:'technical', triageReason:'Missing rows',
                  sentiment:'neutral', frustration:15, sentimentReason:'Asks a question',
                  risk:'low', riskReason:'No time pressure', source:0, matchReason:'No earlier match',
                }) };
              },
            });
            const response = await api(new Request(origin + req.url, {
              method: req.method, headers: req.headers,
              ...(!['GET', 'HEAD'].includes(req.method) && { body: req, duplex: 'half' }),
            }));
            res.writeHead(response.status, Object.fromEntries(response.headers));
            res.end(Buffer.from(await response.arrayBuffer()));
          } catch (error) { next(error); }
        });
      },
    }],
  });
  return {
    origin: 'http://127.0.0.1:' + server.httpServer.address().port,
    async close() { await server.close(); await local.close(); },
  };
}
