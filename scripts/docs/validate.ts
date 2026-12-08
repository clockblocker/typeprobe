import fs from "node:fs";
import path from "node:path";

const SCRIPT_AND_STYLE_RE =
	/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi;

const CODE_STYLE_SCRIPT_RE =
	/<pre\b[^>]*>[\s\S]*?<\/pre>|<code\b[^>]*>[\s\S]*?<\/code>|<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>/gi;

export function validateSiteLinks(siteDir: string): void {
	const resolvedSiteDir = path.resolve(siteDir);
	const htmlFiles = fs.readdirSync(resolvedSiteDir).filter((f) => f.endsWith(".html"));
	const idsByFile = new Map<string, Set<string>>();

	for (const file of htmlFiles) {
		const html = fs.readFileSync(path.join(resolvedSiteDir, file), "utf8");
		const markup = html.replace(SCRIPT_AND_STYLE_RE, "");
		const ids = new Set<string>();
		for (const m of markup.matchAll(/\sid="([^"]+)"/g)) {
			ids.add(m[1]!);
		}
		idsByFile.set(file, ids);
	}

	const errors: string[] = [];

	for (const file of htmlFiles) {
		const html = fs.readFileSync(path.join(resolvedSiteDir, file), "utf8");

		// Strip <pre>, <code>, <style>, and <script> (with attributes) before checking for raw markdown
		const prose = html.replace(CODE_STYLE_SCRIPT_RE, "");
		if (/\*\*[^*]+\*\*/.test(prose)) {
			errors.push(`${file}: unrendered bold markdown (**...**) found in prose`);
		}
		if (/\[[^\]]+\]\([^)]+\)/.test(prose)) {
			errors.push(`${file}: unrendered link markdown ([...](...)) found in prose`);
		}

		// Strip <script> and <style> before scanning href/src attributes
		const markup = html.replace(SCRIPT_AND_STYLE_RE, "");
		for (const m of markup.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
			const target = m[1]!;
			if (/^(https?:|mailto:|data:|javascript:|tel:)/i.test(target)) continue;

			const [rawPath, fragment] = target.split("#");
			const cleanPath = (rawPath ?? "").split("?")[0] ?? "";
			const targetFile = cleanPath ? path.posix.normalize(cleanPath) : file;
			const absTarget = path.resolve(resolvedSiteDir, targetFile);
			const relFromSite = path.relative(resolvedSiteDir, absTarget);

			if (
				relFromSite.startsWith("..") ||
				path.isAbsolute(relFromSite) ||
				!fs.existsSync(absTarget)
			) {
				errors.push(`${file}: broken link target "${target}" (missing ${targetFile})`);
				continue;
			}

			if (fragment) {
				const ids = idsByFile.get(targetFile);
				if (!ids || !ids.has(fragment)) {
					errors.push(
						`${file}: broken anchor "${target}" (#${fragment} not found in ${targetFile})`,
					);
				}
			}
		}
	}

	if (errors.length > 0) {
		console.error("Docs link validation failed:");
		for (const err of errors) console.error(`  - ${err}`);
		process.exit(1);
	}
}
