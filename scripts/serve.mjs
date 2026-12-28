// Development only. Serves the same static page as production.
import http from 'node:http'
import { readFileSync } from 'node:fs'
export function server() {
  const html = readFileSync('dist/index.html')
  return http.createServer((req, res) => {
    if (!['/', '/index.html'].includes(req.url)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
  })
}
if (import.meta.main) {
  const port = Number(process.env.PORT || 5173)
  server().listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port))
}
