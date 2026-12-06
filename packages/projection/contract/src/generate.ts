import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';

type Schema = { type?: string; const?: string; enum?: readonly string[]; $ref?: string; oneOf?: Schema[]; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: false; items?: Schema; minItems?: number; maxItems?: number; uniqueItems?: boolean; minLength?: number; maxLength?: number; pattern?: string; minimum?: number; maximum?: number };
type Rule = { disposition:string; projectionKind:string|null; variant:string; perspectives:string[] };
type Registry = { version:string; sirSchemaVersion:string; sourcePins:Record<string,string>; projectionKinds:Record<string,unknown>; recordKinds:Record<string,Rule>; facets:Record<string,{disposition:string;variant:string;allowedPrimaryCoreKinds:string[]}>; associations:Record<string,{family:string}>; semanticRoles:Record<string,unknown> };
class ContractGenerator {
  static readonly version = '0.1.0-draft.2';
  private static readonly dir = fileURLToPath(new URL('../',import.meta.url));
  private static readonly projection = resolve(this.dir,'..');
  private static readonly sir = resolve(this.dir,'../../../sir/executable');
  private static read<T>(path:string):T { return JSON.parse(readFileSync(path,'utf8')) as T; }
  private static digest(path:string):string {return createHash('sha256').update(readFileSync(path)).digest('hex');}
  private static ref(name:string):Schema {return {$ref:`#/$defs/${name}`};}
  private static string(maxLength=4096):Schema {return {type:'string',minLength:1,maxLength};}
  private static pattern(pattern:string):Schema {return {type:'string',pattern};}
  private static literal(value:string):Schema {return {const:value};}
  private static enumeration(values:readonly string[]):Schema {assert(values.length);return {enum:[...new Set(values)]};}
  private static integer(minimum=0,maximum=Number.MAX_SAFE_INTEGER):Schema {return {type:'integer',minimum,maximum};}
  private static array(items:Schema,maxItems=256,minItems=0,uniqueItems=true):Schema {return {type:'array',items,minItems,maxItems,uniqueItems};}
  private static object(properties:Record<string,Schema>, optional:readonly string[]=[]):Schema {return {type:'object',properties,required:Object.keys(properties).filter(x=>!optional.includes(x)),additionalProperties:false};}
  private static union(...oneOf:Schema[]):Schema {return {oneOf};}
  private static ts(s:Schema):string {
    if(s.$ref)return s.$ref.split('/').at(-1)!;
    if(s.const!==undefined)return JSON.stringify(s.const);
    if(s.enum)return s.enum.map(v=>JSON.stringify(v)).join(' | ');
    if(s.oneOf)return s.oneOf.map(v=>`(${this.ts(v)})`).join(' | ');
    switch(s.type){
      case 'string':return 'string';
      case 'integer':return 'number';
      case 'boolean':return 'boolean';
      case 'array':return `ReadonlyArray<${this.ts(s.items!)}>`;
      case 'object':return `{ ${Object.entries(s.properties!).map(([k,v])=>`readonly ${JSON.stringify(k)}${s.required!.includes(k)?'':'?'}: ${this.ts(v)};`).join(' ')} }`;
      default:throw new Error(`Unsupported schema ${JSON.stringify(s)}`);
    }
  }
  static run():void {
    const registry=this.read<Registry>(resolve(this.projection,'mapping-registry.json'));
    const edgePolicy=this.read<{pins:Record<string,string>;records:Record<string,{status:string}>;associations:Record<string,{status:string}>}>(resolve(this.projection,'relationships/edge-policy.json'));
    for(const [p,h] of Object.entries(registry.sourcePins))assert.equal(this.digest(resolve(this.sir,p)),h,p);
    for(const [p,h] of Object.entries(edgePolicy.pins))assert.equal(this.digest(resolve(this.projection,p)),h,p);
    const pins={generator:this.digest(resolve(this.dir,'src/generate.ts')),mapping:this.digest(resolve(this.projection,'mapping-registry.json')),navigation:this.digest(resolve(this.projection,'navigation/README.md')),relationships:this.digest(resolve(this.projection,'relationships/edge-policy.json')),sirModel:this.digest(resolve(this.sir,'generated/model.ts')),sirSchema:this.digest(resolve(this.sir,'generated/snapshot.schema.json'))};
    const policyDigest=createHash('sha256').update(JSON.stringify([this.version,pins])).digest('hex');
    const sir=this.read<{$defs:Record<string,{properties:Record<string,Schema>}>}>(resolve(this.sir,'generated/snapshot.schema.json')).$defs;
    const r=(name:string)=>this.ref(name),o=(props:Record<string,Schema>,optional:readonly string[]=[])=>this.object(props,optional),u=(...s:Schema[])=>this.union(...s),e=(values:readonly string[])=>this.enumeration(values),a=(items:Schema,max=256,min=0)=>this.array(items,max,min),l=(v:string)=>this.literal(v),s=(max=4096)=>this.string(max),i=(min=0,max=Number.MAX_SAFE_INTEGER)=>this.integer(min,max);
    const defs:Record<string,Schema>={
      RecordId:this.pattern('^urn:narys:sir:record:[a-f0-9]{64}$'), AssociationId:this.pattern('^urn:narys:sir:association:[a-f0-9]{64}$'), SnapshotId:this.pattern('^urn:narys:sir:snapshot:[a-f0-9]{64}$'),
      ScopeId:this.pattern('^scope:[a-f0-9]{64}$'), SceneId:this.pattern('^scene:[a-f0-9]{64}$'), NodeId:this.pattern('^node:[a-f0-9]{64}$'), EdgeId:this.pattern('^edge:[a-f0-9]{64}$'), PortId:this.pattern('^port:[a-f0-9]{64}$'), Digest:this.pattern('^[a-f0-9]{64}$'), ContextId:this.pattern('^[A-Za-z][A-Za-z0-9_-]{0,63}$'),
      RecordKind:e(Object.keys(registry.recordKinds)), AssociationKind:e(Object.keys(registry.associations)), FacetKind:e(Object.keys(registry.facets)), ProjectionKind:e(Object.keys(registry.projectionKinds)), SemanticRoleIri:e(Object.keys(registry.semanticRoles)),
      Perspective:e(['architecture','behaviour','data','implementation','workflow']), Detail:e(['overview','detailed','implementation']), Lens:e(['structure','capabilities','implementations','body','behaviour','summary','referenced-target','workspace-index','workflow']), SceneMode:e(['membership','architecture','control-flow']), ScopeRelation:e(['internal','incoming','outgoing']),
      SupportId:u(r('RecordId'),r('AssociationId')),
      RecordSet:u(o({kind:l('inline'),ids:a(r('RecordId'))}),o({kind:l('manifest'),count:i(1),digest:r('Digest'),handle:s(4096)})),
      TransitionSet:r('RecordSet'),
      ContextSelection:u(o({kind:l('contextless')}),o({kind:l('selected'),ids:a(r('ContextId'),64,1)})),
      RouteStep:o({kind:e(['structure','capabilities','implementations','body','behaviour','summary','referenced-target','workflow']),fromId:r('RecordId'),toId:r('RecordId'),supportIds:a(r('SupportId'),64,1)}),
      Anchor:u(o({kind:l('record'),recordId:r('RecordId')}),o({kind:l('workspace-index'),inventoryId:s(256)})),
      Scope:o({snapshotId:r('SnapshotId'),anchor:r('Anchor'),lens:r('Lens'),perspective:r('Perspective'),context:r('ContextSelection'),route:this.array(r('RouteStep'),64,0,false),policyVersion:l(this.version),policyDigest:l(policyDigest)}),
      Budget:o({maxPrimary:i(1,256),maxNodes:i(1,512),maxEdges:i(0,1024)}),
      ProjectionRequest:o({schemaVersion:l(this.version),scope:r('Scope'),detail:r('Detail'),mode:r('SceneMode'),budget:r('Budget'),expandedNodeIds:a(r('NodeId'),256),cursor:s(4096)},['cursor']),
      SupportBasis:e(sir.AssertionSupport!.properties.basis!.enum!),
      RoleAnnotation:o({claimId:r('RecordId'),roleIri:r('SemanticRoleIri'),basis:e(sir.Record_SemanticRoleClaim!.properties.basis!.enum!)}),
      CoverageEntry:o({subjectId:r('RecordId'),analysis:e(sir.Coverage!.properties.analysis!.enum!),status:e(sir.Coverage!.properties.status!.enum!),gapIds:a(r('RecordId'),128)}),
      Disclosure:o({reason:e(['analysis-gap','unresolved-target','unsupported-rule','context-excluded','view-filtered','budget-omission','unplaced-occurrence','opaque-interior','not-assessed']),subjectId:r('RecordId'),related:r('RecordSet')},['subjectId','related']),
      NavigationAction:u(o({kind:l('open-focus'),anchorId:r('RecordId'),lens:r('Lens'),perspective:r('Perspective'),detail:r('Detail')}),o({kind:l('expand-inline'),anchorId:r('RecordId'),lens:r('Lens')}),o({kind:l('follow-reference'),targetId:r('RecordId'),lens:r('Lens'),perspective:r('Perspective'),detail:r('Detail'),supportIds:a(r('SupportId'),64,1)})),
      FlowQualifier:o({transitionKind:e(sir.Record_ControlFlowTransition!.properties.transitionKind!.enum!),guardId:r('RecordId'),caseExpression:s(),cleanup:o({boundaryId:r('RecordId'),completionKind:e(sir.Cleanup!.properties.completionKind!.enum!),token:s(512)}),contextId:r('ContextId')},['guardId','caseExpression','cleanup','contextId']),
      Port:o({id:r('PortId'),nodeId:r('NodeId'),endpointId:r('RecordId'),direction:e(['in','out']),reason:e(['visible','collapsed','unrepresented-in-scope','outside-scope']),transitionId:r('RecordId')}),
      FlowEdge:o({kind:l('control-flow'),id:r('EdgeId'),derivation:l('direct'),scopeRelation:r('ScopeRelation'),sourcePortId:r('PortId'),targetPortId:r('PortId'),transitionId:r('RecordId'),ownerId:r('RecordId'),qualifier:r('FlowQualifier'),supportBases:a(r('SupportBasis'),4,1)}),
      RelationFamily:e([...new Set(Object.values(registry.associations).map(v=>v.family)),'invocation','module-reference','communication']),
      RelationWitness:u(o({kind:l('association'),associationKind:r('AssociationKind'),associationId:r('AssociationId')}),o({kind:l('binding'),callSiteId:r('RecordId'),writtenReferenceId:r('RecordId'),bindingIds:a(r('RecordId'),128,1),level:e(['declared','implementation'])}),o({kind:l('qualified'),recordKind:e(Object.keys(edgePolicy.records).filter(k=>k!=='ControlFlowTransition'&&k!=='TargetBinding')),recordId:r('RecordId'),orderedWitness:this.array(r('SupportId'),128,1,false)})),
      RelationContribution:o({sourceId:r('RecordId'),targetId:r('RecordId'),scopeRelation:r('ScopeRelation'),modality:e(['static-relation','declared-target','possible-implementation','potential-effect','configured']),witness:r('RelationWitness'),supportBases:a(r('SupportBasis'),4,1),contextIds:a(r('ContextId'),64),qualifierIds:a(r('RecordId'),128)}),
      RelationEdge:o({kind:l('relation'),id:r('EdgeId'),family:r('RelationFamily'),derivation:e(['direct','derived','aggregated']),sourceNodeId:r('NodeId'),targetNodeId:r('NodeId'),contributions:a(r('RelationContribution'),128,1)}),
      Edge:u(r('FlowEdge'),r('RelationEdge')),
      FlowInventory:o({incident:r('TransitionSet'),hiddenInternal:r('TransitionSet'),omitted:r('TransitionSet'),internalReachability:l('not-projected')}),
      MemberEntry:o({recordId:r('RecordId'),recordKind:r('RecordKind'),label:s(512),labelBasis:e(['descriptive-name','technical-name','registered-kind']),navigation:a(r('NavigationAction'),32)}),
      MemberPage:o({entries:a(r('MemberEntry'),256),totalKnown:i(),nextCursor:s(4096)},['nextCursor']),
    };
    const primaryCommon={id:r('NodeId'),identity:l('primary'),label:s(512),labelBasis:e(['descriptive-name','technical-name','registered-kind']),primaryId:r('RecordId'),mode:e(['leaf','collapsed','expanded']),parentNodeId:r('NodeId'),represented:r('RecordSet'),endpointMembers:r('RecordSet'),contributingRecordIds:a(r('RecordId'),128),membershipSupportIds:a(r('SupportId'),128),facets:a(r('FacetKind'),16),supportBases:a(r('SupportBasis'),4),roles:a(r('RoleAnnotation'),64),navigation:a(r('NavigationAction'),32),disclosures:a(r('Disclosure'),64)};
    const primaries:Schema[]=[];
    for(const [kind,rule] of Object.entries(registry.recordKinds)){
      if(!['component','conditional'].includes(rule.disposition)||!rule.projectionKind)continue;
      const variants=[rule.variant,...Object.values(registry.facets).filter(f=>f.disposition==='specialize'&&f.allowedPrimaryCoreKinds.includes(kind)).map(f=>f.variant)];
      primaries.push(o({...primaryCommon,kind:l(rule.projectionKind),recordKind:l(kind),variant:e(variants)},['parentNodeId']));
    }
    defs.PrimaryNode=u(...primaries);
    defs.BoundaryNode=o({id:r('NodeId'),identity:l('alias'),kind:l('BoundaryReference'),variant:l('boundary-reference'),canonicalId:r('RecordId'),recordKind:r('RecordKind'),label:s(512),reason:e(['unrepresented-in-scope','outside-scope']),navigation:a(r('NavigationAction'),32),disclosures:a(r('Disclosure'),64)});
    defs.Node=u(r('PrimaryNode'),r('BoundaryNode'));
    const common={schemaVersion:l(this.version),request:r('ProjectionRequest'),scopeId:r('ScopeId'),sceneId:r('SceneId'),sourceStatus:e(['admitted','fixture']),coverage:a(r('CoverageEntry'),256),disclosures:a(r('Disclosure'),128),scopeMembers:r('RecordSet')};
    defs.GraphScene=o({...common,kind:l('graph'),nodes:a(r('Node'),512),ports:a(r('Port'),2048),edges:a(r('Edge'),1024),flowInventory:r('FlowInventory')},['flowInventory']);
    defs.MemberListScene=o({...common,kind:l('member-list'),reason:e(['budget','unsupported-topology','requested-membership']),page:r('MemberPage'),flowInventory:r('FlowInventory')},['flowInventory']);
    defs.ProjectionScene=u(r('GraphScene'),r('MemberListScene'));
    const out=resolve(this.dir,'generated');mkdirSync(out,{recursive:true});
    for(const [file,ref] of [['projection-request.schema.json','ProjectionRequest'],['projection-scene.schema.json','ProjectionScene']] as const){
      const reachable:Record<string,Schema>={};
      const visit=(name:string):void=>{if(reachable[name])return;const d=defs[name];assert(d,name);reachable[name]=d;const walk=(v:unknown):void=>{if(Array.isArray(v)){for(const x of v)walk(x);}else if(v!==null&&typeof v==='object'){for(const [k,x] of Object.entries(v)){if(k==='$ref'&&typeof x==='string')visit(x.split('/').at(-1)!);else walk(x);}}};walk(d);};visit(ref);
      writeFileSync(resolve(out,file),JSON.stringify({$schema:'https://json-schema.org/draft/2020-12/schema',$id:`urn:narys:projection:${this.version}:${ref}`,$ref:`#/$defs/${ref}`,$defs:reachable},null,2)+'\n');
    }
    writeFileSync(resolve(out,'model.ts'),'// Generated by src/generate.ts. Do not edit.\n'+Object.entries(defs).map(([k,v])=>`export type ${k} = ${this.ts(v)};`).join('\n')+'\n');
    writeFileSync(resolve(out,'policy-pins.json'),JSON.stringify({version:this.version,sirSchemaVersion:registry.sirSchemaVersion,policyDigest,pins,primaryRecordKinds:primaries.length},null,2)+'\n');
    console.log(`Generated ${primaries.length} primary record alternatives, ${Object.keys(registry.facets).length} facets, ${Object.keys(registry.associations).length} associations`);
  }
}
ContractGenerator.run();
