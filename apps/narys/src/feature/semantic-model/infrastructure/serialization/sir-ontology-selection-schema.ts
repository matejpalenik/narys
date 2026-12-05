import Ajv2020 from 'ajv/dist/2020.js';
import schema from '../../../../../../../.agents/skills/extract-semantic-model/assets/schemas/ontology-selection.schema.json';
import {
  type OntologyInvestigationGrant,
  OntologySelection,
  type OntologySelectionArtifact,
  type ResolvedOntologySelection,
} from '../../domain/ontology-selection';

/** Validates the exact runtime artifact before trusting its selections and citations. */
export class SirOntologySelectionSchema {
  // The authored conditional uses minItems on evidenceHandles, typed as an array in its base schema.
  private readonly validate = new Ajv2020({
    strict: true,
    strictTypes: false,
    ownProperties: true,
  }).compile<OntologySelectionArtifact>(schema);

  decode(input: unknown, grant: OntologyInvestigationGrant): ResolvedOntologySelection {
    if (!this.validate(input)) throw new TypeError('Invalid ontology selection artifact');
    return OntologySelection.resolve(input, grant);
  }
}
