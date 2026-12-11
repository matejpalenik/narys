import { strict as assert } from 'node:assert';
import type { Snapshot, SirRecord, Record_ControlFlowTransition } from '@narys/semantic-model';
import { RelationshipReference, type Registry, type Placement, type FlowResult } from '../../relationships/reference.ts';
import type { ProjectionRequest, ProjectionScene, GraphScene, Scope, RecordSet, PrimaryNode, BoundaryNode, Port, Node, FlowEdge, RelationEdge, SupportBasis, Disclosure, CoverageEntry, RoleAnnotation, NodeId, ScopeId, FlowQualifier, MemberEntry } from '../generated/model.ts';
import { ProjectionIdentity as Identity } from './identity.ts';

type Mapping = Registry & {recordKinds:Readonly<Record<string,{disposition:string;rule:string;projectionKind:string|null;variant:string;perspectives:readonly string[]}>>; facets:Readonly<Record<string,unknown>>};
export type PolicyPins = Readonly<{version:Scope['policyVersion'];policyDigest:Scope['policyDigest'];sirSchemaVersion:string;pins:Readonly<Record<string,string>>}>;
export type Violation = Readonly<{code:string;subject:string;detail:string}>;
/** Implemented by a standards-compliant Draft 2020-12 validator, not a bespoke schema checker. */
export interface ProjectionSchemaGate { validateRequest(value:unknown):readonly Violation[]; validateScene(value:unknown):readonly Violation[]; }
/** Fixture-only materialization and independent invariant checks for the approved contextless, exact CFG subset.
 * Does not authorize a workspace, admit a SIR, resolve manifests, or implement specialist derivations.
 */
