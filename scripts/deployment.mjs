import { trafficPerMinute, feedbackPerMinute } from '../shared/limits.js'
import { readFileSync } from 'node:fs'
import { routes } from '../frontend/routes.js'

const example = JSON.parse(readFileSync(new URL('../wrangler.example.jsonc', import.meta.url)))
const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

// Build inputs are deliberately limited to public routing and binding metadata.
// Runtime secrets must never enter the generated files or browser bundle.
export function deployment({ KTV_DEPLOY_CONFIG: raw, WORKERS_CI_BRANCH: branch, WORKERS_CI: ci }) {
  if (raw === undefined && !ci && !branch) return null
  let input
  try {
    input = JSON.parse(raw)
  } catch {
    throw Error('Missing or invalid KTV_DEPLOY_CONFIG JSON')
  }
  const { target, name, hostname, sender, namespace } = input ?? {}
  if (
    !input ||
    Object.keys(input).sort().join(',') !== 'hostname,name,namespace,sender,target' ||
    !Object.values(input).every((value) => typeof value === 'string') ||
    !['production', 'test'].includes(target) ||
    !/^[a-z][a-z0-9-]{0,62}$/.test(name) ||
    hostname.length > 253 ||
    !hostnamePattern.test(hostname) ||
    !/^[a-zA-Z0-9._+-]{1,64}@/.test(sender) ||
    !hostnamePattern.test(sender.slice(sender.indexOf('@') + 1)) ||
    !/^[1-9][0-9]{0,9}$/.test(namespace)
  )
    throw Error('Invalid KTV_DEPLOY_CONFIG fields')
  const test = target === 'test'
  if ((ci || branch) && branch !== (test ? 'main' : 'stable'))
    throw Error('Unexpected deployment branch for KTV_DEPLOY_CONFIG')

  const config = {
    ...example,
    name,
    workers_dev: false,
    // Avoid a request log per WebSocket message and strip search parameters.
    observability: {
      enabled: true,
      redact_query_string: true,
      logs: { enabled: true, invocation_logs: false },
      traces: { enabled: false },
    },
    routes: [{ pattern: hostname, custom_domain: true }],
    vars: { FEEDBACK_FROM: sender, FEEDBACK_TEST: test ? '1' : '0' },
    send_email: [{ name: 'FEEDBACK_MAIL', allowed_sender_addresses: [sender] }],
    ratelimits: [
      {
        name: 'FEEDBACK_LIMIT',
        namespace_id: namespace,
        simple: { limit: feedbackPerMinute, period: 60 },
      },
      {
        name: 'TRAFFIC_LIMIT',
        namespace_id: String(Number(namespace) + 1_000_000),
        simple: { limit: trafficPerMinute, period: 60 },
      },
    ],
    analytics_engine_datasets: [
      { binding: 'METRICS', dataset: name.replaceAll('-', '_') + '_metrics' },
    ],
  }
  if (test) {
    config.main = 'backend/test-site.js'
    config.assets = {
      ...example.assets,
      binding: 'ASSETS',
      run_worker_first: Object.values(routes),
    }
  }
  return { filename: 'wrangler.' + target + '.jsonc', config, hostname }
}
