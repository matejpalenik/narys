async function setupA() {
  return { application: "A" };
}

export function registerSetup(app) {
  app.post("/api/workspaces/:workspaceId/setup", setupA);
}
