import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

interface Fixture {
  readonly id: string;
  readonly data: string;
  readonly conforms: boolean;
  readonly violationQuery?: string;
}
interface Query {
  readonly id: string;
  readonly question: string;
  readonly fixture: string;
  readonly query: string;
  readonly expected: boolean;
}
interface Manifest {
  readonly schemaVersion: 1;
  readonly developmentRecord: string;
  readonly ontology: string | null;
  readonly shapes: string | null;
  readonly profile: 'DL' | 'EL';
  readonly reasoner: 'hermit' | 'ELK';
  readonly requiredQuestions: readonly string[];
  readonly fixtures: readonly Fixture[];
  readonly queries: readonly Query[];
}
interface RunOptions { readonly manifest: string; readonly stage: number }
interface CheckRecord { readonly name: string; readonly status: 'passed' | 'failed' | 'blocked' | 'not-applicable'; readonly detail: string }
interface CommandResult { readonly stdout: string; readonly stderr: string; readonly status: number | null; readonly error?: Error }

class ValidationFailure extends Error {}
class ValidationBlocked extends Error {}

class Input {
  static object(value: unknown, context: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ValidationFailure(`${context}: expected object`);
    // Guard verifies an ordinary JSON object. No value assertions are made.
    return Object.fromEntries(Object.entries(value));
  }
  static string(value: unknown, context: string): string {
    if (typeof value !== 'string' || value.trim() === '') throw new ValidationFailure(`${context}: expected non-empty string`);
    return value;
  }
  static path(value: unknown, context: string): string {
    const path = Input.string(value, context);
    if (isAbsolute(path) || path.includes('\0') || /[\r\n]/.test(path) || /^[a-z][a-z0-9+.-]*:/i.test(path)) throw new ValidationFailure(`${context}: expected relative local path`);
    return path;
  }
  static nullablePath(value: unknown, context: string): string | null { return value === null ? null : Input.path(value, context); }
  static boolean(value: unknown, context: string): boolean {
    if (typeof value !== 'boolean') throw new ValidationFailure(`${context}: expected boolean`);
    return value;
  }
  static array(value: unknown, context: string): readonly unknown[] {
    if (!Array.isArray(value)) throw new ValidationFailure(`${context}: expected array`);
    return value;
  }
  static identifier(value: unknown, context: string): string {
    const id = Input.string(value, context);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id)) throw new ValidationFailure(`${context}: invalid identifier`);
    return id;
  }
  static keys(value: Record<string, unknown>, allowed: readonly string[], context: string): void {
    for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new ValidationFailure(`${context}: unexpected field ${key}`);
  }
  static unique(values: readonly string[], context: string): void {
    if (new Set(values).size !== values.length) throw new ValidationFailure(`${context}: duplicate identifiers`);
  }
}

