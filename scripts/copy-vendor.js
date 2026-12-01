// Copies the bundled third-party browser files (PDF.js and fonts) from
// node_modules into public/vendor so they are served from our own domain.
// Nothing is loaded from a CDN.
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'public', 'vendor');

if (!existsSync(join(nm, 'pdfjs-dist'))) {
  console.error('node_modules is missing. Run "npm install" first.');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'pdfjs', 'wasm'), { recursive: true });
mkdirSync(join(out, 'fonts'), { recursive: true });

const pdf = join(nm, 'pdfjs-dist');
cpSync(join(pdf, 'build', 'pdf.min.mjs'), join(out, 'pdfjs', 'pdf.min.mjs'));
cpSync(join(pdf, 'build', 'pdf.worker.min.mjs'), join(out, 'pdfjs', 'pdf.worker.min.mjs'));
cpSync(join(pdf, 'LICENSE'), join(out, 'pdfjs', 'LICENSE'));
cpSync(join(pdf, 'cmaps'), join(out, 'pdfjs', 'cmaps'), { recursive: true });
cpSync(join(pdf, 'standard_fonts'), join(out, 'pdfjs', 'standard_fonts'), { recursive: true });
// Image decoders for unusual PDF images. The quickjs files are skipped on
// purpose: they only run JavaScript inside PDFs, which we never enable.
for (const f of ['openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'jbig2.wasm', 'jbig2_nowasm_fallback.js', 'qcms_bg.wasm']) {
  cpSync(join(pdf, 'wasm', f), join(out, 'pdfjs', 'wasm', f));
}

const fonts = [
  ['@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2', 'fredoka.woff2'],
  ['@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2', 'nunito.woff2'],
  ['@fontsource-variable/nunito/files/nunito-latin-wght-italic.woff2', 'nunito-italic.woff2'],
  ['@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2', 'cormorant-600.woff2'],
];
for (const [src, dest] of fonts) cpSync(join(nm, src), join(out, 'fonts', dest));

// LiveKit browser library for the classroom video (one self-contained file).
mkdirSync(join(out, 'livekit'), { recursive: true });
cpSync(join(nm, 'livekit-client', 'dist', 'livekit-client.esm.mjs'), join(out, 'livekit', 'livekit-client.esm.mjs'));
cpSync(join(nm, 'livekit-client', 'LICENSE'), join(out, 'livekit', 'LICENSE'));
console.log('Vendor files copied to public/vendor');
