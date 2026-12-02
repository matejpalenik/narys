import Fastify from "fastify";

const app = Fastify();

async function setupB() {
  return { application: "B" };
}

app.post("/api/workspaces/:workspaceId/setup", setupB);
await app.listen({ port: 3002 });
