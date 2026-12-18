/**
 * Repository hygiene gates for the frontend:
 * 1. Every named export in `src/` (outside generated/entry/locale files) must be imported by at
 *    least one other file in `src/` or `tests/`.
 * 2. Every leaf translation key in `src/i18n/locales/he.ts` must be referenced in `src/`.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import he from "../src/i18n/locales/he";

const FRONTEND_ROOT = path.resolve(import.meta.dirname, "..");
const SRC_DIR = path.join(FRONTEND_ROOT, "src");
const TESTS_DIR = path.join(FRONTEND_ROOT, "tests");
const PLURAL_SUFFIX = /_(?:zero|one|two|many|other)$/;

/** Files whose exports are entry points, generated bindings, or locale bundles. */
const EXPORT_CHECK_EXCLUDED = new Set([
  path.join(SRC_DIR, "api/schema.d.ts"),
  path.join(SRC_DIR, "api/generated.ts"),
  path.join(SRC_DIR, "main.tsx"),
  path.join(SRC_DIR, "i18n/index.ts"),
]);

/**
 * Dynamic i18n key prefixes built with template literals in `src/`.
 * Each entry is verified to still exist as a template literal head in `src/`.
 */
const DYNAMIC_LOCALE_PREFIXES: readonly string[] = [
  // Side navigation labels: `nav.sections.${section}`
  "nav.sections.",
  // Error messages by ApiErrorKind and Pydantic validation error type
  "errors.",
  "validation.",
  // Task kinds and statuses: `tasks.kinds.${k}`, `tasks.statuses.${s}`
  "tasks.kinds.",
  "tasks.statuses.",
  // Material kinds and dropzone titles: `materials.kinds.${k}`, `materials.dropTitle.${k}`
  "materials.kinds.",
  "materials.dropTitle.",
  // Transcript speaker roles: `lectures.speakers.${role}`
  "lectures.speakers.",
  // Status page states and timeline steps: `status.state.${state}`, `status.step.${step.kind}`
  "status.state.",
  "status.step.",
  // Lecture radar signal kinds: `lectureAnalysis.signals.${hit.signal_kind}`
  "lectureAnalysis.signals.",
  // Job progress request modes: `jobs.progress.request.${step.mode}`
  "jobs.progress.request.",
  // AI modes, calendar day markers and weekday names: `aiMode.modes.${mode}`,
  // `calendar.markers.${marker}`, `calendar.weekdays.${key}`
  "aiMode.modes.",
  "calendar.markers.",
  "calendar.weekdays.",
  // Practice grading errors, answer types and final input hints
  "practice.gradingError.",
  "practice.types.",
  "practice.finalHint.",
  // Exam terms, template statuses, validation issues, stimulus kinds, final formats, solvers, warnings
  "exams.terms.",
  "exams.status.",
  "exams.issues.",
  "exams.stimulusKinds.",
  "exams.finalFormats.",
  "exams.solvers.",
  "exams.mock.runner.warnings.",
  // Radar signal kinds and practice question sources: `exams.radar.signals.${k}`, `practice.sources.${s}`
  "exams.radar.signals.",
  "practice.sources.",
];

/**
 * Recursively collect `.ts` and `.tsx` files under a directory.
 *
 * @param dir Root directory to walk.
 * @returns Absolute file paths in sorted order.
 */
function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) out.push(full);
  }
  return out.sort();
}

/**
 * Parse a TypeScript or TSX file into an AST.
 *
 * @param filePath Absolute file path.
 * @returns The parsed source file.
 */
function parseFile(filePath: string): ts.SourceFile {
  const content = fs.readFileSync(filePath, "utf8");
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
}

/**
 * Check whether a declaration node has an `export` modifier (excluding `export default`).
 *
 * @param node AST node.
 * @returns True for a named export modifier.
 */
function hasNamedExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node) ?? [];
  const isExport = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const isDefault = mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
  return isExport && !isDefault;
}

/**
 * Collect every named symbol exported by a source file.
 *
 * @param sf Parsed source file.
 * @returns Exported symbol names.
 */
function collectExports(sf: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const stmt of sf.statements) {
    if (hasNamedExportModifier(stmt)) {
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) names.push(decl.name.text);
        }
      } else if (
        (ts.isFunctionDeclaration(stmt) ||
          ts.isClassDeclaration(stmt) ||
          ts.isInterfaceDeclaration(stmt) ||
          ts.isTypeAliasDeclaration(stmt) ||
          ts.isEnumDeclaration(stmt)) &&
        stmt.name
      ) {
        names.push(stmt.name.text);
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      for (const spec of stmt.exportClause.elements) {
        names.push(spec.name.text);
      }
    }
  }
  return names;
}

/**
 * Resolve a relative import specifier to an existing `.ts`/`.tsx` file path.
 *
 * @param fromFile Absolute path of the importing file.
 * @param specifier Module specifier string.
 * @returns Resolved file path, or null for non-relative or missing targets.
 */
function resolveRelativeImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/**
 * Collect every named import or re-export target referenced by a file.
 *
 * @param filePath Absolute path of the importing file.
 * @param sf Parsed source file.
 * @param used Map from resolved target file to set of imported symbol names (`*` for namespace).
 */
function collectImports(filePath: string, sf: ts.SourceFile, used: Map<string, Set<string>>): void {
  const mark = (target: string, symbol: string) => {
    if (target === filePath) return;
    const set = used.get(target) ?? new Set<string>();
    set.add(symbol);
    used.set(target, set);
  };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const target = resolveRelativeImport(filePath, stmt.moduleSpecifier.text);
      if (!target || !stmt.importClause?.namedBindings) continue;
      const bindings = stmt.importClause.namedBindings;
      if (ts.isNamedImports(bindings)) {
        for (const spec of bindings.elements) {
          mark(target, (spec.propertyName ?? spec.name).text);
        }
      } else if (ts.isNamespaceImport(bindings)) {
        mark(target, "*");
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const target = resolveRelativeImport(filePath, stmt.moduleSpecifier.text);
      if (!target) continue;
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const spec of stmt.exportClause.elements) {
          mark(target, (spec.propertyName ?? spec.name).text);
        }
      } else {
        mark(target, "*");
      }
    }
  }
}

/**
 * Flatten a nested locale resource object into normalized dot-separated leaf keys.
 *
 * @param node Current object branch.
 * @param prefix Dot-separated prefix accumulated so far.
 * @param out Set receiving normalized keys.
 */
function flattenLocaleKeys(node: Record<string, unknown>, prefix: string, out: Set<string>): void {
  for (const [key, value] of Object.entries(node)) {
    const normalized = key.replace(PLURAL_SUFFIX, "");
    const full = prefix ? `${prefix}.${normalized}` : normalized;
    if (typeof value === "string") {
      out.add(full);
    } else if (value && typeof value === "object") {
      flattenLocaleKeys(value as Record<string, unknown>, full, out);
    }
  }
}

/**
 * Collect string literals and template-literal head prefixes from a source file.
 *
 * @param sf Parsed source file.
 * @param literals Set receiving string literal values.
 * @param prefixes Set receiving template-literal head strings.
 */
function collectStringRefs(sf: ts.SourceFile, literals: Set<string>, prefixes: Set<string>): void {
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      literals.add(node.text);
    } else if (ts.isTemplateExpression(node)) {
      prefixes.add(node.head.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

describe("Frontend hygiene gates", () => {
  it("has no unused exports in src/", () => {
    const srcFiles = walkTsFiles(SRC_DIR);
    const testFiles = walkTsFiles(TESTS_DIR);
    const allFiles = [...srcFiles, ...testFiles];
    const parsed = new Map(allFiles.map((file) => [file, parseFile(file)]));

    const used = new Map<string, Set<string>>();
    for (const [file, sf] of parsed) {
      collectImports(file, sf, used);
    }

    const localesDir = path.join(SRC_DIR, "i18n/locales") + path.sep;
    const unused: string[] = [];
    for (const file of srcFiles) {
      if (EXPORT_CHECK_EXCLUDED.has(file) || file.startsWith(localesDir)) continue;
      const sf = parsed.get(file);
      if (!sf) continue;
      const refs = used.get(file);
      for (const name of collectExports(sf)) {
        if (!refs?.has(name) && !refs?.has("*")) {
          unused.push(`${path.relative(FRONTEND_ROOT, file)}: ${name}`);
        }
      }
    }

    expect(unused).toEqual([]);
  });

  it("has no unused locale keys in src/i18n/locales/he.ts", () => {
    const localesDir = path.join(SRC_DIR, "i18n/locales") + path.sep;
    const srcFiles = walkTsFiles(SRC_DIR).filter(
      (file) => !file.startsWith(localesDir) && !EXPORT_CHECK_EXCLUDED.has(file),
    );
    const literals = new Set<string>();
    const templateHeads = new Set<string>();
    for (const file of srcFiles) {
      collectStringRefs(parseFile(file), literals, templateHeads);
    }

    // Verify every allowlisted dynamic prefix still corresponds to a real template literal in src/.
    const stalePrefixes = DYNAMIC_LOCALE_PREFIXES.filter((prefix) => !templateHeads.has(prefix));
    expect(stalePrefixes).toEqual([]);

    const localeKeys = new Set<string>();
    flattenLocaleKeys(he, "", localeKeys);

    const unusedKeys = [...localeKeys]
      .sort()
      .filter(
        (key) =>
          !literals.has(key) && !DYNAMIC_LOCALE_PREFIXES.some((prefix) => key.startsWith(prefix)),
      );

    expect(unusedKeys).toEqual([]);
  });
});
