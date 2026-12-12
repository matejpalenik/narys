export const sourceBindingProducer = 'narys-source-binding';
export const witnessedSourceBindingVersion = '2';
export const sourceBindingPolicyHeader = 'Narys-Source-Binding-Policy';

/** Snapshot admission policy recorded by the trusted source binder. */
export type SourceBindingPolicyId =
  '1' | typeof witnessedSourceBindingVersion | 'unrecorded' | 'unknown';
