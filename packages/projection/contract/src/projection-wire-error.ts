/** A request or response does not satisfy its pinned projection transport contract. */
export class ProjectionWireError extends Error {
  public constructor(
    readonly field: string | undefined,
    readonly boundary: 'request' | 'response',
  ) {
    super('Value does not satisfy the pinned projection contract');
    this.name = 'ProjectionWireError';
  }
}
