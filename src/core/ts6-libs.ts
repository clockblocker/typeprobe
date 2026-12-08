/**
 * Populated at compile time by `scripts/build.ts` via a Bun build plugin so
 * standalone compiled executables (`dist/typeprobe`) can serve TypeScript 6
 * default library declarations (`lib.*.d.ts`) without `node_modules` on disk.
 * When running from source, this remains `undefined` and libs are read directly
 * from `node_modules/typescript6/lib`.
 */
export const EMBEDDED_TS6_LIBS_GZ_BASE64: string | undefined = undefined;
