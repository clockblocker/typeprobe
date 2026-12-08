import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const ts6LibDir = path.join(root, "node_modules", "typescript6", "lib");
const libMap: Record<string, string> = {};

for (const name of fs.readdirSync(ts6LibDir)) {
	if (/^lib(\..+)?\.d\.ts$/i.test(name)) {
		libMap[name] = fs.readFileSync(path.join(ts6LibDir, name), "utf8");
	}
}

const gz = Bun.gzipSync(Buffer.from(JSON.stringify(libMap), "utf8"), { level: 9 });
const libsB64 = Buffer.from(gz).toString("base64");

const ext = process.platform === "win32" ? ".exe" : "";
const platPkg = `@typescript/typescript-${process.platform}-${process.arch}`;
const defaultTs7Exe = path.join(root, "node_modules", ...platPkg.split("/"), "lib", `tsc${ext}`);

fs.mkdirSync(path.join(root, "dist"), { recursive: true });

const outfile = path.join(root, "dist", `typeprobe${ext}`);
const result = await Bun.build({
	entrypoints: [
		path.join(root, "src", "bin.ts"),
		path.join(root, "src", "core", "cost-ts6-worker.ts"),
	],
	compile: { outfile },
	define: {
		__TYPEPROBE_DEFAULT_TS_EXE__: JSON.stringify(fs.existsSync(defaultTs7Exe) ? defaultTs7Exe : ""),
		__TYPEPROBE_TS6_WORKER__: JSON.stringify("./core/cost-ts6-worker.js"),
	},
	plugins: [
		{
			name: "embed-ts6-libs",
			setup(build) {
				build.onLoad({ filter: /ts6-libs\.ts$/ }, () => ({
					contents: `export const EMBEDDED_TS6_LIBS_GZ_BASE64: string | undefined = ${JSON.stringify(libsB64)};\n`,
					loader: "ts",
				}));
			},
		},
	],
});

if (!result.success) {
	for (const log of result.logs) {
		console.error(log);
	}
	process.exit(1);
}

const stat = fs.statSync(outfile);
console.log(
	`Built ${path.relative(root, outfile)} (${(stat.size / (1024 * 1024)).toFixed(1)} MiB, embedded ${Object.keys(libMap).length} TS6 lib files = ${(gz.length / 1024).toFixed(0)} KiB gz)`,
);