class ManifestParser {
  static parse(content: string): Manifest {
    const raw: unknown = JSON.parse(content);
    const value = Input.object(raw, 'manifest');
    Input.keys(value, ['schemaVersion','developmentRecord','ontology','shapes','profile','reasoner','requiredQuestions','fixtures','queries'], 'manifest');
    if (value.schemaVersion !== 1) throw new ValidationFailure('Unsupported manifest schemaVersion');
    const profile = value.profile;
    const reasoner = value.reasoner;
    if (profile !== 'DL' && profile !== 'EL') throw new ValidationFailure('Unsupported OWL profile');
    if (reasoner !== 'hermit' && reasoner !== 'ELK') throw new ValidationFailure('Unsupported reasoner');
    if (reasoner === 'ELK' && profile !== 'EL') throw new ValidationFailure('ELK requires the EL profile');
    const requiredQuestions = Input.array(value.requiredQuestions, 'requiredQuestions').map(v => Input.identifier(v, 'CQ ID'));
    for (const id of requiredQuestions) if (!/^CQ-\d+$/.test(id)) throw new ValidationFailure(`Invalid competency question ID: ${id}`);
    const fixtures = Input.array(value.fixtures, 'fixtures').map(v => ManifestParser.fixture(v));
    const queries = Input.array(value.queries, 'queries').map(v => ManifestParser.query(v));
    Input.unique(requiredQuestions, 'requiredQuestions');
    Input.unique(fixtures.map(v => v.id), 'fixtures');
    Input.unique(queries.map(v => v.id), 'queries');
    for (const q of queries) {
      if (!requiredQuestions.includes(q.question)) throw new ValidationFailure(`${q.id}: unregistered CQ ${q.question}`);
      if (!fixtures.some(f => f.id === q.fixture && f.conforms)) throw new ValidationFailure(`${q.id}: query requires a conforming fixture`);
    }
    return { schemaVersion: 1, developmentRecord: Input.path(value.developmentRecord, 'developmentRecord'), ontology: Input.nullablePath(value.ontology,'ontology'), shapes: Input.nullablePath(value.shapes,'shapes'), profile, reasoner, requiredQuestions, fixtures, queries };
  }
  private static fixture(raw: unknown): Fixture {
    const v = Input.object(raw, 'fixture');
    Input.keys(v, ['id','data','conforms','violationQuery'], 'fixture');
    const base = {id: Input.identifier(v.id,'fixture.id'), data: Input.path(v.data,'fixture.data'), conforms: Input.boolean(v.conforms,'fixture.conforms')};
    if (!base.conforms && v.violationQuery === undefined) throw new ValidationFailure(`${base.id}: negative fixture requires violationQuery`);
    if (base.conforms && v.violationQuery !== undefined) throw new ValidationFailure(`${base.id}: positive fixture cannot require a violation`);
    return v.violationQuery === undefined ? base : {...base, violationQuery: Input.path(v.violationQuery,'fixture.violationQuery')};
  }
  private static query(raw: unknown): Query {
    const v = Input.object(raw, 'query');
    Input.keys(v, ['id','question','fixture','query','expected'], 'query');
    return { id: Input.identifier(v.id,'query.id'), question: Input.identifier(v.question,'query.question'), fixture: Input.identifier(v.fixture,'query.fixture'), query: Input.path(v.query,'query.query'), expected: Input.boolean(v.expected,'query.expected') };
  }
}

class RepositoryFiles {
  private readonly root = realpathSync(process.cwd());
  private readonly hashes = new Map<string,string>();
  private readonly base: string;
  readonly manifest: string;
  constructor(manifest: string) {
    this.manifest = this.inside(resolve(this.root, manifest));
    this.base = dirname(this.manifest);
  }
  inside(path: string): string {
    const resolved = realpathSync(path);
    const rel = relative(this.root, resolved);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new ValidationFailure(`Path outside repository: ${path}`);
    return resolved;
  }
  read(path: string): string {
    const actual = this.inside(path);
    if (!statSync(actual).isFile()) throw new ValidationFailure(`Not a file: ${path}`);
    const bytes = readFileSync(actual);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const earlier = this.hashes.get(actual);
    if (earlier !== undefined && earlier !== hash) throw new ValidationBlocked(`Input changed during check: ${actual}`);
    this.hashes.set(actual, hash);
    return bytes.toString('utf8');
  }
  input(path: string): string {
    const actual = this.inside(resolve(this.base,path));
    this.read(actual);
    return actual;
  }
  assertUnchanged(): void {
    for (const [path, hash] of this.hashes) if (createHash('sha256').update(readFileSync(path)).digest('hex') !== hash) throw new ValidationBlocked(`Input changed during check: ${path}`);
  }
  snapshot(): Record<string,string> {
    return Object.fromEntries([...this.hashes.entries()].map(([p,h])=>[relative(this.root,p),h]).sort(([a],[b]) => String(a).localeCompare(String(b))));
  }
  reports(): string {
    const directory = join(this.base,'validation-reports');
    if (!existsSync(directory)) mkdirSync(directory);
    const actual = this.inside(directory);
    return mkdtempSync(join(actual,'run-'));
  }
}