export class ProjectionReference {
  private readonly records:Map<string,SirRecord>;
  private readonly relationships:RelationshipReference;
  private readonly children=new Map<string,string[]>();
  private readonly snapshot:Snapshot;
  private readonly registry:Mapping;
  private readonly pins:PolicyPins;
  constructor(snapshot:Snapshot,registry:Mapping,pins:PolicyPins){
    this.snapshot=snapshot;this.registry=registry;this.pins=pins;
    assert.equal(snapshot.schemaVersion,pins.sirSchemaVersion);
    assert(Object.values(snapshot.provenance.runs).length>0);
    assert(snapshot.records.every(r=>r.identity.policy==='fixture'),'reference accepts fixture identities only');
    this.relationships=new RelationshipReference(snapshot,registry);
    this.records=new Map(snapshot.records.map(r=>[r.id,r]));
    for(const r of snapshot.records){
      if('placement' in r&&r.placement?.kind==='child')this.add(r.placement.parentId,r.id);
      if(r.kind==='ControlPoint')this.add(r.regionId,r.id);
    }
  }
  private add(parent:string,id:string):void {const children=this.children.get(parent)??[];children.push(id);this.children.set(parent,children);}
  record(id:string):SirRecord {const r=this.records.get(id);assert(r,`Unknown record ${id}`);return r;}
  private set(ids:Iterable<string>):RecordSet {return {kind:'inline',ids:[...new Set(ids)].sort(Identity.compare)};}
  private ids(set:RecordSet):readonly string[] {assert.equal(set.kind,'inline','manifest resolution not implemented in fixture reference');return (set as Extract<RecordSet,{kind:'inline'}>).ids;}
  private closure(root:string):Set<string>{
    const done=new Set<string>(),active=new Set<string>();
    const visit=(id:string):void=>{assert(!active.has(id),'cyclic behavior containment');if(done.has(id))return;this.record(id);active.add(id);done.add(id);for(const child of this.children.get(id)??[])visit(child);active.delete(id);};visit(root);return done;
  }
  private label(r:SirRecord):{label:string;labelBasis:'descriptive-name'|'registered-kind'} {
    return r.descriptiveName?{label:r.descriptiveName.slice(0,512),labelBasis:'descriptive-name'}:{label:r.kind,labelBasis:'registered-kind'};
  }
  private summaryActions(regionId: string): PrimaryNode['navigation'] {
    return this.snapshot.records.flatMap(record =>
      record.kind === 'BehaviorGroup' && record.regionId === regionId
        ? [{ kind: 'open-focus', anchorId: record.id, lens: 'summary', perspective: 'behaviour', detail: 'overview' }]
        : [],
    );
  }
  private roles(id:string):RoleAnnotation[]{return this.snapshot.records.filter(r=>r.kind==='SemanticRoleClaim'&&r.subjectId===id).flatMap(r=>r.kind==='SemanticRoleClaim'?[{claimId:r.id,roleIri:r.roleIri,basis:r.basis}]:[]).sort((a,b)=>Identity.compare(a.roleIri,b.roleIri)||Identity.compare(a.claimId,b.claimId));}
  private disclosures(r:SirRecord):Disclosure[]{
    const out:Disclosure[]=[];
    const gaps=this.snapshot.records.filter(g=>g.kind==='AnalysisGap'&&g.subjectId===r.id).map(g=>g.id);
    if(gaps.length)out.push({reason:'analysis-gap',subjectId:r.id,related:this.set(gaps)});
    if(r.kind==='CallSite'&&this.relationships.invocation(r.id).status==='unresolved')out.push({reason:'unresolved-target',subjectId:r.id,related:this.set([r.targetReferenceId])});
    return out;
  }
  private scope(request:ProjectionRequest):string {
    assert.equal(request.schemaVersion,this.pins.version);assert.equal(request.scope.policyVersion,this.pins.version);assert.equal(request.scope.policyDigest,this.pins.policyDigest);assert.equal(request.scope.snapshotId,this.snapshot.snapshotId);
    assert.equal(request.scope.context.kind,'contextless');assert.equal(request.scope.route.length,0,'fixture supports direct anchors only');assert.equal(request.expandedNodeIds.length,0,'fixture supports focused scenes only');assert(request.cursor===undefined,'fixture cursor handling not implemented');
    assert(request.budget.maxPrimary<=request.budget.maxNodes,'primary budget exceeds total');
    assert(request.scope.anchor.kind==='record');return request.scope.anchor.recordId;
  }
  private primary(scopeId:ScopeId,id:string,mode:'leaf'|'collapsed',memberIds:Iterable<string>,perspective:Scope['perspective']):PrimaryNode {
    const rec=this.record(id),rule=this.registry.recordKinds[rec.kind];assert(rule&&rule.projectionKind&&['component','conditional'].includes(rule.disposition)&&rule.perspectives.includes(perspective),'record not eligible');
    assert(rec.kind!=='BehaviorGroup','summary folding disabled in reference');
    const members=this.set(memberIds), roles=this.roles(id);
    const navigation: PrimaryNode['navigation'] = [
      ...this.summaryActions(id),
      ...(mode === 'collapsed'
        ? [{ kind: 'open-focus', anchorId: id, lens: 'behaviour', perspective, detail: 'detailed' } as const]
        : []),
    ];
    // Registry membership defines the discriminated pair. Runtime schema checking remains mandatory.
    return {id:Identity.primary(scopeId,id),identity:'primary',kind:rule.projectionKind,recordKind:rec.kind,variant:rule.variant,primaryId:id,...this.label(rec),mode,represented:members,endpointMembers:members,contributingRecordIds:roles.map(r=>r.claimId),membershipSupportIds:[],facets:[],supportBases:this.bases([id]),roles,navigation,disclosures:[...this.disclosures(rec),...(mode==='collapsed'?[{reason:'opaque-interior' as const,subjectId:id}]:[])]} as PrimaryNode;
  }
  private alias(scopeId:ScopeId,id:string,reason:BoundaryNode['reason']):BoundaryNode {
    const rec=this.record(id);return {id:Identity.alias(scopeId,id,reason),identity:'alias',kind:'BoundaryReference',variant:'boundary-reference',canonicalId:id,recordKind:rec.kind,label:this.label(rec).label,reason,navigation:[],disclosures:[]};
  }
  private bases(recordIds:readonly string[],associationIds:readonly string[]=[]):SupportBasis[]{
    const recordSet=new Set(recordIds),associationSet=new Set(associationIds);
    return [...new Set([...this.snapshot.provenance.facts.filter(f=>recordSet.has(f.subjectId)).flatMap(f=>f.supports.map(s=>s.basis)),...this.snapshot.provenance.associations.filter(a=>associationSet.has(a.associationId)).flatMap(a=>a.supports.map(s=>s.basis))])].sort(Identity.compare);
  }
  private qualifier(t:Record_ControlFlowTransition):FlowQualifier {
    return {transitionKind:t.transitionKind,...(t.guardId!==undefined?{guardId:t.guardId}:{}),...(t.caseExpression!==undefined?{caseExpression:t.caseExpression}:{}),...(t.cleanup!==undefined?{cleanup:t.cleanup}:{}),...(t.contextId!==undefined?{contextId:t.contextId}:{})};
  }
  private coverage(members:ReadonlySet<string>,root:string):CoverageEntry[]{
    const r=this.record(root);const owner='ownerId' in r?r.ownerId:undefined;
    return this.snapshot.coverage.filter(c=>members.has(c.subjectId)||c.subjectId===owner).map(c=>({...c})).sort((a,b)=>Identity.compare(`${a.subjectId}:${a.analysis}`,`${b.subjectId}:${b.analysis}`));
  }
  private memberEntry(id:string,perspective:Scope['perspective']):MemberEntry {
    const record = this.record(id);
    return {
      recordId: id,
      recordKind: record.kind,
      ...this.label(record),
      navigation: [
        ...this.summaryActions(id),
        ...(this.children.get(id)?.length
          ? [{ kind: 'open-focus', anchorId: id, lens: 'behaviour', perspective, detail: 'detailed' } as const]
          : []),
      ],
    };
  }
  private placements(request:ProjectionRequest,root:string):Placement[]{
    const roots=request.detail==='overview'?[root]:request.detail==='implementation'?[...this.closure(root)]:this.children.get(root)??[];
    return [...roots].sort(Identity.compare).map(id=>({key:id,roots:[id],mode:request.detail==='implementation'||(request.detail==='detailed'&&!(this.children.get(id)?.length))?'exact':'collapsed'}));
  }
  flow(request:ProjectionRequest):ProjectionScene {
    const root=this.scope(request);assert.equal(request.mode,'control-flow');assert.equal(request.scope.lens,'behaviour');assert(['behaviour','implementation'].includes(request.scope.perspective));
    const scopeId=Identity.scope(request.scope), sceneId=Identity.scene(request), members=this.closure(root);
    const placements=this.placements(request,root);
    const result=this.relationships.projectFlow([root],placements,{maxNodes:request.budget.maxNodes,maxEdges:request.budget.maxEdges});
    const common={schemaVersion:this.pins.version,request,scopeId,sceneId,sourceStatus:'fixture' as const,scopeMembers:this.set(members),coverage:this.coverage(members,root),disclosures:[] as Disclosure[]};
    const fallback=result.kind==='list-fallback'||placements.length>request.budget.maxPrimary;
    if(fallback){
      const direct=(this.children.get(root)??[]).filter(id=>this.record(id).kind!=='ControlPoint').sort((a,b)=>{const x=this.record(a),y=this.record(b);return ('placement'in x&&x.placement?.kind==='child'?x.placement.sourceOrder:0)-('placement'in y&&y.placement?.kind==='child'?y.placement.sourceOrder:0)||Identity.compare(a,b);});
      // This small reference only returns a complete immediate-member list or fails closed; no fabricated cursor.
      assert(direct.length<=request.budget.maxPrimary,'paged fallback requires cursor service');
      return {...common,kind:'member-list',reason:'budget',disclosures:[{reason:'budget-omission',subjectId:root}],page:{entries:direct.map(id=>this.memberEntry(id,request.scope.perspective)),totalKnown:direct.length},flowInventory:{incident:this.set(result.incidentIds),hiddenInternal:this.set([]),omitted:this.set(result.incidentIds),internalReachability:'not-projected'}};
    }
    const nodes=new Map<NodeId,Node>(), ownership=new Map<string,NodeId>();
    for(const p of placements){const id=p.roots[0]!;const memberIds=p.mode==='collapsed'?this.closure(id):new Set([id]);const node=this.primary(scopeId,id,p.mode==='collapsed'?'collapsed':'leaf',memberIds,request.scope.perspective);nodes.set(node.id,node);for(const member of memberIds)ownership.set(member,node.id);}
    const ports:Port[]=[],edges:FlowEdge[]=[];
    const makePort=(p:FlowResult['edges'][number]['source']):Port=>{
      let nodeId=ownership.get(p.endpointId);
      if(!nodeId){assert(p.reason==='outside-scope'||p.reason==='unrepresented-in-scope');const alias=this.alias(scopeId,p.endpointId,p.reason);nodes.set(alias.id,alias);nodeId=alias.id;}
      const port:Port={id:Identity.port(scopeId,nodeId,p.endpointId,p.direction,p.transitionId),nodeId,endpointId:p.endpointId,direction:p.direction,reason:p.reason,transitionId:p.transitionId};ports.push(port);return port;
    };
    for(const e of result.edges){const source=makePort(e.source),target=makePort(e.target);edges.push({kind:'control-flow',id:Identity.flow(scopeId,e.transition.id,source.id,target.id),derivation:'direct',scopeRelation:e.scopeRelation,sourcePortId:source.id,targetPortId:target.id,transitionId:e.transition.id,ownerId:e.transition.ownerId,qualifier:this.qualifier(e.transition),supportBases:this.bases([e.transition.id])});}
    const order=<T extends {id:string}>(xs:Iterable<T>):T[]=>[...xs].sort((a,b)=>Identity.compare(a.id,b.id));
    return {...common,kind:'graph',nodes:order(nodes.values()),ports:order(ports),edges:order(edges),flowInventory:{incident:this.set(result.incidentIds),hiddenInternal:this.set(result.hiddenInternalIds),omitted:this.set([]),internalReachability:'not-projected'}};
  }
  /** Small capabilities-scope specimen: retain canonical exposure and implementation witnesses.
   * A real architecture projector must select bounded registered membership lenses from persistence. */
  architecture(request:ProjectionRequest):GraphScene {
    const root=this.scope(request);assert.equal(request.mode,'architecture');assert.equal(request.scope.lens,'capabilities');assert.equal(request.scope.perspective,'architecture');
    const scopeId=Identity.scope(request.scope), sceneId=Identity.scene(request);
    const exposed=this.snapshot.associations.filter(a=>a.kind==='ExposesOperation'&&a.sourceId===root);
    const inside=new Set([root,...exposed.map(a=>a.targetId)]);
    const nodes=new Map<string,Node>();
    for(const id of inside){
      const n=this.primary(scopeId,id,'leaf',[id],'architecture');
      const nav:PrimaryNode['navigation']=id===root?[{kind:'open-focus',anchorId:id,lens:'structure',perspective:'architecture',detail:'overview'}]:[{kind:'open-focus',anchorId:id,lens:'implementations',perspective:'architecture',detail:'detailed'}];
      nodes.set(n.id,{...n,navigation:nav,membershipSupportIds:exposed.filter(a=>a.targetId===id).map(a=>a.id).sort(Identity.compare)});
    }
    const placement=(id:string):NodeId=>{if(inside.has(id))return Identity.primary(scopeId,id);const n=this.alias(scopeId,id,'outside-scope');nodes.set(n.id,n);return n.id;};
    const edges:RelationEdge[]=[];
    for(const c of this.relationships.coreAssociations().filter(c=>inside.has(c.sourceId)||inside.has(c.targetId))){
      const association=this.snapshot.associations.find(a=>a.id===c.supportIds[0]);assert(association);
      const contribution={sourceId:c.sourceId,targetId:c.targetId,scopeRelation:!inside.has(c.sourceId)?'incoming' as const:!inside.has(c.targetId)?'outgoing' as const:'internal' as const,modality:'static-relation' as const,witness:{kind:'association' as const,associationKind:association.kind,associationId:association.id},supportBases:this.bases([],[association.id]),contextIds:[],qualifierIds:[]};
      const edge:Omit<RelationEdge,'id'>={kind:'relation',family:c.family,derivation:'direct',sourceNodeId:placement(c.sourceId),targetNodeId:placement(c.targetId),contributions:[contribution]};
      edges.push({...edge,id:Identity.relation(scopeId,edge)});
    }
    assert(inside.size<=request.budget.maxPrimary&&nodes.size<=request.budget.maxNodes&&edges.length<=request.budget.maxEdges,'architecture fixture budget exceeded; fallback not implemented');
    const order=<T extends {id:string}>(xs:Iterable<T>):T[]=>[...xs].sort((a,b)=>Identity.compare(a.id,b.id));
    return {schemaVersion:this.pins.version,request,scopeId,sceneId,sourceStatus:'fixture',scopeMembers:this.set(inside),coverage:this.coverage(inside,root),disclosures:[],kind:'graph',nodes:order(nodes.values()),ports:[],edges:order(edges)};
  }
  private verifyArchitecture(scene:ProjectionScene,root:string):void {
    assert(scene.kind==='graph');assert.equal(scene.request.scope.lens,'capabilities');assert.equal(scene.request.scope.perspective,'architecture');assert(!scene.flowInventory);assert.equal(scene.ports.length,0);
    const exposed=this.snapshot.associations.filter(a=>a.kind==='ExposesOperation'&&a.sourceId===root);
    const inside=new Set([root,...exposed.map(a=>a.targetId)]);
    assert.deepEqual([...this.ids(scene.scopeMembers)].sort(Identity.compare),[...inside].sort(Identity.compare));
    assert.deepEqual(scene.coverage,this.coverage(inside,root));
    assert(scene.nodes.length<=scene.request.budget.maxNodes&&scene.edges.length<=scene.request.budget.maxEdges&&inside.size<=scene.request.budget.maxPrimary);
    const nodes=new Map<string,Node>(),owners=new Map<string,string>();
    for(const n of scene.nodes){
      assert(!nodes.has(n.id),'duplicate architecture placement');nodes.set(n.id,n);
      if(n.identity==='primary'){
        assert(inside.has(n.primaryId));assert.equal(n.id,Identity.primary(scene.scopeId,n.primaryId));assert(!owners.has(n.primaryId));owners.set(n.primaryId,n.id);
        assert.deepEqual(this.ids(n.endpointMembers),[n.primaryId]);assert.deepEqual(this.ids(n.represented),[n.primaryId]);
        const expected=this.primary(scene.scopeId,n.primaryId,'leaf',[n.primaryId],'architecture');
        const nav:PrimaryNode['navigation']=n.primaryId===root?[{kind:'open-focus',anchorId:n.primaryId,lens:'structure',perspective:'architecture',detail:'overview'}]:[{kind:'open-focus',anchorId:n.primaryId,lens:'implementations',perspective:'architecture',detail:'detailed'}];
        assert.deepEqual(n,{...expected,navigation:nav,membershipSupportIds:exposed.filter(a=>a.targetId===n.primaryId).map(a=>a.id).sort(Identity.compare)});
      }else{assert(!inside.has(n.canonicalId));assert.deepEqual(n,this.alias(scene.scopeId,n.canonicalId,'outside-scope'));}
    }
    assert.deepEqual([...owners.keys()].sort(Identity.compare),[...inside].sort(Identity.compare));
    const expected=this.relationships.coreAssociations().filter(c=>inside.has(c.sourceId)||inside.has(c.targetId)).flatMap(c=>c.supportIds).sort(Identity.compare);
    const actual:string[]=[],usedNodes=new Set<string>();
    for(const e of scene.edges){assert(e.kind==='relation');this.verifyRelation(scene,e,nodes,inside,owners);const w=e.contributions[0]!.witness;assert(w.kind==='association');actual.push(w.associationId);usedNodes.add(e.sourceNodeId);usedNodes.add(e.targetNodeId);}
    assert.deepEqual(actual.sort(Identity.compare),expected);for(const n of scene.nodes)if(n.identity==='alias')assert(usedNodes.has(n.id),'unused alias');
  }
  /** Reference relation candidates are checked against actual association predicates and binding witnesses. */
  private verifyRelation(scene:GraphScene,e:RelationEdge,nodes:Map<string,Node>,inside:Set<string>,owners:Map<string,string>):void {
    assert.equal(e.id,Identity.relation(scene.scopeId,e),'relation identity');
    assert.equal(e.contributions.length,1,'aggregation is not enabled');
    const c=e.contributions[0]!;const w=c.witness;
    assert.equal(c.contextIds.length,0);assert.equal(c.qualifierIds.length,0);
    const endpoint=(nodeId:string,id:string):void=>{const n=nodes.get(nodeId);assert(n,'unknown relation endpoint');if(n.identity==='alias')assert.equal(n.canonicalId,id);else assert.equal(owners.get(id),nodeId);};
    endpoint(e.sourceNodeId,c.sourceId);endpoint(e.targetNodeId,c.targetId);
    assert(inside.has(c.sourceId)||inside.has(c.targetId),'relation outside scope');
    assert.equal(c.scopeRelation,!inside.has(c.sourceId)?'incoming':!inside.has(c.targetId)?'outgoing':'internal');
    if(w.kind==='association'){
      const a=this.snapshot.associations.find(a=>a.id===w.associationId);assert(a);assert.equal(a.kind,w.associationKind);assert.equal(a.sourceId,c.sourceId);assert.equal(a.targetId,c.targetId);
      const candidate=this.relationships.coreAssociations().find(r=>r.supportIds.includes(a.id));assert(candidate,'association recipe not enabled');assert.equal(candidate.family,e.family);assert.equal(e.derivation,'direct');assert.equal(c.modality,'static-relation');assert.deepEqual(c.supportBases,this.bases([],[a.id]));
    }else if(w.kind==='binding'){
      assert.equal(e.family,'invocation');assert.equal(e.derivation,'derived');assert.equal(w.callSiteId,c.sourceId);
      const r=this.relationships.invocation(w.callSiteId);assert.equal(w.writtenReferenceId,r.writtenReferenceId);
      const modality=w.level==='declared'?'declared-target':'possible-implementation';assert.equal(c.modality,modality);
      const match=r.candidates.find(x=>x.targetId===c.targetId&&x.qualification===modality);assert(match,'binding recipe not established');
      assert.deepEqual([...w.bindingIds].sort(Identity.compare),match.supportIds.filter(id=>this.record(id).kind==='TargetBinding').sort(Identity.compare));assert.deepEqual(c.supportBases,this.bases(match.supportIds));
    }else throw new Error('specialist recipe not enabled');
  }
  /** Cross-record checks on already shape-validated fixture scenes. Fail closed on unsupported capabilities. */
  verify(scene:ProjectionScene):void {
    const root=this.scope(scene.request);assert.equal(scene.sourceStatus,'fixture');assert.equal(scene.schemaVersion,this.pins.version);assert.equal(scene.scopeId,Identity.scope(scene.request.scope));assert.equal(scene.sceneId,Identity.scene(scene.request));
    if(scene.request.mode==='architecture'){this.verifyArchitecture(scene,root);return;}
    assert.equal(scene.request.mode,'control-flow','reference verifies exact CFG and capability scenes only');assert.equal(scene.request.scope.lens,'behaviour');
    const inside=this.closure(root);assert.deepEqual([...this.ids(scene.scopeMembers)].sort(Identity.compare),[...inside].sort(Identity.compare),'scope membership mismatch');assert.deepEqual(scene.coverage,this.coverage(inside,root));
    const expected=this.snapshot.records.filter((r):r is Record_ControlFlowTransition=>r.kind==='ControlFlowTransition'&&(inside.has(r.sourceId)||inside.has(r.targetId)));
    const expectedIds=expected.map(t=>t.id).sort(Identity.compare);
    assert(scene.flowInventory);const ledger=scene.flowInventory;assert.equal(ledger.internalReachability,'not-projected');assert.deepEqual([...this.ids(ledger.incident)].sort(Identity.compare),expectedIds,'incident ledger mismatch');
    const hidden=[...this.ids(ledger.hiddenInternal)],omitted=[...this.ids(ledger.omitted)];
    if(scene.kind==='member-list'){
      assert.equal(hidden.length,0);assert.deepEqual(omitted.sort(Identity.compare),expectedIds,'fallback must account for all transitions');assert(scene.disclosures.some(d=>d.reason==='budget-omission'));
      const direct=(this.children.get(root)??[]).filter(id=>this.record(id).kind!=='ControlPoint').sort((a,b)=>{const x=this.record(a),y=this.record(b);return ('placement'in x&&x.placement?.kind==='child'?x.placement.sourceOrder:0)-('placement'in y&&y.placement?.kind==='child'?y.placement.sourceOrder:0)||Identity.compare(a,b);});
      assert.deepEqual(scene.page.entries,direct.map(id=>this.memberEntry(id,scene.request.scope.perspective)));assert.equal(scene.page.totalKnown,direct.length);assert(direct.length<=scene.request.budget.maxPrimary);assert(scene.page.nextCursor===undefined);return;
    }
    assert.equal(omitted.length,0,'flow graphs cannot omit mandatory edges');
    assert(scene.nodes.length<=scene.request.budget.maxNodes&&scene.edges.length<=scene.request.budget.maxEdges&&scene.nodes.filter(n=>n.identity==='primary').length<=scene.request.budget.maxPrimary,'scene budget exceeded');
    const plan=this.placements(scene.request,root);
    assert.deepEqual(scene.nodes.filter(n=>n.identity==='primary').map(n=>n.primaryId).sort(Identity.compare),plan.map(p=>p.roots[0]!).sort(Identity.compare),'primary placement plan mismatch');
    const nodes=new Map<string,Node>(),owners=new Map<string,string>(),ports=new Map<string,Port>(),usedPorts=new Set<string>();
    for(const n of scene.nodes){assert(!nodes.has(n.id),'duplicate node');nodes.set(n.id,n);
      if(n.identity==='alias'){assert.equal(n.recordKind,this.record(n.canonicalId).kind);assert.equal(n.reason,inside.has(n.canonicalId)?'unrepresented-in-scope':'outside-scope');assert.deepEqual(n,this.alias(scene.scopeId,n.canonicalId,n.reason));continue;}
      assert(inside.has(n.primaryId),'primary outside scope');assert(n.mode!=='expanded'&&n.parentNodeId===undefined,'inline expansion not implemented in reference');
      const p=plan.find(p=>p.roots[0]===n.primaryId);assert(p);assert.equal(n.mode,p.mode==='collapsed'?'collapsed':'leaf');
      const set=n.mode==='collapsed'?this.closure(n.primaryId):new Set([n.primaryId]);assert.deepEqual(n,this.primary(scene.scopeId,n.primaryId,n.mode,set,scene.request.scope.perspective),'node classification/representation mismatch');
      for(const id of this.ids(n.endpointMembers)){assert(inside.has(id));assert(!owners.has(id),'overlapping endpoint membership');owners.set(id,n.id);}
    }
    for(const n of scene.nodes)if(n.identity==='alias')assert(!owners.has(n.canonicalId),'alias duplicates primary endpoint');
    for(const p of scene.ports){assert(!ports.has(p.id),'duplicate port');ports.set(p.id,p);const n=nodes.get(p.nodeId);assert(n,'port has no node');assert.equal(p.id,Identity.port(scene.scopeId,p.nodeId,p.endpointId,p.direction,p.transitionId));
      if(n.identity==='alias'){assert.equal(p.endpointId,n.canonicalId);assert.equal(p.reason,n.reason);}else{assert.equal(owners.get(p.endpointId),n.id);assert.equal(p.reason,n.mode==='collapsed'?'collapsed':'visible');}
    }
    const visible:string[]=[],edgeIds=new Set<string>();
    for(const e of scene.edges){assert(!edgeIds.has(e.id),'duplicate edge');edgeIds.add(e.id);
      assert(e.kind==='control-flow','fixture flow mode emits only exact transitions');
      const t=this.record(e.transitionId);assert(t.kind==='ControlFlowTransition');assert(inside.has(t.sourceId)||inside.has(t.targetId));
      assert.equal(e.ownerId,t.ownerId);assert.deepEqual(e.supportBases,this.bases([t.id]));assert.deepEqual(e.qualifier,this.qualifier(t),'transition qualification mismatch');assert.equal(e.scopeRelation,!inside.has(t.sourceId)?'incoming':!inside.has(t.targetId)?'outgoing':'internal');
      const a=ports.get(e.sourcePortId),b=ports.get(e.targetPortId);assert(a&&b,'missing flow port');assert.equal(a.direction,'out');assert.equal(b.direction,'in');assert.equal(a.endpointId,t.sourceId);assert.equal(b.endpointId,t.targetId);assert.equal(a.transitionId,t.id);assert.equal(b.transitionId,t.id);
      assert(!usedPorts.has(a.id)&&!usedPorts.has(b.id),'port reused');usedPorts.add(a.id);usedPorts.add(b.id);assert.equal(e.id,Identity.flow(scene.scopeId,t.id,a.id,b.id));visible.push(t.id);
      assert(!(a.nodeId===b.nodeId&&nodes.get(a.nodeId)?.identity==='primary'&&(nodes.get(a.nodeId) as PrimaryNode).mode==='collapsed'),'collapsed interior must not become self-loop');
    }
    assert.equal(usedPorts.size,ports.size,'unused port');
    for(const id of hidden){const t=this.record(id);assert(t.kind==='ControlFlowTransition');const a=owners.get(t.sourceId),b=owners.get(t.targetId);assert(a&&a===b,'hidden transition crosses placements');const n=nodes.get(a);assert(n?.identity==='primary'&&n.mode==='collapsed','hidden transition not opaque');}
    const accounted=[...visible,...hidden];assert.equal(new Set(accounted).size,accounted.length,'duplicate transition accounting');assert.deepEqual(accounted.sort(Identity.compare),expectedIds,'transition partition mismatch');
  }
}
