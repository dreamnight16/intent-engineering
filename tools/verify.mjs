import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

// Git blob IDs from dreamnight16/dreamnight-design @ 65905f9.
const fixed = {
  'tokens.css': '2402351e4adce0a63ebd1ab5e6a4f3282a835e75',
  'dndl.css': '2aa16ff23e66d985a8199683bdadd05b80c41927',
  'js/dndl.js': 'fec37abef8491054fe7e06918f06b7a57db9e612',
  'assets/icons.svg': 'c02fa1566f991bcdc48bc8765a5ce4eb3798d070',
  'assets/mark.svg': 'a7e965e5dd4b90eb16799a2f0e30abef85fc5abe',
  'assets/favicon.svg': 'd9f4b17885e5817b3fbfa7028780d01173b1e1c2',
  'assets/fonts/Saira-OFL.txt': '38d9b88131f7d2f8ef7fdb0d48e4c9e8aa3fd35d',
  'assets/fonts/saira-var.ttf': 'b7e017b39f1b3b82daeeccbd21c6c1f1cc3965b5',
  'assets/fonts/noto-sans-sc-sub.woff2': '5ccec97f7d07b9369a10a2ade1b7c5db2d2a3d41',
  'assets/fonts/plex-mono.woff2': '85d9727dbdcb11af423b4ed517f1fab13eb06e98',
  'LICENSE': 'fcb0eba4dab162ce6a7340a86f7aac9f04117d52',
}
for (const [file, expected] of Object.entries(fixed)) {
  const data = await readFile('public/dndl/' + file)
  const id = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex')
  assert.equal(id, expected, 'DNDL fixed layer changed: ' + file)
}
const css = await readFile('public/app.css', 'utf8')
const tokens = await readFile('public/dndl/tokens.css', 'utf8')
assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|!important|gradient\(|backdrop-filter|box-shadow|border-radius/i)
for (const [, token] of css.matchAll(/var\((--dndl-[\w-]+)\)/g)) assert.ok(tokens.includes(token + ':'), token)
console.log('DNDL 4.0 · fixed files verified, application CSS uses existing tokens')
