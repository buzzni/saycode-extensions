import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = new URL('./', import.meta.url)
const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('panel/workspace.js', root))],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  charset: 'utf8',
  write: false,
})
const marker = '<!-- seima-script -->'
const template = await readFile(new URL('panel.html', root), 'utf8')
if (!template.includes(marker) || /<\/script/i.test(bundle.text)) throw new Error('Invalid Seima panel bundle')
await mkdir(new URL('dist/', root), { recursive: true })
await writeFile(new URL('dist/panel.html', root), template.replace(marker, () => '<script>' + bundle.text + '</script>'))
