/** Observable outcome of a workspace worker cycle. */
export const WorkerRunKind = Object.freeze({ idle: 'idle', processed: 'processed' } as const);

/** Result of claiming or checking one due workspace operation. */
export type WorkerRunResult = { readonly kind: (typeof WorkerRunKind)[keyof typeof WorkerRunKind] };