class Commands {
  private index = 0;
  private readonly reports: string;
  constructor(reports: string) { this.reports = reports; }
  run(tool: string, args: readonly string[], label: string): string {
    const result = spawnSync(tool,[...args],{encoding:'utf8',timeout:120_000,maxBuffer:32*1024*1024, shell:false});
    const outcome: CommandResult = {stdout:result.stdout ?? '',stderr:result.stderr ?? '',status:result.status,...(result.error ? {error:result.error}: {})};
    const file = join(this.reports, `${String(++this.index).padStart(3,'0')}-${label}.log`);
    writeFileSync(file, JSON.stringify({tool,args,status:outcome.status,error:outcome.error?.message,stdout:outcome.stdout,stderr:outcome.stderr},null,2)+'\n');
    if (outcome.error || outcome.status === null) throw new ValidationBlocked(`${label}: tool unavailable, timed out or terminated; see ${file}`);
    if (outcome.status !== 0) throw new ValidationFailure(`${label}: command exit ${outcome.status}; see ${file}`);
    return outcome.stdout;
  }
}

class OntologyValidator {
  private readonly checks: CheckRecord[] = [];
  private readonly commands: Commands;
  private readonly files: RepositoryFiles;
  private readonly reportDir: string;
  private readonly stage: number;
  constructor(files: RepositoryFiles, reportDir: string, stage: number) {
    this.files = files;
    this.reportDir = reportDir;
    this.stage = stage;
    this.commands = new Commands(reportDir);
  }
  run(): number {
    let status: 'passed' | 'failed' | 'blocked' = 'passed';
    let error: string | undefined;
    try {
      const manifest = ManifestParser.parse(this.files.read(this.files.manifest));
      this.validateRecord(manifest);
      this.checkPlan(manifest);
      this.validateArtifacts(manifest);
      this.files.assertUnchanged();
      this.checks.push({name:'input-stability',status:'passed',detail:'All tracked input file bytes unchanged at end of run'});
    } catch (e: unknown) {
      status = e instanceof ValidationBlocked ? 'blocked' : 'failed';
      error = e instanceof Error ? e.message : String(e);
      this.checks.push({name:'run',status,detail:error});
    }
    const inputs = this.files.snapshot();
    const digest = createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
    const report = {schemaVersion:1,stage:this.stage,status,completedAt:new Date().toISOString(),nodeVersion:process.version,inputs,inputDigest:digest,checks:this.checks,...(error ? {error}:{}),limitations:['Structural and executable checks only; not human approval or semantic completeness.','Tool versions, import source provenance, extraction checks and additional entailment tests must be recorded separately when applicable.']};
    const path = join(this.reportDir,'report.json');
    writeFileSync(path,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({status,stage:this.stage,report:path,inputDigest:digest,...(error ? {error}: {})},null,2));
    return status === 'passed' ? 0 : status === 'blocked' ? 2 : 1;
  }
  private validateRecord(m: Manifest): void {
    const record = this.files.read(this.files.input(m.developmentRecord));
    let previous = -1;
    for (let n=1;n<=7;n++) {
      const matches = [...record.matchAll(new RegExp(`^## Step ${n} — .+$`,'gm'))];
      const match = matches[0];
      if (matches.length !== 1 || match === undefined || match.index <= previous) throw new ValidationFailure(`Development record requires exactly one ordered heading for Step ${n}`);
      previous = match.index;
    }
    for (const id of m.requiredQuestions) if (!new RegExp(`\\b${id}\\b`).test(record)) throw new ValidationFailure(`CQ ${id} is not referenced in development record`);
    this.checks.push({name:'record-structure',status:'passed',detail:'Seven ordered step headings and declared CQ references exist; content/approvals require human review'});
  }
  private checkPlan(m: Manifest): void {
    if (this.stage>=4 && m.ontology===null) throw new ValidationFailure('Stage 4+ requires ontology');
    if (this.stage>=6 && m.shapes===null) throw new ValidationFailure('Stage 6+ requires shapes');
    if ((m.shapes!==null || m.fixtures.length>0 || m.queries.length>0) && m.ontology===null) throw new ValidationFailure('Shapes/fixtures/queries require ontology');
    if (m.fixtures.length>0 && m.shapes===null) throw new ValidationFailure('Fixtures require shapes');
    if (this.stage>=6 && (!m.fixtures.some(f=>f.conforms) || !m.fixtures.some(f=>!f.conforms))) throw new ValidationFailure('Stage 6+ requires positive and targeted negative probes; use an explicitly approved alternate plan if inapplicable');
    if (this.stage===7) {
      if (m.requiredQuestions.length===0) throw new ValidationFailure('Stage 7 requires CQ coverage');
      for (const id of m.requiredQuestions) if (!m.queries.some(q=>q.question===id && q.expected)) throw new ValidationFailure(`Missing positive assertion for ${id}`);
    }
    // Track all inputs before running third-party tools.
    for (const p of [m.ontology,m.shapes,...m.fixtures.flatMap(f=>[f.data,f.violationQuery ?? null]),...m.queries.map(q=>q.query)]) if (p!==null) this.files.input(p);
  }
  private validateArtifacts(m: Manifest): void {
    if (m.ontology===null) {
      this.checks.push({name:'formal-validation',status:'not-applicable',detail:'No formal artifacts declared at this stage'});
      return;
    }
    const ontology = this.files.input(m.ontology);
    this.checkRdf(ontology,'ontology');
    if (!this.ask([ontology],this.internalQuery('ontology-declaration','ASK { ?o a <http://www.w3.org/2002/07/owl#Ontology> . FILTER(isIRI(?o)) }'),'ontology-declaration')) throw new ValidationFailure('Expected a named owl:Ontology');
    this.reason(ontology,m,'ontology');
    if (m.shapes===null) {
      this.checks.push({name:'shape-validation',status:'not-applicable',detail:'No shape graph declared'});
      return;
    }
    const shapes = this.files.input(m.shapes);
    this.checkRdf(shapes,'shapes');
    this.commands.run('shacl',['parse',shapes],'shapes-parse');
    this.checks.push({name:'shapes-parse',status:'passed',detail:'Shape graph parsed'});
    const valid = new Map<string,string>();
    for (const fixture of m.fixtures) {
      const data = this.files.input(fixture.data);
      const name = `fixture-${fixture.id}`;
      this.checkRdf(data,name);
      const merged = join(this.reportDir,`${name}-asserted.ttl`);
      const combined = this.commands.run('riot',['--output=TTL',ontology,data],`${name}-merge`);
      writeFileSync(merged,combined);
      if (fixture.conforms) this.reason(merged,m,name);
      const report = join(this.reportDir,`${name}-shacl.ttl`);
      writeFileSync(report,this.commands.run('shacl',['validate','--shapes',shapes,'--data',merged],`${name}-shacl`));
      this.commands.run('riot',['--validate',report],`${name}-report-parse`);
      const ns = 'PREFIX sh: <http://www.w3.org/ns/shacl#>\n';
      const expected = this.internalQuery(`${name}-conforms`,`${ns}ASK { ?r a sh:ValidationReport ; sh:conforms ${fixture.conforms} . FILTER NOT EXISTS { ?r sh:conforms ${!fixture.conforms} } }`);
      if (!this.ask([report],expected,`${name}-conforms`)) throw new ValidationFailure(`${fixture.id}: SHACL conformance result did not match expected ${fixture.conforms}`);
      if (!fixture.conforms) {
        if (!fixture.violationQuery || !this.ask([report],this.files.input(fixture.violationQuery),`${name}-intended-violation`)) throw new ValidationFailure(`${fixture.id}: expected violation not demonstrated`);
      } else valid.set(fixture.id,merged);
      this.checks.push({name, status:'passed',detail:fixture.conforms?'Conforming instance graph; profile/coherence and SHACL checks passed':'Nonconforming instance graph rejected for expected violation'});
    }
    if (m.fixtures.length===0) this.checks.push({name:'fixture-validation',status:'not-applicable',detail:'No fixtures declared yet'});
    for (const q of m.queries) {
      const data = valid.get(q.fixture);
      if (data===undefined) throw new ValidationFailure(`No conforming graph for ${q.id}`);
      const actual = this.ask([data],this.files.input(q.query),`query-${q.id}`);
      if (actual!==q.expected) throw new ValidationFailure(`${q.id} (${q.question}): expected ${q.expected}, got ${actual}`);
      this.checks.push({name:q.id,status:'passed',detail:`${q.question}: asserted-graph ASK=${actual}`});
    }
    if (m.queries.length===0) this.checks.push({name:'CQ-query-tests',status:'not-applicable',detail:'No executable CQ probes declared yet'});
  }
  private checkRdf(path: string, name: string): void {
    this.commands.run('riot',['--validate',path],`${name}-rdf`);
    const imports = this.internalQuery(`${name}-imports`,'ASK { ?s <http://www.w3.org/2002/07/owl#imports> ?o }');
    if (this.ask([path],imports,`${name}-imports`)) throw new ValidationBlocked(`${name}: owl:imports not allowed in starter; build and validate a pinned offline closure first`);
    this.checks.push({name:`${name}-rdf`,status:'passed',detail:'RDF parsed; no owl:imports triples'});
  }
  private reason(path: string, m: Manifest, name: string): void {
    this.commands.run('robot',['validate-profile','--profile',m.profile,'--input',path,'--output',join(this.reportDir,`${name}-profile.txt`)],`${name}-profile`);
    this.commands.run('robot',['reason','--reasoner',m.reasoner,'--equivalent-classes-allowed','asserted-only','--input',path,'--output',join(this.reportDir,`${name}-reasoned.owl`)],`${name}-reason`);
    this.checks.push({name:`${name}-logic`,status:'passed',detail:`ROBOT ${m.profile} profile and ${m.reasoner} logical validation; new named equivalences disallowed by configured check`});
  }
  private internalQuery(name: string, query: string): string {
    const path = join(this.reportDir,`${name}.rq`);
    writeFileSync(path,query+'\n');
    return path;
  }
  private ask(data: readonly string[], query: string, name: string): boolean {
    const stdout = this.commands.run('sparql',[...data.flatMap(p=>['--data',p]),'--query',query,'--results=JSON'],name);
    let result: unknown;
    try { result=JSON.parse(stdout); } catch { throw new ValidationFailure(`${name}: expected SPARQL JSON ASK output`); }
    return Input.boolean(Input.object(result,name).boolean,`${name}.boolean`);
  }
}

class Cli {
  static parse(args: readonly string[]): RunOptions {
    if (args.length!==4 || args[0]!=='--manifest' || args[2]!=='--stage') throw new ValidationFailure('Usage: validate-ontology.mts --manifest <path> --stage <1-7>');
    const manifest=Input.path(args[1],'manifest');
    const stage=Number(args[3]);
    if (!Number.isInteger(stage)||stage<1||stage>7) throw new ValidationFailure('Stage must be 1–7');
    return {manifest,stage};
  }
  static run(args: readonly string[]): number {
    try {
      const opts=Cli.parse(args);
      const files=new RepositoryFiles(opts.manifest);
      return new OntologyValidator(files,files.reports(),opts.stage).run();
    } catch (e: unknown) {
      console.error(e instanceof Error ? e.message : String(e));
      return e instanceof ValidationFailure ? 1 : 2;
    }
  }
}

process.exitCode = Cli.run(process.argv.slice(2));
