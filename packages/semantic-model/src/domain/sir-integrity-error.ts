/** A canonical identity, endpoint or consistency rule failed during admission. */
export class SirIntegrityError extends Error {
  public constructor(
    readonly subjectId: string,
    detail: string,
  ) {
    super(detail);
    this.name = 'SirIntegrityError';
  }
}
