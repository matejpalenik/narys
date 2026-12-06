import { strict as assert } from 'node:assert';
import type { Snapshot, SirRecord, Association, AssertionSupport, Record_SourceSpan, Record_SourceRevision } from '@narys/semantic-model';
import { CanonicalJson, IdentityAllocator, SourceCoordinates } from '@narys/semantic-model/reference/identity';
import type { SourceReader } from '@narys/semantic-model/reference/identity';
import type { ProjectionScene, GraphScene, Edge, Port, Node, Disclosure, NavigationAction, RoleAnnotation, RecordSet } from '../../contract/generated/model.ts';
import { ProjectionIdentity } from '../../contract/src/identity.ts';
import type { InspectorRequest, InspectorResponse, Binding, ResponseBinding, Overview, RecordBrief, Detail, Subject, AssertionEntry, SupportEntry, Page, PageRequest, Citation, EvidenceLocation, SourceResult } from './model.ts';

type SelectionData = {readonly label:string;readonly primary?:SirRecord;readonly node?:Node;readonly memberIds:readonly string[];readonly recordIds:Set<string>;readonly associationIds:Set<string>;readonly navigation:readonly NavigationAction[];readonly roles:readonly RoleAnnotation[];readonly disclosures:readonly Disclosure[];readonly detail:Detail};
type Assertion = {readonly entry:AssertionEntry;readonly supports:readonly AssertionSupport[]};
export interface EvidenceAuthorization {canRead(revision:Record_SourceRevision):boolean;}
/** Reference only: caller supplies an already verified, server-owned fixture scene and snapshot.
 * Never use user-submitted scene JSON as authority. Contextual and manifest processing fail closed.
 */
