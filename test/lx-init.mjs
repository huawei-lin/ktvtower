// Standalone, offline compatibility check for one reviewed snapshot.
// The release build never bundles this test or any third-party source script.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const source = await readFile(process.argv[2], 'utf8')
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  '6a967cc7cdccf99c3b9f398a9926ac8fe0a484664c2cbca45918a550a3aa56cc',
  'Unexpected LX snapshot'
)
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
  let requests = 0
  await context.route('**/*', (r) => {
    requests++
    return r.abort()
  })
  const page = await context.newPage()
  await page.setContent(
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; worker-src blob:; connect-src 'none'">`
  )
  const result = await page.evaluate(
    (src) =>
      new Promise((resolve, reject) => {
        const stub = `
      let registered=false
      self.lx=Object.freeze({
        EVENT_NAMES:{request:'request',inited:'inited'},
        request(){throw Error('Requests disabled')},
        on(event,handler){registered=event==='request'&&typeof handler==='function'},
        send(event,info){
          if(event==='inited')self.postMessage({
            registered,status:info.status,
            capabilities:Object.fromEntries(Object.entries(info.sources).map(([key,value])=>[key,value.actions]))
          })
        }
      });
    `
        const url = URL.createObjectURL(new Blob([stub, src], { type: 'text/javascript' }))
        const worker = new Worker(url)
        const stop = () => {
          worker.terminate()
          URL.revokeObjectURL(url)
        }
        const timer = setTimeout(() => {
          stop()
          reject(Error('Initialization timeout'))
        }, 3000)
        worker.onmessage = ({ data }) => {
          clearTimeout(timer)
          stop()
          resolve(data)
        }
        worker.onerror = (event) => {
          clearTimeout(timer)
          stop()
          reject(Error('Initialization failed ' + event.message))
        }
      }),
    source
  )
  assert.equal(result.registered, true)
  assert.equal(result.status, true)
  assert.equal(requests, 0)
  assert.deepEqual(Object.keys(result.capabilities).sort(), ['kg', 'kw', 'mg', 'tx', 'wy'])
  for (const actions of Object.values(result.capabilities)) assert.deepEqual(actions, ['musicUrl'])
  console.log('Offline LX initialization only', result, { requests })
} finally {
  await browser.close()
}
