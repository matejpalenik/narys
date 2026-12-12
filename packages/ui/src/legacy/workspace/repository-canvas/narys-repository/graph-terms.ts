const graphTerms: Readonly<Record<string, readonly [string, string, string]>> = {
  Entry: ['Entrée', 'Einstieg', 'Vstup'],
  Action: ['Action', 'Aktion', 'Akce'],
  Call: ['Appel', 'Aufruf', 'Volání'],
  Choice: ['Choix', 'Auswahl', 'Volba'],
  Database: ['Base de données', 'Datenbank', 'Databáze'],
  Migration: ['Migration', 'Migration', 'Migrace'],
  Schema: ['Schéma', 'Schema', 'Schéma'],
  Table: ['Table', 'Tabelle', 'Tabulka'],
  Wait: ['Attente', 'Warten', 'Čekání'],
  Return: ['Retour', 'Rückgabe', 'Návrat'],
  Exception: ['Exception', 'Ausnahme', 'Výjimka'],
  'Next phase': ['Phase suivante', 'Nächste Phase', 'Další fáze'],
  Subflow: ['Sous-flux', 'Teilablauf', 'Dílčí tok'],
  Loop: ['Boucle', 'Schleife', 'Smyčka'],
  Component: ['Composant', 'Komponente', 'Komponenta'],
  Workflow: ['Flux de travail', 'Arbeitsablauf', 'Pracovní postup'],
  Step: ['Étape', 'Schritt', 'Krok'],
  Decision: ['Décision', 'Entscheidung', 'Rozhodnutí'],
  Outcome: ['Résultat', 'Ergebnis', 'Výsledek'],
  Failure: ['Échec', 'Fehler', 'Selhání'],
  Transaction: ['Transaction', 'Transaktion', 'Transakce'],
  'Data store': ['Stockage de données', 'Datenspeicher', 'Datové úložiště'],
  Contract: ['Contrat', 'Vertrag', 'Kontrakt'],
  'Next.js client entry': [
    'Point d’entrée client Next.js',
    'Next.js-Client-Einstieg',
    'Vstup klienta Next.js',
  ],
  'Background Node.js process': [
    'Processus Node.js en arrière-plan',
    'Node.js-Hintergrundprozess',
    'Proces Node.js na pozadí',
  ],
  'Relational database': [
    'Base de données relationnelle',
    'Relationale Datenbank',
    'Relační databáze',
  ],
  'External system': ['Système externe', 'Externes System', 'Externí systém'],
  'External integration': ['Intégration externe', 'Externe Integration', 'Externí integrace'],
  'Shared module': ['Module partagé', 'Gemeinsames Modul', 'Sdílený modul'],
  'Repository tooling': ['Outils du dépôt', 'Repository-Werkzeuge', 'Nástroje repozitáře'],
  'Browser interaction': [
    'Interaction dans le navigateur',
    'Browserinteraktion',
    'Interakce v prohlížeči',
  ],
  'Form guard': ['Contrôle du formulaire', 'Formularprüfung', 'Kontrola formuláře'],
  'HTTP request': ['Requête HTTP', 'HTTP-Anfrage', 'Požadavek HTTP'],
  'Canvas and inspector': ['Carte et inspecteur', 'Karte und Inspektor', 'Mapa a inspektor'],
  'Server page': ['Page serveur', 'Serverseite', 'Serverová stránka'],
  'HTTP operation · nodejs': [
    'Opération HTTP · nodejs',
    'HTTP-Operation · nodejs',
    'Operace HTTP · nodejs',
  ],
  'Request guard': ['Contrôle de la requête', 'Anfrageprüfung', 'Kontrola požadavku'],
  'HTTP response': ['Réponse HTTP', 'HTTP-Antwort', 'Odpověď HTTP'],
  'Application operation': ['Opération de l’application', 'Anwendungsvorgang', 'Operace aplikace'],
  'Access and state check': [
    'Vérification de l’accès et de l’état',
    'Zugriffs- und Zustandsprüfung',
    'Kontrola přístupu a stavu',
  ],
  'Repository read': ['Lecture du dépôt', 'Lesen aus dem Repository', 'Čtení z repozitáře'],
  'Persistence handoff': [
    'Transmission à la couche de persistance',
    'Übergabe an die Persistenzschicht',
    'Předání vrstvě úložiště',
  ],
  'HTTP operation': ['Opération HTTP', 'HTTP-Operation', 'Operace HTTP'],
  'Query service': ['Service de requêtes', 'Abfragedienst', 'Dotazovací služba'],
  'Worker invocation': ['Appel du processus de travail', 'Worker-Aufruf', 'Spuštění workeru'],
  'Worker result': ['Résultat du processus de travail', 'Worker-Ergebnis', 'Výsledek workeru'],
  'Background handoff': [
    'Transmission en arrière-plan',
    'Hintergrundübergabe',
    'Předání na pozadí',
  ],
  'Background operation': ['Opération en arrière-plan', 'Hintergrundvorgang', 'Operace na pozadí'],
  'Durable queue': ['File d’attente persistante', 'Persistente Warteschlange', 'Trvalá fronta'],
  'Model input': ['Entrée du modèle', 'Modelleingabe', 'Vstup modelu'],
  'Evidence check': ['Vérification des sources', 'Belegprüfung', 'Kontrola dokladů'],
  Publication: ['Publication', 'Veröffentlichung', 'Publikace'],
  'History scan': ['Parcours de l’historique', 'Verlaufsprüfung', 'Procházení historie'],
  'Integration analysis': ['Analyse d’intégration', 'Integrationsanalyse', 'Analýza integrace'],
  'Webhook delivery': ['Envoi du webhook', 'Webhook-Zustellung', 'Doručení webhooku'],
  'GitHub OAuth and API': ['OAuth et API GitHub', 'GitHub OAuth und API', 'GitHub OAuth a API'],
  'TanStack AI adapter': ['Adaptateur TanStack AI', 'TanStack-AI-Adapter', 'Adaptér TanStack AI'],
  'Transaction scope': ['Périmètre de la transaction', 'Transaktionsbereich', 'Rozsah transakce'],
  'Statement effect · Insert': [
    'Effet de l’instruction · Insertion',
    'Anweisungswirkung · Einfügen',
    'Účinek příkazu · Vložení',
  ],
  'Table group': ['Groupe de tables', 'Tabellengruppe', 'Skupina tabulek'],
  Column: ['Colonne', 'Spalte', 'Sloupec'],
  'Foreign key': ['Clé étrangère', 'Fremdschlüssel', 'Cizí klíč'],
  Index: ['Index', 'Index', 'Index'],
  'Unique index': ['Index unique', 'Eindeutiger Index', 'Jedinečný index'],
  'Migration runner': ['Exécuteur de migrations', 'Migrationsausführung', 'Spouštění migrací'],
  'Migration definition': ['Définition de migration', 'Migrationsdefinition', 'Definice migrace'],
  'CI and integration checks': [
    'CI et vérifications d’intégration',
    'CI und Integrationsprüfungen',
    'CI a integrační kontroly',
  ],
  'Design and engineering records': [
    'Documents de conception et d’ingénierie',
    'Design- und Entwicklungsdokumentation',
    'Návrhová a vývojová dokumentace',
  ],
};

