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

export interface JournalEtapeEnquete {
  etape: number;
  action: string;
  detail: string;
  statut: "ok" | "refusee" | "reformuler" | "erreur" | "termine";
  observation: string;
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
export type GraviteProbleme = "critique" | "elevee" | "moyenne" | "faible" | "indeterminee";
export type SourceTypeProbleme = "regle" | "outil" | "ia";

export interface CouvertureAnalyseQualite {
  nbFichiersAnalyses: number;
  nbLignesAnalysees: number;
  fichiersLaissesDeCote: string[];
  fichiersNonEnvoyesIa: string[];
  statutIa: "ok" | "indisponible" | "non_executee";
  nbRejeteesIa?: number;
}

export interface ProblemeCodeItem {
  id: string;
  titre: string;
  type: TypeProblemeCode;
  gravite: GraviteProbleme;
  fichier: string;
  ligneDebut?: number;
  ligneFin?: number;
  extrait?: string;
  description: string;
  explication?: string;
  correction?: string;
  verification?: string;
  verifie: boolean;
  sourceOutil: string;
  sourceType?: SourceTypeProbleme;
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

export interface PlanTestsProjetResponse {
  tests_existants: string[];
  zones_a_tester: ZoneATester[];
  suggestions_globales: string[];
  nb_fichiers_analyses: number;
}

export interface ExecutionPlanInfo {
  runner: string;
  language: string;
  command: string[];
  docker_image: string;
  description: string;
  working_subdir: string;
  missing_dependency_hint?: string | null;
}

export interface SecurityFindingInfo {
  file: string;
  line: number;
  pattern: string;
  severity: "high" | "medium" | "low";
  message: string;
}

export interface ProjectInspectionInfo {
  repo_id: string;
  project_name: string;
  languages: string[];
  frameworks: string[];
  config_files: string[];
  dependencies: Record<string, string[]>;
  test_files: string[];
  generated_test_files: string[];
  has_tests: boolean;
  execution_plan: ExecutionPlanInfo | null;
  alternative_plans: ExecutionPlanInfo[];
  security_findings: SecurityFindingInfo[];
  warnings: string[];
}

export interface DockerStatusInfo {
  installed: boolean;
  available: boolean;
  version: string | null;
  error: string | null;
}

export interface InspectTestsResponse {
  inspection: ProjectInspectionInfo;
  docker: DockerStatusInfo;
  local_runner_enabled: boolean;
}

export interface AIInterpretationInfo {
  available: boolean;
  summary: string;
  passed_explanation: string;
  failures_analysis: string;
  technical_errors: string;
  recommendations: string[];
  raw_text?: string;
  error_message?: string | null;
}

export type TestExecutionMode = "fast" | "standard" | "complete";

export interface SlowTestInfo {
  name: string;
  duration_ms: number;
  phase?: string;
}

export interface ExecutionTimingsInfo {
  inspection_ms?: number;
  execution_ms?: number;
  quality_ms?: number;
  ai_ms?: number;
  total_ms?: number;
  cache_lookup_ms?: number;
}

export interface ExecutionDetailsInfo {
  mode?: TestExecutionMode;
  selected_test_files?: string[];
  skipped_test_files?: string[];
  skipped_by_mode?: number;
  mode_limitations?: string[];
  from_cache?: boolean;
  cached_from_run_id?: string | null;
  cached_at?: string | null;
  fingerprint?: string | null;
  timings_ms?: ExecutionTimingsInfo;
  quality_summary?: {
    score_qualite?: number | null;
    nb_signaux?: number;
    nb_fichiers_analyses?: number;
    fichiers_laisses_de_cote?: number;
  } | null;
  metrics?: {
    discovered?: number | null;
    passed?: number;
    failed?: number;
    skipped?: number;
    errors?: number;
    slow_tests?: SlowTestInfo[];
  };
  progress_steps?: Array<{
    step: string;
    elapsed_ms: number;
    in_progress?: number;
  }>;
}

export interface TestRunRecord {
  id: string;
  repo_id: string;
  job_id: string | null;
  status:
    | "pending"
    | "running"
    | "passed"
    | "failed"
    | "timeout"
    | "docker_unavailable"
    | "docker_error"
    | "missing_dependency"
    | "config_error"
    | "no_tests"
    | "execution_error"
    | "interrupted";
  sandbox_mode: "docker" | "local_restricted" | "none" | null;
  runner: string | null;
  docker_image: string | null;
  command: string[];
  exit_code: number | null;
  duration_ms: number;
  discovered: number | null;
  passed: number;
  failed: number;
  skipped: number;
  errors: number;
  stdout: string;
  stderr: string;
  error_message: string | null;
  inspection: ProjectInspectionInfo | null;
  execution?: ExecutionDetailsInfo | null;
  ai_interpretation: AIInterpretationInfo | null;
  created_at: string;
  updated_at: string;
}

export interface GeneratedTestFile {
  filename: string;
  language: string;
  content: string;
}

export interface TestGenerationProposal {
  available: boolean;
  summary: string;
  files: GeneratedTestFile[];
  error?: string | null;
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

function normaliserGravite(raw?: string | null): GraviteProbleme {
  const val = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (val === "critique") return "critique";
  if (val === "elevee" || val === "haute") return "elevee";
  if (val === "moyenne") return "moyenne";
  if (val === "faible" || val === "mineure") return "faible";
  return "indeterminee";
}

function normaliserTypeProbleme(raw?: string | null): TypeProblemeCode {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "erreur") return "erreur";
  if (val === "avertissement" || val === "risque") return "avertissement";
  if (val === "suggestion" || val === "ia") return "suggestion";
  return "qualite";
}

function dedoublonnerProblemes(items: ProblemeCodeItem[]): ProblemeCodeItem[] {
  const vus = new Set<string>();
  const uniques: ProblemeCodeItem[] = [];
  for (const item of items) {
    const titreNorm = item.titre.trim().toLowerCase();
    const cle = `${item.fichier.toLowerCase()}|${item.ligneDebut ?? 0}|${item.ligneFin ?? 0}|${titreNorm}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    uniques.push(item);
  }
  return uniques;
}

export interface RapportQualiteParse {
  score: number | null;
  nbSignaux: number | null;
  cible: string | null;
  items: ProblemeCodeItem[];
  couverture: CouvertureAnalyseQualite | null;
}

// Construit le rapport à partir de `quality_report` structuré si présent, sinon parse le Markdown
export function construireRapportQualiteDepuisResult(
  result: Record<string, unknown> | null | undefined,
  reponse: string,
  sources: Source[]
): RapportQualiteParse {
  const qr = result && typeof result === "object" ? result.quality_report : null;
  if (qr && typeof qr === "object") {
    const data = qr as Record<string, unknown>;
    const rawItems = Array.isArray(data.items) ? data.items : [];
    const items: ProblemeCodeItem[] = [];

    rawItems.forEach((raw, idx) => {
      if (!raw || typeof raw !== "object") return;
      const obj = raw as Record<string, unknown>;
      const fichier = String(obj.file ?? "").replace(/\\/g, "/").trim();
      const titre = String(obj.titre ?? "").trim();
      const explication = String(obj.explication ?? obj.description ?? "").trim();
      // N'invente jamais de carte générique sans fichier, titre ni explication
      if (!fichier || !titre || !explication) return;

      const ligneDebut = Number.isFinite(Number(obj.start_line))
        ? Number(obj.start_line)
        : undefined;
      const ligneFin = Number.isFinite(Number(obj.end_line))
        ? Number(obj.end_line)
        : ligneDebut;
      const sourceTypeRaw = String(obj.source_type ?? "regle").toLowerCase();
      const sourceType: SourceTypeProbleme =
        sourceTypeRaw === "ia"
          ? "ia"
          : sourceTypeRaw === "outil"
            ? "outil"
            : "regle";
      const type = sourceType === "ia" ? "suggestion" : normaliserTypeProbleme(String(obj.categorie ?? ""));
      const extrait = String(obj.extrait ?? "").trim() || undefined;
      const correction = String(obj.correction ?? "").trim() || undefined;

      items.push({
        id: `qual-struct-${idx}-${fichier}-${ligneDebut ?? 0}`,
        titre,
        type,
        gravite: normaliserGravite(String(obj.gravite ?? "")),
        fichier,
        ligneDebut,
        ligneFin,
        extrait,
        description: String(obj.description ?? explication).trim(),
        explication,
        correction,
        verification:
          type === "avertissement" || sourceType === "ia"
            ? "Vérifie le comportement réel sur cet extrait avant d'appliquer une modification."
            : undefined,
        verifie: Boolean(obj.verifie) && sourceType !== "ia",
        sourceOutil: String(obj.source_outil ?? "analyser_qualite"),
        sourceType,
      });
    });

    const uniques = dedoublonnerProblemes(items);
    const scoreRaw = data.score;
    const score = typeof scoreRaw === "number" && Number.isFinite(scoreRaw) ? scoreRaw : null;
    const cible = typeof data.cible === "string" && data.cible.trim() ? data.cible.trim() : null;
    const nbFichiers = Number(data.nb_fichiers_analyses ?? 0);
    const nbLignes = Number(data.nb_lignes_analysees ?? 0);
    const laisses = Array.isArray(data.fichiers_laisses_de_cote)
      ? data.fichiers_laisses_de_cote.map((x) => String(x))
      : [];
    const nonEnvoyesIa = Array.isArray(data.fichiers_non_envoyes_ia)
      ? data.fichiers_non_envoyes_ia.map((x) => String(x))
      : [];
    const statutIaRaw = String(data.statut_ia ?? "non_executee");
    const statutIa: CouvertureAnalyseQualite["statutIa"] =
      statutIaRaw === "ok"
        ? "ok"
        : statutIaRaw === "indisponible"
          ? "indisponible"
          : "non_executee";

    return {
      score,
      nbSignaux: uniques.length,
      cible,
      items: uniques,
      couverture: {
        nbFichiersAnalyses: Number.isFinite(nbFichiers) ? nbFichiers : 0,
        nbLignesAnalysees: Number.isFinite(nbLignes) ? nbLignes : 0,
        fichiersLaissesDeCote: laisses,
        fichiersNonEnvoyesIa: nonEnvoyesIa,
        statutIa,
        nbRejeteesIa: Number(data.nb_rejetees_ia ?? 0) || 0,
      },
    };
  }

  return parserReponseQualite(reponse, sources);
}

// Parse la sortie Markdown de `analyser_qualite` (formats nouveau et historique) sans jamais inventer de carte générique
export function parserReponseQualite(
  reponse: string,
  _sources: Source[]
): RapportQualiteParse {
  void _sources;
  const matchScore = reponse.match(/Score(?:\s*\([^)]*\))?\s*:\s*\*\*(\d+)\/100\*\*/i);
  const score = matchScore ? Number(matchScore[1]) : null;
  const matchNb = reponse.match(/\((\d+)\s+signal/i);
  const nbSignaux = matchNb ? Number(matchNb[1]) : null;
  const matchCible = reponse.match(/Analyse de qualit[eé] de\s+`([^`]+)`/i);
  const cible = matchCible ? matchCible[1] : null;

  // Extraction optionnelle des métadonnées de couverture
  const matchCouv = reponse.match(/\*\*Couverture\s*:\*\*\s*(\d+)\s+fichier\(s\)\s+analys[eé]\(s\)\s*\((\d+)\s+ligne/i);
  const matchLaisses = reponse.match(/\*\*Fichiers laiss[eé]s de c[oô]t[eé]\s*\(\d+\)\s*:\*\*\s*(.+)/i);
  const fichiersLaisses: string[] = [];
  if (matchLaisses) {
    for (const m of matchLaisses[1].matchAll(/`([^`]+)`/g)) {
      fichiersLaisses.push(m[1]);
    }
  }
  const statutIa: CouvertureAnalyseQualite["statutIa"] =
    reponse.toLowerCase().includes("analyse ia (groq) indisponible") ||
    reponse.toLowerCase().includes("réponse ia non structurée ignorée")
      ? "indisponible"
      : reponse.includes("### Suggestions de l'IA")
        ? "ok"
        : "non_executee";

  const couverture: CouvertureAnalyseQualite | null = matchCouv
    ? {
        nbFichiersAnalyses: Number(matchCouv[1]),
        nbLignesAnalysees: Number(matchCouv[2]),
        fichiersLaissesDeCote: fichiersLaisses,
        fichiersNonEnvoyesIa: [],
        statutIa,
      }
    : null;

  const items: ProblemeCodeItem[] = [];
  const lignes = reponse.split(/\r?\n/);
  let sectionActuelle: "regles" | "ia" = "regles";

  for (let i = 0; i < lignes.length; i++) {
    const ligne = lignes[i];
    if (/^###\s+Suggestions de l'IA/i.test(ligne.trim())) {
      sectionActuelle = "ia";
      continue;
    }
    if (/^###\s+Probl[eè]mes d[eé]tect[eé]s par les r[eè]gles/i.test(ligne.trim())) {
      sectionActuelle = "regles";
      continue;
    }

    // Sous-ligne de correction attachée au dernier item parsé
    const matchCorrection = ligne.match(/^\s+-\s+\*Correction propos[eé]e\s*:\*\s*(.+)$/i);
    if (matchCorrection && items.length > 0) {
      items[items.length - 1].correction = matchCorrection[1].trim();
      continue;
    }

    // Format nouveau : `- **[gravite]** \`file:line\` — **Titre** : explication`
    // ou `- **[gravite]** \`file:line\` — description`
    const matchNouveau = ligne.match(
      /^-\s+\*\*\[([^\]]+)\]\*\*\s+`([^`]+)`\s+—\s+(.+)$/
    );
    // Format historique : `- \`file:line\` — description`
    const matchAncien = !matchNouveau
      ? ligne.match(/^-\s+`([^`]+)`\s+—\s+(.+)$/)
      : null;

    if (!matchNouveau && !matchAncien) continue;

    const graviteBrute = matchNouveau ? matchNouveau[1] : "";
    const refBrute = matchNouveau ? matchNouveau[2] : matchAncien![1];
    const corpsBrut = (matchNouveau ? matchNouveau[3] : matchAncien![2]).trim();
    const ref = parserReferenceLigne(refBrute);
    if (!ref.fichier || !corpsBrut) continue;

    const matchTitreCorps = corpsBrut.match(/^\*\*([^*]+)\*\*\s*:\s*(.+)$/);
    const descLower = corpsBrut.toLowerCase();

    let type: TypeProblemeCode = sectionActuelle === "ia" ? "suggestion" : "qualite";
    let gravite: GraviteProbleme = graviteBrute
      ? normaliserGravite(graviteBrute)
      : "indeterminee";
    let titre = matchTitreCorps ? matchTitreCorps[1].trim() : "";
    let description = matchTitreCorps ? matchTitreCorps[2].trim() : corpsBrut;
    let explication = description;
    let correction: string | undefined;
    let verification: string | undefined;

    if (sectionActuelle === "ia") {
      type = "suggestion";
      if (!titre) titre = "Piste signalée par l'IA";
      verification =
        "Proposition de l'IA : relis l'extrait concerné et teste avant toute modification.";
    } else if (!matchTitreCorps) {
      if (descLower.includes("fonction") && descLower.includes("lignes")) {
        const matchFn = corpsBrut.match(/'([^']+)'/);
        const matchLen = corpsBrut.match(/fait\s+(\d+)\s+lignes/i);
        const nomFn = matchFn ? matchFn[1] : "cette fonction";
        const nbLignes = matchLen ? ` (${matchLen[1]} lignes)` : "";
        type = "qualite";
        if (gravite === "indeterminee") gravite = "moyenne";
        titre = `Fonction volumineuse : ${nomFn}`;
        description = `La fonction ${nomFn} concentre beaucoup de logique${nbLignes}, ce qui rend sa lecture et ses modifications plus délicates.`;
        explication =
          "Une fonction trop longue cumule souvent plusieurs responsabilités sans prouver que le code est cassé.";
        correction =
          "Extrais chaque étape distincte dans une sous-fonction clairement nommée.";
      } else if (descLower.includes("répétée") || descLower.includes("repetee")) {
        const matchRep = corpsBrut.match(/r[eé]p[eé]t[eé]e\s+(\d+)\s+fois/i);
        const nbFois = matchRep ? ` (${matchRep[1]} occurrences)` : "";
        type = "qualite";
        if (gravite === "indeterminee") gravite = "moyenne";
        titre = "Logique répétée plusieurs fois";
        description = `Un même extrait de code apparaît à plusieurs endroits dans ce fichier${nbFois}.`;
        explication =
          "La duplication augmente le risque d'oubli lors d'une mise à jour future.";
        correction =
          "Regroupe le comportement répété dans une fonction réutilisable.";
      } else if (descLower.includes("fixme") || descLower.includes("hack")) {
        const estHack = descLower.includes("hack");
        type = "avertissement";
        if (gravite === "indeterminee") gravite = "moyenne";
        titre = estHack ? "Contournement temporaire (HACK)" : "Correctif en attente (FIXME)";
        description = estHack
          ? "Un commentaire signale une solution de contournement dans ce passage."
          : "Un commentaire signale un comportement à corriger ultérieurement.";
        explication =
          "Ce marqueur ne prouve pas une panne active, mais peut cacher une fragilité.";
        verification = "Relis ce passage et vérifie si le contournement est toujours nécessaire.";
      } else if (descLower.includes("todo")) {
        type = "avertissement";
        if (gravite === "indeterminee") gravite = "faible";
        titre = "Tâche restante (TODO)";
        description = "Un commentaire rappelle une tâche qui n'a pas encore été finalisée.";
        explication =
          "Vérifie qu'aucune fonctionnalité attendue ou validation importante n'a été oubliée.";
        verification = "Confirme s'il faut traiter la tâche, la planifier ou retirer le commentaire.";
      } else if (descLower.includes("caractères") || descLower.includes("caracteres")) {
        type = "qualite";
        if (gravite === "indeterminee") gravite = "faible";
        titre = "Lisibilité : ligne très longue";
        description = "Cette ligne dépasse la longueur recommandée pour une lecture confortable.";
        explication =
          "Le code fonctionne normalement, mais des lignes plus courtes facilitent les revues.";
        correction = "Découpe l'expression sur plusieurs lignes ou extrais une variable intermédiaire.";
      } else {
        // Ne crée pas de carte générique sans titre compréhensible
        continue;
      }
    } else if (
      descLower.includes("todo") ||
      descLower.includes("fixme") ||
      descLower.includes("hack")
    ) {
      type = "avertissement";
      verification = "Vérifie si ce marqueur de dette technique est toujours d'actualité.";
    }

    if (!titre || !description) continue;

    items.push({
      id: `qual-${i}-${ref.fichier}-${ref.debut ?? 0}`,
      titre,
      type,
      gravite,
      fichier: ref.fichier,
      ligneDebut: ref.debut,
      ligneFin: ref.fin,
      description,
      explication,
      correction,
      verification,
      verifie: sectionActuelle !== "ia",
      sourceOutil: sectionActuelle === "ia" ? "analyser_qualite_ia" : "analyser_qualite",
      sourceType: sectionActuelle === "ia" ? "ia" : "regle",
    });
  }

  return { score, nbSignaux, cible, items: dedoublonnerProblemes(items), couverture };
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
