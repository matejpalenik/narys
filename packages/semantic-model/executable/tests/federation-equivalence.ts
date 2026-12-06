import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { federation, CoreBindings, RDF_TYPE } from '../src/compiler.ts';
import { RdfGraph, SirRdfCodec, type RdfTriple, type RecordMetadata, type RdfSidecar } from '../src/rdf.ts';
import type { RecordId } from '../generated/model.ts';
import { CanonicalJson } from '../src/identity.ts';

/** Test-only independent RDF parser; no network or new source facts. */
class RepresentativeCorpus {
  static readonly root = dirname(fileURLToPath(import.meta.resolve('@narys/ontology/federation.json')));
  static paths(): string[] {
    const paths = federation.modules.filter(m=>m!=='software').flatMap(m=>{
      const directory=resolve(this.root,m,'fixtures/representative');
      return readdirSync(directory).filter(name=>name.endsWith('.ttl')).sort().map(name=>resolve(directory,name));
    });
    return [...paths,...['bank-account.ttl','module-reference-valid.ttl'].map(name=>resolve(this.root,'software/fixtures',name))];
  }
  static parse(paths: readonly string[]): readonly {path:string;triples:RdfTriple[]}[] {
    const script=String.raw`import json,sys
from rdflib import Graph,URIRef,Literal,XSD
result=[]
for path in json.load(sys.stdin):
    triples=[]
    for s,p,o in Graph().parse(path,format='turtle'):
        if not isinstance(s,URIRef) or not isinstance(p,URIRef): raise ValueError('Unnamed RDF term: '+path)
        if isinstance(o,URIRef): obj={'kind':'iri','value':str(o)}
        elif isinstance(o,Literal) and not o.language and str(o.datatype or XSD.string) in [str(XSD.string),str(XSD.integer),str(XSD.boolean)]:
            obj={'kind':'literal','datatype':str(o.datatype or XSD.string),'value':o.toPython()}
        else: raise ValueError('Unsupported RDF object: '+str(o))
        triples.append({'subject':str(s),'predicate':str(p),'object':obj})
    result.append({'path':path,'triples':triples})
print(json.dumps(result))`;
    const child=spawnSync('python3',['-c',script],{input:JSON.stringify(paths),encoding:'utf8',maxBuffer:64*1024*1024,timeout:60000});
    if(child.status!==0)throw Error(child.stderr||child.error?.message||'Independent RDF parser failed');
    return JSON.parse(child.stdout) as {path:string;triples:RdfTriple[]}[];
  }
}

/** This verifies the registered RDF mapping only. The test sidecar deliberately omits
 * revision identity, byte offsets and extraction provenance not supplied by an RDF graph.
 * It is NOT a valid canonical snapshot, and must never be passed to production admission.
 * Keep fixture IRIs unchanged to compare graph assertions without arbitrary remapping. */
class GraphTransportProbe {
  static roundTrip(triples:readonly RdfTriple[]) {
    const subjects=[...new Set(triples.filter(t=>t.predicate===RDF_TYPE).map(t=>t.subject))];
    const records:RecordMetadata[]=subjects.map(subject=>{
      const {facets}=SirRdfCodec.classification(triples,subject);
      const evidenceIds=triples.filter(t=>t.subject===subject&&t.predicate===CoreBindings.iri('has source evidence')).map(t=>t.object.value as RecordId<'SourceSpan'>);
      return {id:subject as RecordId,identity:{policy:'fixture',key:subject},...(facets.length?{facetEvidence:facets.map(kind=>({kind,evidenceIds}))}:{})};
    });
    const associations=triples.flatMap(t=>{
      const rule=SirRdfCodec.associationRules.find(a=>a.iri===t.predicate);
      return rule&&!RdfGraph.isSubsumed(t,triples)?[SirRdfCodec.fixtureAssociation(rule.kind,t.subject as RecordId,t.object.value as RecordId)]:[];
    });
    const envelope={} as RdfSidecar['envelope']; // transport-only, deliberately no fabricated repository identity
    const result=SirRdfCodec.import({triples,sidecar:{envelope,records,associations}});
    const exported=SirRdfCodec.export(result).triples;
    const expected=RdfGraph.unique(triples).map(t=>RdfGraph.key(t));
    const actual=new Set(exported.map(t=>RdfGraph.key(t)));
    if(!RdfGraph.equivalent(triples,exported))throw Error('Registered closure differs');
    return {records:result.records.length,associations:result.associations.length,exportedTriples:exported.length,exact:expected.length===actual.size&&expected.every(t=>actual.has(t))};
  }
  static test(triples:readonly RdfTriple[]){try{return {status:'pass' as const,...this.roundTrip(triples)};}catch(error){return {status:'blocked' as const,error:String(error)};}}
}

