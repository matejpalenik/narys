import { basename, delimiter } from 'node:path';
import type { Plugin } from 'vite';
import type { CatalogOverview } from './overview-reader';

export const overviewPlugin: Plugin = {
  name: 'narys-local-overview',
  apply: 'serve',
  configureServer(server) {
    const paths = (process.env.NARYS_STORYBOOK_SIR ?? '').split(delimiter).filter(Boolean);
    let provider: Promise<CatalogOverview> | undefined;
    server.middlewares.use('/__narys/overview', (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json');
      const host = req.headers.host;
      if (
        req.method !== 'GET' ||
        !host ||
        !['127.0.0.1:6006', 'localhost:6006'].includes(host) ||
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
        req.headers['sec-fetch-site'] !== 'same-origin' ||
        req.headers['x-narys-preview'] !== '1'
      ) {
        res.writeHead(403).end();
        return;
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (!url.search) {
        res.end(
          JSON.stringify(paths.map((path) => basename(path, '.json').replace(/\.git$/u, ''))),
        );
        return;
      }
      if (!paths.length) {
        res.writeHead(404).end();
        return;
      }
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      provider ??= server.ssrLoadModule('/.storybook/overview-reader.ts').then((module) => {
        const Reader: typeof CatalogOverview = module.CatalogOverview;
        return new Reader(paths);
      });
      void provider
        .then((reader) => reader.page(url, controller.signal))
        .then((result) => {
          if (!result) res.writeHead(422).end();
          else res.end(JSON.stringify(result));
        })
        .catch((error: unknown) => {
          server.config.logger.error(error instanceof Error ? error.name : 'Overview unavailable');
          res.writeHead(503).end();
        });
    });
  },
};
