import fs from "node:fs";
import path from "node:path";
import { FileNotFoundError } from "../errors.ts";

const TS_EXT_RE = /\.[cm]?tsx?$/i;
const TEST_FILE_RE =
	/(?:^|[\\/])(?:__tests__|\.test\.|\.spec\.|test[\\/])|\.(?:test|spec)\.[cm]?tsx?$/i;

/**
 * Resolve `typeprobe audit` inputs into a deduplicated list of absolute `.ts`/`.tsx`/`.mts`/`.cts` file paths.
 *
 * Accepts:
 * - Source files (`src/domain/issue.ts`)
 * - Glob patterns (`src/**\/*.ts`)
 * - A `package.json` path -> resolves its TypeScript `"exports"` entrypoints (including conditional exports like `"convex"`, `"bun"`, `"types"`, `"import"`, `"default"`)
 * - A directory -> resolves its `package.json` `"exports"` if present, otherwise scans non-test `.ts`/`.tsx` files in `src/` (or the directory itself)
 */
export function resolveAuditInputs(
	inputs: readonly string[],
	cwd: string = process.cwd(),
): string[] {
	const resolved: string[] = [];
	const seen = new Set<string>();

	const addFile = (filePath: string): void => {
		const abs = path.resolve(filePath);
		const key = process.platform === "win32" ? abs.toLowerCase() : abs;
		if (!seen.has(key) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
			seen.add(key);
			resolved.push(abs);
		}
	};

	for (const input of inputs) {
		if (hasGlobChars(input)) {
			const glob = new Bun.Glob(input);
			let matched = 0;
			for (const rel of glob.scanSync({ cwd, onlyFiles: true })) {
				if (TS_EXT_RE.test(rel) && !rel.endsWith(".d.ts")) {
					addFile(path.resolve(cwd, rel));
					matched++;
				}
			}
			if (matched === 0) {
				throw new FileNotFoundError({
					file: input,
					message: `Glob pattern matched no TypeScript files: ${input}`,
					hint: "Check the glob pattern or pass explicit file paths / package directories.",
				});
			}
			continue;
		}

		const abs = path.resolve(cwd, input);
		if (!fs.existsSync(abs)) {
			throw new FileNotFoundError({
				file: abs,
				message: `Path not found: ${abs}`,
				hint: "Pass a TypeScript file, glob, package.json, or directory.",
			});
		}

		const stats = fs.statSync(abs);
		if (stats.isFile()) {
			if (path.basename(abs).toLowerCase() === "package.json") {
				const pkgFiles = extractPackageEntrypoints(abs);
				if (pkgFiles.length === 0) {
					throw new FileNotFoundError({
						file: abs,
						message: `No TypeScript entrypoints found in ${abs}.`,
						hint: "Ensure package.json declares TypeScript files in `exports`, `main`, `module`, or `types`, or pass source files directly.",
					});
				}
				for (const f of pkgFiles) addFile(f);
			} else {
				addFile(abs);
			}
			continue;
		}

		if (stats.isDirectory()) {
			const pkgJson = path.join(abs, "package.json");
			if (fs.existsSync(pkgJson)) {
				const pkgFiles = extractPackageEntrypoints(pkgJson);
				if (pkgFiles.length > 0) {
					for (const f of pkgFiles) addFile(f);
					continue;
				}
			}
			// Fallback: scan `src/` inside directory if present, else directory itself
			const scanRoot = fs.existsSync(path.join(abs, "src")) ? path.join(abs, "src") : abs;
			const found = scanTsFiles(scanRoot);
			if (found.length === 0) {
				throw new FileNotFoundError({
					file: abs,
					message: `No TypeScript source files found in directory: ${abs}`,
					hint: "Pass explicit .ts file paths or a package directory containing TypeScript entrypoints.",
				});
			}
			for (const f of found) addFile(f);
		}
	}

	return resolved;
}

function hasGlobChars(value: string): boolean {
	return /[*?[\]{}]/.test(value);
}

/**
 * Extract all TypeScript entrypoint paths declared in a `package.json`
 * (`exports` conditional maps, falling back to `module`/`main`/`types`).
 */
export function extractPackageEntrypoints(packageJsonPath: string): string[] {
	const dir = path.dirname(packageJsonPath);
	let pkg: Record<string, unknown>;
	try {
		pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as Record<string, unknown>;
	} catch {
		return [];
	}

	const rawTargets: string[] = [];
	const collectTargets = (val: unknown): void => {
		if (typeof val === "string") {
			rawTargets.push(val);
			return;
		}
		if (Array.isArray(val)) {
			for (const item of val) collectTargets(item);
			return;
		}
		if (typeof val === "object" && val !== null) {
			for (const child of Object.values(val)) collectTargets(child);
		}
	};

	if (pkg.exports !== undefined) {
		collectTargets(pkg.exports);
	}
	if (rawTargets.length === 0) {
		for (const field of ["module", "main", "types", "typings"]) {
			if (typeof pkg[field] === "string") rawTargets.push(pkg[field] as string);
		}
	}

	const files: string[] = [];
	const seen = new Set<string>();
	for (const rel of rawTargets) {
		if (!rel || rel.includes("*") || rel.endsWith(".json")) continue;
		if (!TS_EXT_RE.test(rel)) continue;
		const abs = path.resolve(dir, rel);
		const key = process.platform === "win32" ? abs.toLowerCase() : abs;
		if (!seen.has(key) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
			seen.add(key);
			files.push(abs);
		}
	}
	return files;
}

function scanTsFiles(rootDir: string): string[] {
	const results: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			if (
				entry.name === "node_modules" ||
				entry.name === "dist" ||
				entry.name === ".git" ||
				entry.name === "__tests__"
			) {
				continue;
			}
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
			} else if (
				entry.isFile() &&
				TS_EXT_RE.test(entry.name) &&
				!entry.name.endsWith(".d.ts") &&
				!TEST_FILE_RE.test(full)
			) {
				results.push(full);
			}
		}
	};
	walk(rootDir);
	return results.sort();
}
