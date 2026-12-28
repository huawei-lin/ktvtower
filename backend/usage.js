// Fixed labels only. Never accept a URL, headers, an exception or a message body.
const events = new Set(['screen', 'phone', 'pair', 'socket_error', 'search', 'api', 'feedback'])

export function count(event, status) {
  if (events.has(event) && Number.isInteger(status)) console.log({ ktv: event, status })
}

export function countApi(path, response) {
  if (path === '/api/search') count('search', response.status)
  else if (response.status >= 400)
    count(path === '/api/feedback' ? 'feedback' : 'api', response.status)
  return response
}
