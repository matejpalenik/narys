import Fastify from "fastify";
import { registerSetup } from "./setup.mjs";

const app = Fastify();
app.get("/", (_, reply) => reply.type("text/html").send(`
  <button id="generate">Generate starting map</button>
  <script>
    const workspaceId = "demo";
    async function generate() {
      const url = '/api/workspaces/' + encodeURIComponent(workspaceId) + '/setup';
      await fetch(url, { method: 'POST' });
    }
    document.querySelector("#generate").addEventListener("click", generate);
  </script>
`));
registerSetup(app);
await app.listen({ port: 3001 });
