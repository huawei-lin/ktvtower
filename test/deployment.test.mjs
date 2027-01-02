import test from 'node:test'
import assert from 'node:assert/strict'
import { deployment } from '../scripts/deployment.mjs'
import { fixture } from './deployment-fixture.mjs'

const build = (branch, config) =>
  deployment({
    WORKERS_CI: '1',
    WORKERS_CI_BRANCH: branch,
    KTV_DEPLOY_CONFIG: JSON.stringify(config),
  })

test('only the intended branch can generate each private deployment file', () => {
  assert.equal(deployment({}), null)
  for (const [target, branch] of [
    ['test', 'main'],
    ['production', 'stable'],
  ]) {
    const input = fixture(target)
    const { filename, config, hostname } = build(branch, input)
    assert.equal(filename, 'wrangler.' + target + '.jsonc')
    assert.equal(hostname, input.hostname)
    assert.equal(config.name, input.name)
    assert.deepEqual(config.observability, {
      enabled: true,
      redact_query_string: true,
      logs: { enabled: true, invocation_logs: false },
      traces: { enabled: false },
    })
    assert.equal(config.vars.FEEDBACK_FROM, input.sender)
    assert.equal(config.ratelimits[0].namespace_id, input.namespace)
    assert.equal(config.durable_objects.bindings[0].name, 'PAIRING')
    assert.equal(config.d1_databases, undefined)
    assert.equal(config.triggers, undefined)
    assert.deepEqual(config.analytics_engine_datasets, [
      { binding: 'METRICS', dataset: input.name.replaceAll('-', '_') + '_metrics' },
    ])
    const withCatalog = build(branch, {
      ...input,
      catalogDbId: '12345678-1234-4123-8123-123456789abc',
    })
    assert.deepEqual(withCatalog.config.d1_databases, [
      {
        binding: 'CATALOG_DB',
        database_name: 'ktvtower-catalog',
        database_id: '12345678-1234-4123-8123-123456789abc',
      },
    ])
    assert.deepEqual(
      withCatalog.config.triggers,
      target === 'test' ? { crons: ['0 4 * * SUN'] } : undefined
    )
    for (const wrong of ['stable', 'main', 'preview', undefined].filter((b) => b !== branch))
      assert.throws(() => build(wrong, input), /branch/)
  }
})

test('reject missing, malformed, sensitive or unsafe deployment inputs without echoing them', () => {
  assert.throws(() => build('main'), /KTV_DEPLOY_CONFIG/)
  assert.throws(
    () => deployment({ KTV_DEPLOY_CONFIG: 'hidden' }),
    /^Error: Missing or invalid KTV_DEPLOY_CONFIG JSON$/
  )
  for (const patch of [
    { target: '../test' },
    { name: '' },
    { hostname: 'bad/path' },
    { hostname: 'site.example.org; script-src *' },
    { sender: 'hidden@invalid\n' },
    { namespace: -1 },
    { catalogDbId: 'not-a-uuid' },
    { catalogDbId: 12345 },
    { FEEDBACK_TO: 'hidden' },
  ])
    assert.throws(
      () => build('main', { ...fixture('test'), ...patch }),
      /^Error: Invalid KTV_DEPLOY_CONFIG fields$/
    )
})