const relations = {
  Calls: ['Appelle', 'Ruft auf', 'Volá'],
  'Called by': ['Appelé par', 'Aufgerufen von', 'Voláno z'],
  Schedules: ['Planifie', 'Plant', 'Plánuje'],
  'Scheduled by': ['Planifié par', 'Geplant von', 'Naplánováno z'],
  Implements: ['Met en œuvre', 'Implementiert', 'Implementuje'],
  'Implemented by': ['Mis en œuvre par', 'Implementiert von', 'Implementováno v'],
  Writes: ['Écrit', 'Schreibt', 'Zapisuje'],
  'Written by': ['Écrit par', 'Geschrieben von', 'Zapsáno z'],
  Creates: ['Crée', 'Erstellt', 'Vytváří'],
  'Created by': ['Créé par', 'Erstellt von', 'Vytvořeno v'],
  Renders: ['Affiche', 'Rendert', 'Vykresluje'],
  'Rendered by': ['Affiché par', 'Gerendert von', 'Vykresleno v'],
  Uses: ['Utilise', 'Verwendet', 'Používá'],
  'Used by': ['Utilisé par', 'Verwendet von', 'Používáno v'],
  Reads: ['Lit', 'Liest', 'Čte'],
  'Read by': ['Lu par', 'Gelesen von', 'Čteno z'],
  Verifies: ['Vérifie', 'Prüft', 'Ověřuje'],
  'Verified by': ['Vérifié par', 'Geprüft von', 'Ověřeno v'],
  Alters: ['Modifie', 'Ändert', 'Mění'],
  'Altered by': ['Modifié par', 'Geändert von', 'Změněno v'],
  'Leases from': ['Obtient un bail de', 'Bezieht eine Lease von', 'Získává pronájem od'],
  'Supplies a lease to': [
    'Accorde un bail à',
    'Stellt eine Lease bereit für',
    'Poskytuje pronájem pro',
  ],
} as const;

const terms = new Map(Object.entries({ ...graphTerms, ...relations }));

class GraphTerms {
  private constructor() {}

  public static localize(this: void, label: string, locale: string): string {
    const language = locale === 'fr' ? 0 : locale === 'de' ? 1 : locale === 'cs' ? 2 : undefined;
    if (language === undefined) return label;
    const exact = terms.get(label);
    if (exact) return exact[language];
    if (label.includes(' / '))
      return label
        .split(' / ')
        .map((term) => terms.get(term)?.[language] ?? term)
        .join(' / ');
    for (const [prefix, variants] of Object.entries(relations)) {
      if (label.startsWith(prefix + ' '))
        return variants[language] + ' ' + label.slice(prefix.length + 1);
    }
    return label;
  }
}

export const localizeGraphTerm = GraphTerms.localize;
