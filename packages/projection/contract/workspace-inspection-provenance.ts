export {
  sourceBindingPolicyHeader,
  sourceBindingProducer,
  witnessedSourceBindingVersion,
  type SourceBindingPolicyId,
} from '@narys/semantic-model/source-binding-policy';

export const interpretedLabelHeader = 'Narys-Inspector-Label-Interpretation';
export const interpretedDescriptionHeader = 'Narys-Inspector-Description-Assertion';

export interface SelectedInterpretation {
  readonly interpretedLabel: boolean;
  readonly descriptionAssertionId?: string;
}
