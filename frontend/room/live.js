import * as initial from './presentation.js'

// Keep the session, player and open sockets in the original application.
export let presentation = initial
export function install(next) {
  presentation = next
}
