import { CreateFileService } from "./service.mjs";

export async function files(app, { repository }) {
  const service = new CreateFileService(repository);
  app.post("/files", createFile);
  app.get("/files", listFiles);

  async function createFile(request, reply) {
    const filename = request.body?.filename;
    if (!filename) {
      return reply.code(400).send({ error: "filename required" });
    }

    await service.create(filename);
    return reply.code(201).send({ filename });
  }
}

function listFiles(_request, reply) {
  return reply.code(200).send({ files: [] });
}