class FederationEquivalence {
  static run(){
    const registered=new Set([RDF_TYPE,...federation.core.properties.map(p=>p.iri),...federation.properties.map(p=>p.iri)]);
    return RepresentativeCorpus.parse(RepresentativeCorpus.paths()).map(({path,triples})=>{
      const unregistered=triples.filter(t=>!registered.has(t.predicate));
      const registeredTriples=triples.filter(t=>registered.has(t.predicate));
      const revisions=triples.filter(t=>t.predicate===RDF_TYPE&&t.object.value===federation.byKind.get('SourceRevision')!.iri).map(t=>t.subject);
      const unknownPredicateCounts=Object.fromEntries([...new Set(unregistered.map(t=>t.predicate))].map(p=>[p,unregistered.filter(t=>t.predicate===p).length]));
      const raw=GraphTransportProbe.test(triples);
      const mapped=unregistered.length?GraphTransportProbe.test(registeredTriples):raw;
      // Diagnose the two legacy frontend bridge fixtures; do not silently repair their inputs.
      const callType=federation.byKind.get('CallSite')!.iri;
      const callSubjects=new Set(triples.filter(t=>t.predicate===RDF_TYPE&&t.object.value===callType).map(t=>t.subject));
      const staleCaller=registeredTriples.filter(t=>t.predicate===CoreBindings.iri('is in callable')&&callSubjects.has(t.subject));
      const correctedCallerProbe=staleCaller.length?GraphTransportProbe.test(registeredTriples.map(t=>staleCaller.includes(t)?{...t,predicate:CoreBindings.iri('has call site caller')}:t)):null;
      return {path:relative(RepresentativeCorpus.root,path),sha256:CanonicalJson.sha(readFileSync(path)),assertions:triples.length,registeredAssertions:registeredTriples.length,revisions:revisions.length,unknownPredicateCounts,raw,mapped,correctedCallerProbe};
    });
  }
}

const results=FederationEquivalence.run();
console.log(JSON.stringify(results,null,2));
// Regression expectations for the exact existing corpus, not admission criteria.
assert.equal(results.length,38);
assert.equal(results.reduce((n,r)=>n+r.assertions,0),10109);
assert.equal(results.reduce((n,r)=>n+r.registeredAssertions,0),9869);
const externalPredicates=new Map<string,number>();
for(const r of results)for(const [p,n] of Object.entries(r.unknownPredicateCounts))externalPredicates.set(p,(externalPredicates.get(p)??0)+n);
assert.deepEqual([...externalPredicates.entries()].sort(),[
  ['http://www.w3.org/2000/01/rdf-schema#label',238],
  ['http://www.w3.org/2002/07/owl#differentFrom',2],
].sort());
assert.equal(results.filter(r=>r.raw.status==='pass').length,13);
assert.equal(results.filter(r=>r.mapped.status==='pass').length,35);
assert.ok(results.every(r=>r.mapped.status!=='pass'||r.mapped.exact));
assert.equal(results.filter(r=>r.correctedCallerProbe?.status==='pass').length,2);
assert.deepEqual(results.filter(r=>r.mapped.status==='blocked').map(r=>r.path).sort(),[
  'background_work_and_events/fixtures/representative/narys-refused.ttl',
  'frontend_backend_bridge/fixtures/representative/two-app-unresolved.ttl',
  'frontend_backend_bridge/fixtures/representative/two-app.ttl',
]);
