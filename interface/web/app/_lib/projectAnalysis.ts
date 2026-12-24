// Utilitaires et types partagés pour l'espace « Résultats du projet » (6 onglets)

export interface Source {
  file: string;
  start_line: number;
  end_line: number;
  outil?: string;
  erreur?: boolean;
}

export interface TreeResponse {
  repo_id: string;
  files: string[];
  nb_chunks: number;
}

export type OngletId =
  | "overview"
  | "explorer"
  | "analysis"
  | "impact"
  | "tests"
  | "assistant";

export interface ConsistencyInfo {
  ok: boolean;
  files_exist: boolean;
  tree_exist: boolean;
  index_dir_exist: boolean;
  warnings: string[];
}

export interface DepotInfo {
  repo_id: string;
  nom: string;
  nb_fichiers: number;
  nb_chunks?: number;
  taille_zip?: number;
  date: string;
  updated_at?: string;
  index_status?: string;
  index_error?: string | null;
  has_zip_archive?: boolean;
  consistency?: ConsistencyInfo;
  nb_conversations?: number;
  nb_analyses?: number;
  nb_active_jobs?: number;
}

export interface PersistedAnalysis {
  id: string;
  repo_id: string;
  analysis_type: "overview_summary" | "quality" | "error" | "impact" | "tests" | "tests_run";
  target: string | null;
  question: string | null;
  response_text: string;
  sources: Source[];
  result: Record<string, unknown> | null;
  job_id: string | null;
  status: "pending" | "running" | "completed" | "failed" | "interrupted";
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface TestRunResult {
  commande: string;
  statut: "reussi" | "echoue" | "non_supporte";
  sortie: string;
  nb_reussis: number;
  nb_echoues: number;
  duree_ms: number;
}

export interface PersistedJob {
  id: string;
  repo_id: string;
  job_type: string;
  status: "pending" | "running" | "completed" | "failed" | "interrupted";
  progress_step: string | null;
  payload: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepoStateResponse {
  project: DepotInfo;
  tree: TreeResponse | null;
  conversations: Array<{
    id: string;
    repo_id: string;
    titre: string;
    question: string;
    reponse: string;
    sources: Source[];
    outil: string | null;
    status: string;
    statut: StatutTraitement;
    erreur?: string | null;
    job_id?: string | null;
    date: string;
  }>;
  analyses: PersistedAnalysis[];
  active_jobs: PersistedJob[];
}

export type StatutTraitement = "reussi" | "en_cours" | "echoue";

export interface MessageConversation {
  id: string;
  titre?: string;
  question: string;
  reponse: string;
  sources: Source[];
  outil: string | null;
  date: string;
  statut?: StatutTraitement;
  status?: string;
  job_id?: string | null;
  erreur?: string | null;
}

export interface LangageStat {
  nom: string;
  extensions: string[];
  count: number;
  pourcentage: number;
  couleur: string;
}

export interface FrameworkDetecte {
  nom: string;
  version?: string;
  source: string;
  categorie: "Framework" | "Bibliothèque" | "Outil / Build" | "Tests";
}

export interface ArbreNoeud {
  nom: string;
  chemin: string;
  type: "dossier" | "fichier";
  enfants?: ArbreNoeud[];
  excluRecherche?: boolean;
}

export type TypeProblemeCode = "erreur" | "qualite" | "avertissement" | "suggestion";
export type GraviteProbleme = "critique" | "elevee" | "moyenne" | "faible";

export interface ProblemeCodeItem {
  id: string;
  titre: string;
  type: TypeProblemeCode;
  gravite: GraviteProbleme;
  fichier: string;
  ligneDebut?: number;
  ligneFin?: number;
  description: string;
  explication?: string;
  correction?: string;
  verifie: boolean;
  sourceOutil: string;
}

export interface ImpactDependance {
  file: string;
  start_line: number;
  end_line: number;
  raison: string;
  fonctions?: string[];
  risque: GraviteProbleme;
}

export interface ResultatImpactParse {
  fichierCible: string;
  dependances: ImpactDependance[];
  nbImpactes: number;
  texteBrut: string;
  sources: Source[];
}

export type StatutTestItem = "suggere" | "en_attente" | "reussi" | "echoue";

export interface TestScenarioItem {
  id: string;
  description: string;
  typeCas: "nominal" | "echec" | "validation" | "general";
  statut: StatutTestItem;
  fichierCible: string;
}

export interface ZoneATester {
  file: string;
  start_line: number;
  end_line: number;
  raison: string;
}

export interface ResultatTestsParse {
  fichierCible: string;
  testsExistants: string[];
  zones: ZoneATester[];
  scenarios: TestScenarioItem[];
  texteBrut: string;
  sources: Source[];
  nbFichiersAnalyses?: number;
}

// Règles d'exclusion réelles copiées depuis agent/tools/search.py
export const SEARCH_IGNORE_FILES = new Set([
  ".gitignore",
  ".env.example",
  ".gitattributes",
  ".editorconfig",
  "README.md",
  "composer.json",
  "composer.lock",
  "package.json",
  "public/index.php",
  "public/robots.txt",
  "public/.htaccess",
]);

export const SEARCH_IGNORE_PREFIXES = ["storage/", "config/", "bootstrap/"];

export function estExcluDeLaRecherche(chemin: string): boolean {
  const norm = chemin.replace(/\\/g, "/").replace(/^\.\//, "");
  if (SEARCH_IGNORE_FILES.has(norm)) return true;
  return SEARCH_IGNORE_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

// Formate une taille en octets de façon lisible (fr-FR)
export function formaterTailleOctets(octets?: number): string {
  if (typeof octets !== "number" || !Number.isFinite(octets) || octets < 0) {
    return "Non fournie par l'API";
  }
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) {
    return `${(octets / 1024).toFixed(1).replace(".", ",")} Ko`;
  }
  return `${(octets / (1024 * 1024)).toFixed(2).replace(".", ",")} Mo`;
}

// Détection des langages à partir des extensions réellement présentes dans /tree
const EXTENSION_LANGAGES: Array<{
  nom: string;
  match: (relLower: string) => boolean;
  extLabel: string;
  couleur: string;
}> = [
  {
    nom: "Blade / Laravel",
    match: (f) => f.endsWith(".blade.php"),
    extLabel: ".blade.php",
    couleur: "bg-orange-400",
  },
  {
    nom: "PHP",
    match: (f) => f.endsWith(".php") && !f.endsWith(".blade.php"),
    extLabel: ".php",
    couleur: "bg-violet-400",
  },
  {
    nom: "TypeScript",
    match: (f) => f.endsWith(".ts") || f.endsWith(".tsx"),
    extLabel: ".ts/.tsx",
    couleur: "bg-blue-400",
  },
  {
    nom: "JavaScript",
    match: (f) => f.endsWith(".js") || f.endsWith(".jsx") || f.endsWith(".mjs") || f.endsWith(".cjs"),
    extLabel: ".js/.jsx",
    couleur: "bg-amber-300",
  },
  {
    nom: "Python",
    match: (f) => f.endsWith(".py"),
    extLabel: ".py",
    couleur: "bg-cyan-400",
  },
  {
    nom: "CSS / SCSS",
    match: (f) => f.endsWith(".css") || f.endsWith(".scss") || f.endsWith(".sass"),
    extLabel: ".css",
    couleur: "bg-emerald-400",
  },
  {
    nom: "HTML",
    match: (f) => f.endsWith(".html") || f.endsWith(".htm"),
    extLabel: ".html",
    couleur: "bg-orange-400",
  },
  {
    nom: "JSON",
    match: (f) => f.endsWith(".json"),
    extLabel: ".json",
    couleur: "bg-slate-400",
  },
  {
    nom: "YAML / Config",
    match: (f) => f.endsWith(".yml") || f.endsWith(".yaml") || f.endsWith(".xml") || f.endsWith(".ini"),
    extLabel: ".yml/.xml",
    couleur: "bg-slate-400",
  },
  {
    nom: "SQL",
    match: (f) => f.endsWith(".sql"),
    extLabel: ".sql",
    couleur: "bg-cyan-300",
  },
  {
    nom: "Markdown",
    match: (f) => f.endsWith(".md"),
    extLabel: ".md",
    couleur: "bg-slate-400",
  },
];

export function calculerLangages(files: string[]): LangageStat[] {
  if (files.length === 0) return [];
  const comptes = new Map<string, { ext: string; couleur: string; count: number }>();

  for (const raw of files) {
    const lower = raw.toLowerCase();
    const trouve = EXTENSION_LANGAGES.find((l) => l.match(lower));
    const nom = trouve?.nom ?? "Autres";
    const ext = trouve?.extLabel ?? "autres";
    const couleur = trouve?.couleur ?? "bg-slate-500";
    const existant = comptes.get(nom);
    if (existant) {
      existant.count += 1;
    } else {
      comptes.set(nom, { ext, couleur, count: 1 });
    }
  }

  return Array.from(comptes.entries())
    .map(([nom, val]) => ({
      nom,
      extensions: [val.ext],
      count: val.count,
      pourcentage: Math.round((val.count / files.length) * 100),
      couleur: val.couleur,
    }))
    .sort((a, b) => b.count - a.count);
}

// Compte les dossiers uniques présents dans la liste plate des fichiers
export function compterDossiers(files: string[]): number {
  const dossiers = new Set<string>();
  for (const file of files) {
    const parts = file.replace(/\\/g, "/").split("/");
    let cumul = "";
    for (let i = 0; i < parts.length - 1; i++) {
      cumul = cumul ? `${cumul}/${parts[i]}` : parts[i];
      dossiers.add(cumul);
    }
  }
  return dossiers.size;
}

// Détection réelle des frameworks/bibliothèques à partir des fichiers manifestes lus via /file
const CATALOGUE_DEPS: Array<{
  cle: string;
  nom: string;
  categorie: FrameworkDetecte["categorie"];
}> = [
  { cle: "laravel/framework", nom: "Laravel", categorie: "Framework" },
  { cle: "laravel/sanctum", nom: "Laravel Sanctum", categorie: "Bibliothèque" },
  { cle: "laravel/tinker", nom: "Laravel Tinker", categorie: "Outil / Build" },
  { cle: "phpunit/phpunit", nom: "PHPUnit", categorie: "Tests" },
  { cle: "pestphp/pest", nom: "Pest", categorie: "Tests" },
  { cle: "symfony/console", nom: "Symfony Console", categorie: "Bibliothèque" },
  { cle: "next", nom: "Next.js", categorie: "Framework" },
  { cle: "react", nom: "React", categorie: "Bibliothèque" },
  { cle: "vue", nom: "Vue.js", categorie: "Framework" },
  { cle: "tailwindcss", nom: "Tailwind CSS", categorie: "Framework" },
  { cle: "vite", nom: "Vite", categorie: "Outil / Build" },
  { cle: "axios", nom: "Axios", categorie: "Bibliothèque" },
  { cle: "typescript", nom: "TypeScript", categorie: "Outil / Build" },
  { cle: "jest", nom: "Jest", categorie: "Tests" },
  { cle: "vitest", nom: "Vitest", categorie: "Tests" },
  { cle: "eslint", nom: "ESLint", categorie: "Outil / Build" },
  { cle: "fastapi", nom: "FastAPI", categorie: "Framework" },
  { cle: "django", nom: "Django", categorie: "Framework" },
  { cle: "flask", nom: "Flask", categorie: "Framework" },
  { cle: "pydantic", nom: "Pydantic", categorie: "Bibliothèque" },
  { cle: "pytest", nom: "Pytest", categorie: "Tests" },
  { cle: "chromadb", nom: "ChromaDB", categorie: "Bibliothèque" },
  { cle: "sentence-transformers", nom: "Sentence Transformers", categorie: "Bibliothèque" },
  { cle: "uvicorn", nom: "Uvicorn", categorie: "Outil / Build" },
];

export function detecterFrameworksDansManifestes(
  manifestes: Record<string, string>
): FrameworkDetecte[] {
  const resultats: FrameworkDetecte[] = [];
  const vus = new Set<string>();

  const ajouter = (item: FrameworkDetecte) => {
    const k = item.nom.toLowerCase();
    if (vus.has(k)) return;
    vus.add(k);
    resultats.push(item);
  };

  for (const [chemin, contenu] of Object.entries(manifestes)) {
    const lower = chemin.toLowerCase();
    if (lower.endsWith("composer.json") || lower.endsWith("package.json")) {
      try {
        const json = JSON.parse(contenu) as Record<string, unknown>;
        const sections = [
          json.require,
          json["require-dev"],
          json.dependencies,
          json.devDependencies,
        ];
        const deps: Record<string, string> = {};
        for (const sec of sections) {
          if (sec && typeof sec === "object") {
            for (const [k, v] of Object.entries(sec as Record<string, unknown>)) {
              deps[k.toLowerCase()] = typeof v === "string" ? v : "";
            }
          }
        }
        for (const ref of CATALOGUE_DEPS) {
          if (ref.cle in deps) {
            ajouter({
              nom: ref.nom,
              version: deps[ref.cle] || undefined,
              source: chemin,
              categorie: ref.categorie,
            });
          }
        }
      } catch {
        // Manifeste JSON invalide ignoré
      }
    } else if (lower.endsWith("requirements.txt") || lower.endsWith("pyproject.toml")) {
      const textLower = contenu.toLowerCase();
      for (const ref of CATALOGUE_DEPS) {
        if (ref.cle.includes("/")) continue;
        const regex = new RegExp(`^\\s*${ref.cle}(?:\\s*[=<>!~]+\\s*([A-Za-z0-9._-]+))?`, "mi");
        const match = textLower.match(regex);
        if (match) {
          ajouter({
            nom: ref.nom,
            version: match[1] || undefined,
            source: chemin,
            categorie: ref.categorie,
          });
        }
      }
    }
  }

  return resultats;
}

// Construit une arborescence hiérarchique triée (dossiers puis fichiers)
export function construireArbre(files: string[]): ArbreNoeud[] {
  const racine: ArbreNoeud[] = [];

  const obtenirOuCreerDossier = (
    liste: ArbreNoeud[],
    nom: string,
    chemin: string
  ): ArbreNoeud => {
    let existant = liste.find((n) => n.type === "dossier" && n.nom === nom);
    if (!existant) {
      existant = { nom, chemin, type: "dossier", enfants: [] };
      liste.push(existant);
    }
    return existant;
  };

  for (const rel of files) {
    const norm = rel.replace(/\\/g, "/");
    const parts = norm.split("/").filter(Boolean);
    if (parts.length === 0) continue;

    let courant = racine;
    let cheminCumule = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      cheminCumule = cheminCumule ? `${cheminCumule}/${part}` : part;
      const estDernier = i === parts.length - 1;
      if (estDernier) {
        courant.push({
          nom: part,
          chemin: norm,
          type: "fichier",
          excluRecherche: estExcluDeLaRecherche(norm),
        });
      } else {
        const dossier = obtenirOuCreerDossier(courant, part, cheminCumule);
        courant = dossier.enfants ?? [];
        dossier.enfants = courant;
      }
    }
  }

  const trier = (noeuds: ArbreNoeud[]) => {
    noeuds.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dossier" ? -1 : 1;
      return a.nom.localeCompare(b.nom, "fr");
    });
    for (const n of noeuds) {
      if (n.enfants) trier(n.enfants);
    }
  };
  trier(racine);

