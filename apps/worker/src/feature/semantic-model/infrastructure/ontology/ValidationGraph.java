import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import org.apache.jena.graph.Graph;
import org.apache.jena.graph.GraphMemFactory;
import org.apache.jena.graph.Node;
import org.apache.jena.graph.NodeFactory;
import org.apache.jena.graph.Triple;
import org.apache.jena.graph.impl.GraphBase;
import org.apache.jena.query.QueryExecution;
import org.apache.jena.query.QueryFactory;
import org.apache.jena.rdf.model.ModelFactory;
import org.apache.jena.riot.RDFDataMgr;
import org.apache.jena.shacl.ShaclValidator;
import org.apache.jena.util.iterator.ExtendedIterator;
import org.apache.jena.util.iterator.NullIterator;

/**
 * A private, single-writer Jena graph. The indexes use storage addresses. All
 * reads, including bound query arguments, use this revision's exact RDF names.
 * The parent discards the entire process on any error or cancellation.
 */
final class ValidationGraph extends GraphBase {
    private static final String SLOT = "urn:narys:slot:";
    private static final String RECORD = "urn:narys:sir:record:";
    private final Graph store = GraphMemFactory.createDefaultGraph();
    private final Map<Node, Node> addresses = new HashMap<>();
    private Map<Node, Node> names = new HashMap<>();
    private int schemaSize = -1;

    private Node internal(Node node) {
        return addresses.getOrDefault(node, node);
    }

    private Node external(Node node) {
        return names.getOrDefault(node, node);
    }

    @Override
    protected ExtendedIterator<Triple> graphBaseFind(Triple pattern) {
        // A bound external term can never address a private index position.
        if (names.containsKey(pattern.getSubject()) || names.containsKey(pattern.getObject()))
            return NullIterator.instance();
        return store.find(internal(pattern.getSubject()), pattern.getPredicate(),
                internal(pattern.getObject())).mapWith(t ->
                Triple.create(external(t.getSubject()), t.getPredicate(), external(t.getObject())));
    }

    @Override
    protected boolean graphBaseContains(Triple triple) {
        if (names.containsKey(triple.getSubject()) || names.containsKey(triple.getObject()))
            return false;
        return store.contains(internal(triple.getSubject()), triple.getPredicate(),
                internal(triple.getObject()));
    }

    @Override
    protected int graphBaseSize() {
        return store.size();
    }

    private void update(Path dir, int expected, int retained) throws Exception {
        if (schemaSize == -1) {
            for (String file : Files.readAllLines(dir.resolve("schema"))) {
                RDFDataMgr.read(store, dir.resolve(file).toUri().toString());
            }
            schemaSize = store.size();
        }
        // Remove every prior subject except the exact matches. Incoming links
        // belong to their source subject and are fingerprinted there.
        addresses.clear();
        Map<Node, Node> next = new HashMap<>();
        try (BufferedReader rows = Files.newBufferedReader(dir.resolve("subjects"))) {
            for (String line; (line = rows.readLine()) != null;) {
                if (line.length() != 129) throw new IllegalStateException();
                Node slot = NodeFactory.createURI(SLOT + line.substring(1, 65));
                Node name = NodeFactory.createURI(RECORD + line.substring(65));
                if (next.put(slot, name) != null || addresses.put(name, slot) != null)
                    throw new IllegalStateException();
                if (line.startsWith("=")) {
                    if (names.remove(slot) == null) throw new IllegalStateException();
                    retained--;
                } else if (!line.startsWith("+")) throw new IllegalStateException();
            }
        }
        if (retained != 0) throw new IllegalStateException();
        for (Node old : names.keySet()) store.remove(old, Node.ANY, Node.ANY);
        names = next;
        RDFDataMgr.read(store, dir.resolve("changes.nt").toUri().toString());
        if (store.size() - schemaSize != expected) throw new IllegalStateException();
    }

    private String validate(Path dir) throws Exception {
        long start = System.nanoTime();
        var counts = Files.readString(dir.resolve("counts")).split(" ");
        update(dir, Integer.parseInt(counts[0]), Integer.parseInt(counts[1]));
        long loaded = System.nanoTime();
        Graph shapes = RDFDataMgr.loadGraph(dir.resolve("shapes.ttl").toUri().toString());
        if (!ShaclValidator.get().validate(shapes, this).conforms()) return "SHACL";
        long checked = System.nanoTime();
        int queries = 0;
        var model = ModelFactory.createModelForGraph(this);
        for (String file : Files.readAllLines(dir.resolve("queries"))) {
            var query = QueryFactory.read(dir.resolve(file).toUri().toString());
            if (!query.isSelectType()) throw new IllegalStateException();
            try (var execution = QueryExecution.create(query, model)) {
                if (execution.execSelect().hasNext()) return "SPARQL " + queries;
            }
            queries++;
        }
        return "OK " + addresses.size() + " " + queries + " " + (loaded - start)
                + " " + (checked - loaded) + " " + (System.nanoTime() - checked);
    }

    public static void main(String[] args) throws Exception {
        ValidationGraph graph = new ValidationGraph();
        try (var input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            for (String request; (request = input.readLine()) != null;) {
                Path dir = Path.of(new String(Base64.getDecoder().decode(request), StandardCharsets.UTF_8));
                String result = graph.validate(dir);
                System.out.println(result);
                System.out.flush();
                if (!result.startsWith("OK ")) return;
            }
        }
    }
}
