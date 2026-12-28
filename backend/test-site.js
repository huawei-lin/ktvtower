// This entry point runs only on the test Worker. Production serves the same assets directly.
import service from './signaling.js'
export { Pairing } from './signaling.js'

const badge = '<span id="testSite"><span>测试版</span><span>Test</span></span>'
const style = `<style>
#testSite {
  color: #533498;
  background: #eae2ff;
  border-radius: 6px;
  padding: 3px 6px;
  letter-spacing: 0;
  font-size: 12px;
  font-weight: 600;
}
html:lang(en) #testSite span:first-child, html:not(:lang(en)) #testSite span:last-child { display: none }
@media (max-width: 410px) {
  #home .homeBar { gap: 8px; padding-inline: 10px }
  #home .homeBar .brand { font-size: 16px; gap: 4px }
}
</style>`

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/') || path.startsWith('/pair/')) return service.fetch(request, env)
    const response = await env.ASSETS.fetch(request)
    if (!response.headers.get('content-type')?.startsWith('text/html') || !response.body)
      return response
    return new HTMLRewriter()
      .on('head', {
        element: (el) => {
          el.append(style, { html: true })
        },
      })
      .on('.homeBar .brand', {
        element: (el) => {
          el.append(badge, { html: true })
        },
      })
      .transform(response)
  },
}
