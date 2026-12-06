import type { AnalysisRun, AssertionSupport, Association, Coverage, FactObject, Record_SourceSpan, Record_WorkflowTransition } from '@narys/semantic-model';
import type { ContextSelection, Disclosure, Edge, FlowQualifier, NavigationAction, Node, Port, ProjectionRequest, RecordKind, RelationContribution, RelationFamily, RoleAnnotation, ScopeRelation } from '../../contract/generated/model.ts';

export type Selection = { readonly kind:'node'|'edge'|'port'|'member'; readonly id:string };
export type PageRequest = { readonly offset:number; readonly limit:number };
export type Citation = {readonly kind:'record';readonly recordId:string} | {readonly kind:'support';readonly assertionId:string;readonly supportId:string};
export interface Binding {readonly schemaVersion:ProjectionRequest['schemaVersion'];readonly snapshotId:string;readonly sceneId:string;readonly selection:Selection;}
export type InspectorRequest = Binding & (
  {readonly section:'overview'} |
  {readonly section:'members'|'subjects'|'assertions';readonly page:PageRequest} |
  {readonly section:'supports';readonly assertionId:string;readonly page:PageRequest} |
  {readonly section:'evidence';readonly citation:Citation;readonly page:PageRequest} |
  {readonly section:'source';readonly citation:Citation;readonly evidenceId:string}
);
export interface Page<T> {readonly entries:readonly T[];readonly totalKnown:number;readonly offset:number;readonly limit:number;readonly nextOffset?:number;}
export interface RecordBrief {readonly id:string;readonly recordKind:RecordKind;readonly label:string;}
export type Subject = {readonly kind:'record';readonly record:RecordBrief} | {readonly kind:'association';readonly association:Association};
export interface EvidenceLocation {readonly id:string;readonly revisionId:string;readonly repositoryIdentifier:string;readonly revisionIdentifier:string;readonly origin:'primary'|'external';readonly path:string;readonly fileSha256:string;readonly startByte:number;readonly endByteExclusive:number;readonly startLine:number;readonly endLine:number;readonly startColumn?:number;readonly endColumn?:number;readonly granularity:Record_SourceSpan['granularity'];}
export interface SupportEntry {readonly id:string;readonly run:AnalysisRun;readonly basis:AssertionSupport['basis'];readonly contextId?:string;readonly evidenceCount:number;}
export type AssertionEntry = {readonly id:string;readonly supportCount:number} & (
  {readonly kind:'fact';readonly subjectId:string;readonly predicateIri:string;readonly object:FactObject} |
  {readonly kind:'association';readonly association:Association}
);
export interface WorkflowProgressionDetail {
  readonly transitionId:string;
  readonly mechanism:Record_WorkflowTransition['progressionKind'];
  readonly basis:Record_WorkflowTransition['basis'];
  readonly witnessId:string;
  readonly conditionEvidenceIds:readonly string[];
  readonly handoff?:{
    readonly mediator:RecordBrief;
    readonly claimSiteId:string;
    readonly dispatchSiteId:string;
    readonly correlationKeys:readonly string[];
    readonly correlationEvidenceIds:readonly string[];
    readonly eligibilityEvidenceIds:readonly string[];
  };
}
export type Detail =
  {readonly kind:'invocation';readonly writtenReferenceId:string;readonly writtenReferenceText:string;readonly resolution:'unresolved'|'declared-only'|'implementation-established';readonly bindings:readonly {readonly bindingId:string;readonly callableId:string;readonly level:'declared'|'implementation'}[];readonly effectAssessment:'not-assessed-in-this-view'} |
  {readonly kind:'contract';readonly inputs:readonly RecordBrief[];readonly outcomes:readonly RecordBrief[];readonly implementations:readonly RecordBrief[];readonly bodyId?:string} |
  {readonly kind:'summary';readonly basis:'source-supported'|'inferred';readonly memberCount:number;readonly internalReachability:'not-projected'} |
  {readonly kind:'workflow';readonly objective:string;readonly entryStepIds:readonly string[]} |
  {readonly kind:'workflow-participation';readonly workflowId:string;readonly participant:RecordBrief;readonly occurrenceEvidenceId:string;readonly outcomeEvidenceId?:string} |
  {readonly kind:'record'} |
  {readonly kind:'control-flow';readonly transitionId:string;readonly source:RecordBrief;readonly target:RecordBrief;readonly ownerId:string;readonly qualifier:FlowQualifier;readonly scopeRelation:ScopeRelation;readonly guardExpression?:string;readonly selectedPort?:Port} |
  {readonly kind:'relation';readonly family:RelationFamily;readonly derivation:Extract<Edge,{kind:'relation'}>['derivation'];readonly contributions:readonly RelationContribution[];readonly progression?:readonly WorkflowProgressionDetail[]};
export interface Overview {readonly label:string;readonly primary?:RecordBrief;readonly placement?:{readonly nodeId:string;readonly identity:Node['identity'];readonly projectionKind:Node['kind']};readonly roles:readonly RoleAnnotation[];readonly navigation:readonly NavigationAction[];readonly disclosures:readonly Disclosure[];readonly sceneDisclosures:readonly Disclosure[];readonly coverage:readonly Coverage[];readonly gapRecords:readonly {readonly gapId:string;readonly subjectId:string;readonly reason:string}[];readonly detail:Detail;readonly memberCount:number;readonly subjectCount:number;readonly assertionCount:number;}
export type SourceResult = {readonly location:EvidenceLocation} & (
  {readonly status:'verified';readonly excerpt:string} |
  {readonly status:'unavailable'|'integrity-failure'|'too-large'}
);
export interface ResponseBinding extends Binding {readonly scopeId:string;readonly context:ContextSelection;readonly sourceStatus:'admitted'|'fixture';}
export type InspectorResponse = ResponseBinding & (
  {readonly section:'overview';readonly data:Overview} |
  {readonly section:'members';readonly page:Page<RecordBrief>} |
  {readonly section:'subjects';readonly page:Page<Subject>} |
  {readonly section:'assertions';readonly page:Page<AssertionEntry>} |
  {readonly section:'supports';readonly assertionId:string;readonly page:Page<SupportEntry>} |
  {readonly section:'evidence';readonly citation:Citation;readonly page:Page<EvidenceLocation>} |
  {readonly section:'source';readonly citation:Citation;readonly data:SourceResult}
);
