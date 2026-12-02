// Authored comparison for the same route at the fixture pin.
export const application = '@comparison/setup'
export const route = {
  method: 'POST',
  path: '/api/workspaces/{workspaceId}/setup',
}
export function POST() {
  return new Response(null, { status: 204 })
}