export class InspectorReference {
  readonly #snapshot:Snapshot; readonly #scene:ProjectionScene;
  readonly #records:Map<string,SirRecord>; readonly #associations:Map<string,Association>;
  readonly #reader:SourceReader; readonly #authorization:EvidenceAuthorization;
  constructor(snapshot:Snapshot,scene:ProjectionScene,reader:SourceReader,authorization:EvidenceAuthorization){
    const {snapshotId,...body}=snapshot;
    assert.equal(snapshotId,IdentityAllocator.snapshot(body),'snapshot digest mismatch');
    assert.equal(scene.request.scope.snapshotId,snapshotId,'scene snapshot mismatch');
    assert.equal(scene.scopeId,ProjectionIdentity.scope(scene.request.scope));assert.equal(scene.sceneId,ProjectionIdentity.scene(scene.request));
    assert.equal(scene.sourceStatus,'fixture','reference is fixture-only');assert(snapshot.records.every(r=>r.identity.policy==='fixture'));
    assert.equal(scene.request.scope.context.kind,'contextless');assert.equal(snapshot.contexts.length,0);
    assert(snapshot.records.every(r=>r.contextId===undefined),'contextual records unsupported');
    assert([...snapshot.provenance.facts,...snapshot.provenance.associations].every(f=>f.supports.every(s=>s.contextId===undefined)),'contextual support unsupported');
    // Copy inputs; mutation after construction must not alter trusted identity or citation membership.
    this.#snapshot=structuredClone(snapshot);this.#scene=structuredClone(scene);
    this.#records=new Map(this.#snapshot.records.map(r=>[r.id,r]));this.#associations=new Map(this.#snapshot.associations.map(a=>[a.id,a]));this.#reader=reader;this.#authorization=authorization;
  }
  private record(id:string):SirRecord {const r=this.#records.get(id);assert(r,'unknown record');return r;}
  private association(id:string):Association {const a=this.#associations.get(id);assert(a,'unknown association');return a;}
  private brief(id:string):RecordBrief {const r=this.record(id);return {id:r.id,recordKind:r.kind,label:r.descriptiveName??r.kind};}
  private ids(s:RecordSet):readonly string[]{assert(s.kind==='inline','manifest resolution not implemented');return s.ids;}
  private sorted(ids:Iterable<string>):string[]{return [...new Set(ids)].sort(ProjectionIdentity.compare);}
  private page<T>(entries:readonly T[],req:PageRequest):Page<T>{
    const {offset,limit}=req;assert(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=64,'invalid page bounds');assert(offset<=entries.length,'page out of range');
    const end=Math.min(offset+limit,entries.length);return {entries:entries.slice(offset,end),totalKnown:entries.length,offset,limit,...(end<entries.length?{nextOffset:end}:{})};
  }
  private bind(r:InspectorRequest):ResponseBinding {
    assert.equal(r.schemaVersion,this.#scene.schemaVersion);assert.equal(r.snapshotId,this.#snapshot.snapshotId,'selection snapshot mismatch');assert.equal(r.sceneId,this.#scene.sceneId,'selection scene mismatch');
    return {schemaVersion:r.schemaVersion,snapshotId:r.snapshotId,sceneId:r.sceneId,selection:r.selection,scopeId:this.#scene.scopeId,context:this.#scene.request.scope.context,sourceStatus:this.#scene.sourceStatus};
  }
  private graph():GraphScene{assert(this.#scene.kind==='graph','selection requires graph scene');return this.#scene;}
  private support(id:string,records:Set<string>,associations:Set<string>):void{if(this.#records.has(id))records.add(id);else {this.association(id);associations.add(id);}}
  private recordDetail(r:SirRecord,records:Set<string>,associations:Set<string>):Detail {
    if(r.kind==='CallSite'){
      const written=this.record(r.targetReferenceId);assert(written.kind==='WrittenCallTargetReference');records.add(written.id);
      const bindings=r.applicableBindingIds.map(id=>{const b=this.record(id);assert(b.kind==='TargetBinding'&&b.referenceId===written.id);records.add(b.id);return {bindingId:b.id,callableId:b.callableId,level:b.bindingLevel};});
      if(r.placement?.kind==='child'){const parent=this.record(r.placement.parentId);if(parent.kind==='Await')records.add(parent.id);}
      assert(bindings.length<=64,'invocation requires bounded detail adapter');
      return {kind:'invocation',writtenReferenceId:written.id,writtenReferenceText:written.writtenReferenceText,resolution:bindings.some(b=>b.level==='implementation')?'implementation-established':bindings.length?'declared-only':'unresolved',bindings,effectAssessment:'not-assessed-in-this-view'};
    }
    if(r.kind==='Operation'||r.kind==='Callable'){
      const inputs:RecordBrief[]=[],outcomes:RecordBrief[]=[],implementations:RecordBrief[]=[];
      for(const a of this.#snapshot.associations.filter(a=>a.sourceId===r.id)){
        const to=a.kind==='OperationHasInput'||a.kind==='CallableHasInput'?inputs:a.kind==='OperationHasOutcome'||a.kind==='CallableHasOutcome'?outcomes:a.kind==='ImplementedBy'?implementations:undefined;
        if(to){to.push(this.brief(a.targetId));records.add(a.targetId);associations.add(a.id);}
      }
      const body=r.kind==='Callable'?this.#snapshot.records.find(x=>'placement'in x&&x.placement?.kind==='root'&&x.ownerId===r.id):undefined;
      assert(inputs.length+outcomes.length+implementations.length<=64,'contract requires bounded detail adapter');
      for(const a of [inputs,outcomes,implementations])a.sort((a,b)=>ProjectionIdentity.compare(a.id,b.id));
      if(body)records.add(body.id);
      return {kind:'contract',inputs,outcomes,implementations,...(body?{bodyId:body.id}:{})};
    }
    if(r.kind==='BehaviorGroup')return {kind:'summary',basis:r.basis,memberCount:r.memberIds.length,internalReachability:'not-projected'};
    return {kind:'record'};
  }
  private selection(selection:Binding['selection']):SelectionData {
    const records=new Set<string>(),associations=new Set<string>();let primary:SirRecord|undefined,node:Node|undefined;
    let label:string,memberIds:readonly string[]=[],navigation:readonly NavigationAction[]=[],roles:readonly RoleAnnotation[]=[],disclosures:readonly Disclosure[]=[],detail:Detail;
    if(selection.kind==='node'||selection.kind==='member'){
      if(selection.kind==='node'){
        node=this.graph().nodes.find(n=>n.id===selection.id);assert(node,'unknown selected node');
        primary=this.record(node.identity==='primary'?node.primaryId:node.canonicalId);label=node.label;navigation=node.navigation;disclosures=node.disclosures;
        if(node.identity==='primary'){
          memberIds=this.sorted(this.ids(node.represented).filter(id=>id!==primary!.id));roles=node.roles;
          for(const id of node.contributingRecordIds)records.add(this.record(id).id);
          for(const role of node.roles){const claim=this.record(role.claimId);assert(claim.kind==='SemanticRoleClaim'&&claim.subjectId===primary.id&&claim.roleIri===role.roleIri&&claim.basis===role.basis);records.add(claim.id);}
          for(const id of node.membershipSupportIds)this.support(id,records,associations);
        }
      }else{
        assert(this.#scene.kind==='member-list','member selection requires member-list scene');const m=this.#scene.page.entries.find(m=>m.recordId===selection.id);assert(m,'member not in returned page');primary=this.record(m.recordId);label=m.label;navigation=m.navigation;
      }
      assert(primary);records.add(primary.id);detail=this.recordDetail(primary,records,associations);
      for (const action of navigation) {
        if (action.kind !== 'open-focus' || action.lens !== 'summary') continue;
        const group = this.record(action.anchorId);
        assert(group.kind === 'BehaviorGroup' && group.regionId === primary.id, 'summary must belong to the selected region');
        records.add(group.id);
      }
      if(primary.kind==='BehaviorGroup')memberIds=this.sorted(primary.memberIds);
      // Member-list and alias inspectors can expose explicitly recorded roles, even when not painted on the canvas.
      if(!node||node.identity==='alias')roles=this.#snapshot.records.flatMap(r=>r.kind==='SemanticRoleClaim'&&r.subjectId===primary!.id?[{claimId:r.id,roleIri:r.roleIri as RoleAnnotation['roleIri'],basis:r.basis}]:[]);
      for(const role of roles)records.add(role.claimId);
    }else{
      const graph=this.graph();let port:Port|undefined,edge:Edge|undefined;
      if(selection.kind==='port'){port=graph.ports.find(p=>p.id===selection.id);assert(port,'unknown selected port');edge=graph.edges.find(e=>e.kind==='control-flow'&&(e.sourcePortId===port!.id||e.targetPortId===port!.id));}
      else {assert.equal(selection.kind,'edge');edge=graph.edges.find(e=>e.id===selection.id);}
      assert(edge,'unknown selected edge');
      if(edge.kind==='control-flow'){
        const t=this.record(edge.transitionId);assert(t.kind==='ControlFlowTransition');assert(t.ownerId===edge.ownerId);const s=graph.ports.find(p=>p.id===edge.sourcePortId),d=graph.ports.find(p=>p.id===edge.targetPortId);assert(s&&d&&s.endpointId===t.sourceId&&d.endpointId===t.targetId);
        const qualifier={transitionKind:t.transitionKind,...(t.guardId?{guardId:t.guardId}:{}),...(t.caseExpression!==undefined?{caseExpression:t.caseExpression}:{}),...(t.cleanup?{cleanup:t.cleanup}:{}),...(t.contextId?{contextId:t.contextId}:{})};assert.deepEqual(edge.qualifier,qualifier,'edge qualifier mismatch');
        records.add(t.id);let expression:string|undefined;
        if(t.guardId){const g=this.record(t.guardId);assert(g.kind==='GuardCondition');records.add(g.id);expression=g.guardExpression;}
        if(t.cleanup)records.add(this.record(t.cleanup.boundaryId).id);
        label=t.descriptiveName??t.transitionKind;detail={kind:'control-flow',transitionId:t.id,source:this.brief(t.sourceId),target:this.brief(t.targetId),ownerId:t.ownerId,qualifier,scopeRelation:edge.scopeRelation,...(expression!==undefined?{guardExpression:expression}:{}),...(port?{selectedPort:port}:{})};
      }else{
        assert(!port);label=edge.family;
        // The current reference projection only emits verified direct associations. Do not invent support for specialist derivations.
        assert(edge.derivation==='direct'&&edge.contributions.every(c=>c.witness.kind==='association'),'specialist/aggregated inspector requires verified witness adapter');
        for(const c of edge.contributions){const w=c.witness;assert(w.kind==='association');const a=this.association(w.associationId);assert(a.kind===w.associationKind&&a.sourceId===c.sourceId&&a.targetId===c.targetId);associations.add(a.id);for(const q of c.qualifierIds)records.add(this.record(q).id);}
        detail={kind:'relation',family:edge.family,derivation:edge.derivation,contributions:edge.contributions};
      }
    }
    // Gaps remain attributable to their exact subject, rather than inheriting a component-wide certainty label.
    for(const g of this.#snapshot.records)if(g.kind==='AnalysisGap'&&records.has(g.subjectId))records.add(g.id);
    return {label,...(primary?{primary}:{}),...(node?{node}:{}),memberIds,recordIds:records,associationIds:associations,navigation,roles,disclosures,detail};
  }
  private assertions(s:SelectionData):Assertion[]{
    const results:Assertion[]=[];
    for(const f of this.#snapshot.provenance.facts){if(!s.recordIds.has(f.subjectId))continue;const id='assertion:'+CanonicalJson.sha(CanonicalJson.tuple(['fact',f.subjectId,f.predicateIri,CanonicalJson.encode(f.object)]));results.push({entry:{kind:'fact',id,subjectId:f.subjectId,predicateIri:f.predicateIri,object:f.object,supportCount:f.supports.length},supports:f.supports});}
    for(const a of this.#snapshot.provenance.associations){if(!s.associationIds.has(a.associationId))continue;const id='assertion:'+CanonicalJson.sha(CanonicalJson.tuple(['association',a.associationId]));results.push({entry:{kind:'association',id,association:this.association(a.associationId),supportCount:a.supports.length},supports:a.supports});}
    return results.sort((a,b)=>ProjectionIdentity.compare(a.entry.id,b.entry.id));
  }
  private assertion(assertions:readonly Assertion[],id:string):Assertion{const a=assertions.find(a=>a.entry.id===id);assert(a,'assertion not in selection');return a;}
  private supports(a:Assertion):{entry:SupportEntry;support:AssertionSupport}[]{return a.supports.map(s=>{const run=this.#snapshot.provenance.runs.find(r=>r.id===s.runId);assert(run,'missing producer run');const id='support:'+CanonicalJson.sha(CanonicalJson.tuple([a.entry.id,CanonicalJson.encode(s)]));return {entry:{id,run,basis:s.basis,...(s.contextId?{contextId:s.contextId}:{}),evidenceCount:s.evidenceIds.length},support:s};}).sort((a,b)=>ProjectionIdentity.compare(a.entry.id,b.entry.id));}
  private evidenceIds(s:SelectionData,assertions:readonly Assertion[],citation:Citation):string[]{
    if(citation.kind==='record'){assert(s.recordIds.has(citation.recordId),'record not in selection');return this.sorted(this.record(citation.recordId).evidenceIds);}
    const a=this.assertion(assertions,citation.assertionId);const support=this.supports(a).find(e=>e.entry.id===citation.supportId);assert(support,'support not in assertion');return this.sorted(support.support.evidenceIds);
  }
  private location(id:string):EvidenceLocation{
    const span=this.record(id);assert(span.kind==='SourceSpan');const revision=this.record(span.revisionId);assert(revision.kind==='SourceRevision');assert(this.#authorization.canRead(revision),'evidence origin unauthorized');
    const {revisionId,path,fileSha256,startByte,endByteExclusive,startLine,endLine,startColumn,endColumn,granularity}=span;
    return {id,revisionId,repositoryIdentifier:revision.repositoryIdentifier,revisionIdentifier:revision.revisionIdentifier,origin:revisionId===this.#snapshot.sourceRevisionId?'primary':'external',path,fileSha256,startByte,endByteExclusive,startLine,endLine,...(startColumn!==undefined?{startColumn}:{}),...(endColumn!==undefined?{endColumn}:{}),granularity};
  }
  private source(id:string):SourceResult {
    const location=this.location(id);assert(SourceCoordinates.validPath(location.path),'unsafe evidence path');
    if(location.endByteExclusive-location.startByte>4096)return {status:'too-large',location};
    const read=this.#reader.read(location.repositoryIdentifier,location.revisionIdentifier,location.path);
    if(read===undefined)return {status:'unavailable',location};
    const bytes=Uint8Array.from(read);
    try{const check=SourceCoordinates.range(bytes,location.startLine,location.endLine,location.startColumn,location.endColumn);if(check.fileSha256!==location.fileSha256||check.startByte!==location.startByte||check.endByteExclusive!==location.endByteExclusive)return {status:'integrity-failure',location};
      return {status:'verified',location,excerpt:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.slice(location.startByte,location.endByteExclusive))};
    }catch{return {status:'integrity-failure',location};}
  }
  inspect(request:InspectorRequest):InspectorResponse {return structuredClone(this.build(request));}
  private build(request:InspectorRequest):InspectorResponse {
    const binding=this.bind(request),s=this.selection(request.selection),assertions=this.assertions(s);
    switch(request.section){
      case 'overview':{
        const coverage=this.#snapshot.coverage.filter(c=>s.recordIds.has(c.subjectId));const gapRecords=[...s.recordIds].map(id=>this.record(id)).flatMap(g=>g.kind==='AnalysisGap'?[{gapId:g.id,subjectId:g.subjectId,reason:g.reason}]:[]);
        const data:Overview={label:s.label,...(s.primary?{primary:this.brief(s.primary.id)}:{}),...(s.node?{placement:{nodeId:s.node.id,identity:s.node.identity,projectionKind:s.node.kind}}:{}),roles:s.roles,navigation:s.navigation,disclosures:s.disclosures,sceneDisclosures:this.#scene.disclosures,coverage,gapRecords,detail:s.detail,memberCount:s.memberIds.length,subjectCount:s.recordIds.size+s.associationIds.size,assertionCount:assertions.length};
        assert(coverage.length<=64&&gapRecords.length<=64&&s.roles.length<=64,'overview requires bounded detail adapter');return {...binding,section:'overview',data};
      }
      case 'members':return {...binding,section:'members',page:this.page(s.memberIds.map(id=>this.brief(id)),request.page)};
      case 'subjects':{const subjects:Subject[]=[...this.sorted(s.recordIds).map(id=>({kind:'record' as const,record:this.brief(id)})),...this.sorted(s.associationIds).map(id=>({kind:'association' as const,association:this.association(id)}))];return {...binding,section:'subjects',page:this.page(subjects,request.page)};}
      case 'assertions':return {...binding,section:'assertions',page:this.page(assertions.map(a=>a.entry),request.page)};
      case 'supports':return {...binding,section:'supports',assertionId:request.assertionId,page:this.page(this.supports(this.assertion(assertions,request.assertionId)).map(s=>s.entry),request.page)};
      case 'evidence':{const ids=this.page(this.evidenceIds(s,assertions,request.citation),request.page);return {...binding,section:'evidence',citation:request.citation,page:{...ids,entries:ids.entries.map(id=>this.location(id))}};}
      case 'source':assert(this.evidenceIds(s,assertions,request.citation).includes(request.evidenceId),'evidence not in citation');return {...binding,section:'source',citation:request.citation,data:this.source(request.evidenceId)};
    }
  }
}