  return racine;
}

// Parse la référence `fichier:debut` ou `fichier:debut-fin`
function parserReferenceLigne(ref: string): {
  fichier: string;
  debut?: number;
  fin?: number;
} {
  const propre = ref.replace(/`/g, "").trim();
  const match = propre.match(/^(.+?):(\d+)(?:-(\d+))?$/);
  if (!match) {
    return { fichier: propre };
  }
  const debut = Number(match[2]);
  const fin = match[3] ? Number(match[3]) : debut;
  return {
    fichier: match[1],
    debut: Number.isFinite(debut) ? debut : undefined,
    fin: Number.isFinite(fin) ? fin : undefined,
  };
}

// Parse la sortie Markdown réelle de `analyser_qualite` dans orchestrator.py
export function parserReponseQualite(
  reponse: string,
  sources: Source[]
): { score: number | null; nbSignaux: number | null; cible: string; items: ProblemeCodeItem[] } {
  const matchScore = reponse.match(/Score\s*:\s*\*\*(\d+)\/100\*\*/i);
  const score = matchScore ? Number(matchScore[1]) : null;
  const matchNb = reponse.match(/\((\d+)\s+signal/i);
  const nbSignaux = matchNb ? Number(matchNb[1]) : null;
  const matchCible = reponse.match(/Analyse de qualit[eé] de\s+`([^`]+)`/i);
  const cible = matchCible ? matchCible[1] : "dépôt";

  const items: ProblemeCodeItem[] = [];
  const lignes = reponse.split(/\r?\n/);

  for (let i = 0; i < lignes.length; i++) {
    const matchPuces = lignes[i].match(/^-\s+`([^`]+)`\s+—\s+(.+)$/);
    if (!matchPuces) continue;
    const ref = parserReferenceLigne(matchPuces[1]);
    const desc = matchPuces[2].trim();
    const descLower = desc.toLowerCase();

    let type: TypeProblemeCode = "qualite";
    let gravite: GraviteProbleme = "faible";
    let titre = "Signal de qualité";
    let correction: string | undefined;

    if (descLower.includes("fonction") && descLower.includes("lignes")) {
      type = "qualite";
      gravite = "elevee";
      titre = "Fonction trop longue";
      correction = "Découper cette fonction en sous-fonctions plus courtes et lisibles.";
    } else if (descLower.includes("répétée") || descLower.includes("repetee")) {
      type = "qualite";
      gravite = "moyenne";
      titre = "Code dupliqué (ligne répétée)";
      correction = "Extraire le bloc répété dans une fonction ou une constante partagée.";
    } else if (descLower.includes("fixme") || descLower.includes("hack")) {
      type = "avertissement";
      gravite = "moyenne";
      titre = "Marqueur de dette (FIXME/HACK)";
      correction = "Traiter le point signalé dans le commentaire avant la mise en production.";
    } else if (descLower.includes("todo")) {
      type = "suggestion";
      gravite = "faible";
      titre = "Commentaire TODO à planifier";
      correction = "Vérifier si la tâche restante doit être réalisée ou retirée.";
    } else if (descLower.includes("caractères") || descLower.includes("caracteres")) {
      type = "suggestion";
      gravite = "faible";
      titre = "Ligne dépassant 120 caractères";
      correction = "Retourner à la ligne pour améliorer la lisibilité.";
    }

    items.push({
      id: `qual-${i}-${ref.fichier}-${ref.debut ?? 0}`,
      titre,
      type,
      gravite,
      fichier: ref.fichier,
      ligneDebut: ref.debut,
      ligneFin: ref.fin,
      description: desc,
      explication:
        "Signal détecté par analyse statique heuristique (agent/tools/quality.py) — à confirmer selon le contexte du projet.",
      correction,
      verifie: false,
      sourceOutil: "analyser_qualite",
    });
  }

  // Fallback si la réponse n'a pas de puces mais a des sources
  if (items.length === 0 && sources.length > 0 && !reponse.toLowerCase().includes("aucun signal")) {
    sources.forEach((s, idx) => {
      items.push({
        id: `qual-src-${idx}`,
        titre: "Point signalé par l'analyse",
        type: "qualite",
        gravite: "moyenne",
        fichier: s.file,
        ligneDebut: s.start_line,
        ligneFin: s.end_line,
        description: "Référence retournée par analyser_qualite.",
        verifie: false,
        sourceOutil: "analyser_qualite",
      });
    });
  }

  return { score, nbSignaux, cible, items };
}

// Parse la sortie Markdown réelle de `analyser_impact`
export function parserReponseImpact(
  reponse: string,
  sources: Source[],
  cibleFallback: string
): ResultatImpactParse {
  const matchCible = reponse.match(/Analyse d'impact de\s+`([^`]+)`/i);
  const fichierCible = matchCible ? matchCible[1] : cibleFallback;
  const dependances: ImpactDependance[] = [];

  for (const ligne of reponse.split(/\r?\n/)) {
    const match = ligne.match(/^-\s+`([^`]+)`\s+—\s+(.+)$/);
    if (!match) continue;
    const ref = parserReferenceLigne(match[1]);
    const raison = match[2].trim();

    // Extrait les fonctions citées entre guillemets dans la raison (ex: appelle la fonction 'foo()')
    const fonctions: string[] = [];
    for (const fnMatch of raison.matchAll(/fonction\s+'([^']+)'/gi)) {
      if (!fonctions.includes(fnMatch[1])) fonctions.push(fnMatch[1]);
    }

    const rLower = raison.toLowerCase();
    const risque: GraviteProbleme =
      rLower.includes("import/use") || rLower.includes("require/include")
        ? "elevee"
        : rLower.includes("classe") || rLower.includes("fonction")
          ? "moyenne"
          : "faible";

    dependances.push({
      file: ref.fichier,
      start_line: ref.debut ?? 1,
      end_line: ref.fin ?? ref.debut ?? 1,
      raison,
      fonctions: fonctions.length > 0 ? fonctions : undefined,
      risque,
    });
  }

  return {
    fichierCible,
    dependances,
    nbImpactes: dependances.length,
    texteBrut: reponse,
    sources,
  };
}

// Parse la sortie Markdown réelle de `suggerer_tests`
export function parserReponseTests(
  reponse: string,
  sources: Source[],
  cibleFallback: string
): ResultatTestsParse {
  const matchCible = reponse.match(/Plan de tests sugg[eé]r[eé] pour\s+`([^`]+)`/i);
  const fichierCible = matchCible ? matchCible[1] : cibleFallback;

  const testsExistants: string[] = [];
  const zones: ZoneATester[] = [];
  const scenarios: TestScenarioItem[] = [];

  let section: "none" | "zones" | "suggestions" = "none";

  for (const ligne of reponse.split(/\r?\n/)) {
    const trim = ligne.trim();
    if (!trim) continue;

    if (trim.startsWith("**Tests existants détectés")) {
      section = "none";
      for (const m of trim.matchAll(/`([^`]+)`/g)) {
        testsExistants.push(m[1]);
      }
      continue;
    }
    if (trim.startsWith("**Zones à tester")) {
      section = "zones";
      continue;
    }
    if (trim.startsWith("**Suggestions")) {
      section = "suggestions";
      continue;
    }

    if (section === "zones") {
      const m = trim.match(/^-\s+`([^`]+)`\s+—\s+(.+)$/);
      if (m) {
        const ref = parserReferenceLigne(m[1]);
        zones.push({
          file: ref.fichier,
          start_line: ref.debut ?? 1,
          end_line: ref.fin ?? ref.debut ?? 1,
          raison: m[2].trim(),
        });
      }
    } else if (section === "suggestions") {
      const m = trim.match(/^-\s+(.+)$/);
      if (m) {
        const desc = m[1].trim();
        const lower = desc.toLowerCase();
        const typeCas: TestScenarioItem["typeCas"] =
          lower.includes("invalide") ||
          lower.includes("introuvable") ||
          lower.includes("inexistante") ||
          lower.includes("erreur") ||
          lower.includes("404") ||
          lower.includes("rejet")
            ? "echec"
            : lower.includes("validation")
              ? "validation"
              : lower.includes("valide") || lower.includes("nominal")
                ? "nominal"
                : "general";

        scenarios.push({
          id: `tst-${scenarios.length}-${fichierCible}`,
          description: desc,
          typeCas,
          statut: "suggere",
          fichierCible,
        });
      }
    }
  }

  return {
    fichierCible,
    testsExistants,
    zones,
    scenarios,
    texteBrut: reponse,
    sources,
  };
}

// Convertit une réponse JSON structurée de POST /repo/{repo_id}/tests/suggest en ResultatTestsParse
export function construireResultatTestsDepuisApi(
  result: Record<string, unknown>,
  sources: Source[],
  cibleFallback = ""
): ResultatTestsParse {
  const fichierCible =
    typeof result.fichier_cible === "string" && result.fichier_cible
      ? result.fichier_cible
      : cibleFallback;

  const testsExistants = Array.isArray(result.tests_existants)
    ? result.tests_existants.map((t) => String(t))
    : [];

  const zones: ZoneATester[] = Array.isArray(result.zones_a_tester)
    ? result.zones_a_tester
        .filter((z): z is Record<string, unknown> => Boolean(z && typeof z === "object"))
        .map((z) => ({
          file: String(z.file ?? ""),
          start_line: Number(z.start_line ?? 1),
          end_line: Number(z.end_line ?? z.start_line ?? 1),
          raison: String(z.raison ?? ""),
        }))
        .filter((z) => Boolean(z.file))
    : [];

  const suggestionsBrutes = Array.isArray(result.suggestions_globales)
    ? result.suggestions_globales
    : Array.isArray(result.suggestions)
      ? result.suggestions
      : [];

  const scenarios: TestScenarioItem[] = suggestionsBrutes.map((item, idx) => {
    const desc = String(item);
    const lower = desc.toLowerCase();
    const typeCas: TestScenarioItem["typeCas"] =
      lower.includes("invalide") ||
      lower.includes("introuvable") ||
      lower.includes("inexistante") ||
      lower.includes("erreur") ||
      lower.includes("404") ||
      lower.includes("rejet")
        ? "echec"
        : lower.includes("validation")
          ? "validation"
          : lower.includes("valide") || lower.includes("nominal")
            ? "nominal"
            : "general";

    return {
      id: `tst-api-${idx}-${fichierCible || "projet"}`,
      description: desc,
      typeCas,
      statut: "suggere",
      fichierCible,
    };
  });

  const nbFichiersAnalyses =
    typeof result.nb_fichiers_analyses === "number"
      ? result.nb_fichiers_analyses
      : undefined;

  return {
    fichierCible,
    testsExistants,
    zones,
    scenarios,
    texteBrut: "",
    sources,
    nbFichiersAnalyses,
  };
}
