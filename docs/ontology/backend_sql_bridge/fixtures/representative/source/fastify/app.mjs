import Fastify from "fastify";

import { files } from "./file-routes.mjs";
import { FileRepository } from "./repository.mjs";
import { FileRepository as LoggingRepository } from "./logging-repository.mjs";

export function buildApp() {
  const app = Fastify({ exposeHeadRoutes: false });
  const repository = new FileRepository();
  app.register(files, { prefix: "/api", repository });
  return app;
}

export function buildLoggingApp() {
  const app = Fastify({ exposeHeadRoutes: false });
  const repository = new LoggingRepository();
  app.register(files, { prefix: "/api", repository });
  return app;
}
