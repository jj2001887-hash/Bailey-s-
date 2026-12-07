// talkless-baileys: WAProto/index.js ships gzipped+base64 (upload limits)
// and is restored here on install/prepare if missing.
// ESM version: this package is "type": "module", so no require() here.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dir = path.join(__dirname, '..', 'WAProto')
const target = path.join(dir, 'index.js')
const packed = path.join(dir, 'index.js.gz.b64')
if (!fs.existsSync(target) && fs.existsSync(packed)) {
  const gz = Buffer.from(fs.readFileSync(packed, 'utf8'), 'base64')
  fs.writeFileSync(target, zlib.gunzipSync(gz))
  console.log('[talkless-baileys] WAProto restored')
}
