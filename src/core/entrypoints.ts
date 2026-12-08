import fs from "node:fs";
import path from "node:path";
import { FileNotFoundError } from "../errors.ts";
import { nameDistance } from "./candidates.ts";

const TS_EXT_RE = /\.[cm]?tsx?$/i;
const SOURCE_OR_DTS_RE = /\.[cm]?[jt]sx?$/i;
const TEST_FILE_RE =
	/(?:^|[\\/])(?:__tests__|\.test\.|\.spec\.|test[\\/])|\.(?:test|spec)\.[cm]?tsx?$/i;

export interface PackageExportEntry {
	readonly subpath: string;
	readonly target: string;
	readonly resolvedPath: string;
}

/**
 * Parse a `package.json`'s `"exports"` (or `module`/`main`/`types`) into a flat
 * list of `(subpath, target, resolvedPath)` entries. Prefers TypeScript / `.d.ts`
 * targets inside conditional export maps (`types`, `bun`, `convex`, `import`, `default`).
 */
export function readPackageExportMap(packageJsonPath: string): {
	readonly name?: string;
	readonly dir: string;
	readonly entries: PackageExportEntry[];
} {
	const dir = path.dirname(packageJsonPath);
	let pkg: Record<string, unknown>;
	try {
		pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as Record<string, unknown>;
	} catch {
		return { dir, entries: [] };
	}

	const pkgName = typeof pkg.name === "string" ? pkg.name : undefined;
	const entries: PackageExportEntry[] = [];

	const pickTarget = (val: unknown): string | undefined => {
		if (typeof val === "string") return val;
		if (Array.isArray(val)) {
			for (const item of val) {
				const found = pickTarget(item);
				if (found) return found;
			}
			return undefined;
		}
		if (typeof val === "object" && val !== null) {
			const obj = val as Record<string, unknown>;
			// Prefer source/types conditions first
			for (const key of ["types", "bun", "source", "import", "default"]) {
				if (key in obj) {
					const found = pickTarget(obj[key]);
					if (found) return found;
				}
			}
			for (const child of Object.values(obj)) {
				const found = pickTarget(child);
				if (found) return found;
			}
		}
		return undefined;
	};

	const exp = pkg.exports;
	if (typeof exp === "string") {
		entries.push({ subpath: ".", target: exp, resolvedPath: path.resolve(dir, exp) });
	} else if (typeof exp === "object" && exp !== null && !Array.isArray(exp)) {
		const obj = exp as Record<string, unknown>;
		const keys = Object.keys(obj);
		const hasSubpaths = keys.some((k) => k === "." || k.startsWith("./"));
		if (hasSubpaths) {
			for (const [subpath, val] of Object.entries(obj)) {
				if (subpath.endsWith(".json")) continue;
				const target = pickTarget(val);
				if (!target || target.endsWith(".json")) continue;
				entries.push({
					subpath,
					target,
					resolvedPath: path.resolve(dir, target),
				});
			}
		} else {
			const target = pickTarget(obj);
			if (target) {
				entries.push({ subpath: ".", target, resolvedPath: path.resolve(dir, target) });
			}
		}
	}

	if (entries.length === 0) {
		for (const field of ["types", "typings", "module", "main"]) {
			const val = pkg[field];
			if (typeof val === "string" && SOURCE_OR_DTS_RE.test(val)) {
				entries.push({
					subpath: ".",
					target: val,
					resolvedPath: path.resolve(dir, val),
				});
				break;
			}
		}
	}

	return { ...(pkgName ? { name: pkgName } : {}), dir, entries };
}

/** Find the nearest `package.json` walking upward from `startDir`. */
export function findNearestPackageJson(startDir: string): string | undefined {
	let current = path.resolve(startDir);
	// Walk up even if intermediate directories don't exist yet
	while (!fs.existsSync(current)) {
		const parent = path.dirname(current);
		if (parent === current) return undefined;
		current = parent;
	}
	if (fs.statSync(current).isFile()) current = path.dirname(current);
	for (;;) {
		const candidate = path.join(current, "package.json");
		if (fs.existsSync(candidate)) return candidate;
		const parent = path.dirname(current);
		if (parent === current) return undefined;
		current = parent;
	}
}

/** Rank `package.json` exports closest to a failed path or subpath query. */
export function suggestPackageExports(
	packageJsonPath: string,
	query: string,
	options?: { readonly prefixName?: string; readonly limit?: number },
): string[] {
	const { entries } = readPackageExportMap(packageJsonPath);
	if (entries.length === 0) return [];
	const q = query.replace(/\\/g, "/").toLowerCase();
	const qSegments = q
		.split("/")
		.map((s) => s.replace(/\.[cm]?[jt]sx?$/, ""))
		.filter((s) => s.length > 0 && s !== "src" && s !== "index");
	const qBase = path.posix.basename(q).replace(/\.[cm]?[jt]sx?$/, "");

	const scored = entries.map((entry) => {
		const sub = entry.subpath.toLowerCase();
		const subName = sub.replace(/^\.\//, "");
		const tgt = entry.target.toLowerCase();
		const label = options?.prefixName
			? entry.subpath === "."
				? options.prefixName
				: `${options.prefixName}/${entry.subpath.replace(/^\.\//, "")}`
			: `${entry.subpath} -> ${entry.target}`;
		let score = Math.min(
			nameDistance(sub, q),
			nameDistance(tgt, q),
			qBase ? nameDistance(subName, qBase) : 99,
		);
		if (sub !== "." && qSegments.some((seg) => seg === subName || subName.includes(seg))) {
			score -= 20;
		} else if (sub !== "." && q.includes(subName)) {
			score -= 10;
		}
		if (qBase && qBase !== "index" && tgt.includes(qBase)) score -= 8;
		return { label, score };
	});

	scored.sort((a, b) => a.score - b.score || a.label.localeCompare(b.label));
	return scored.slice(0, options?.limit ?? 5).map((s) => s.label);
}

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
