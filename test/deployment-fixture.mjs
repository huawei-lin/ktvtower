import { deployment } from '../scripts/deployment.mjs'

export function fixture(target) {
  const name = target === 'test' ? 'stage' : 'live'
  return {
    target,
    name,
    hostname: name + '.example.org',
    sender: 'feedback@mail.example.org',
    namespace: target === 'test' ? '101' : '102',
  }
}

export function configFor(target) {
  return deployment({ KTV_DEPLOY_CONFIG: JSON.stringify(fixture(target)) }).config
}
