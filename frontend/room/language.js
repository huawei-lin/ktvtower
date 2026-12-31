import english from './english.json' with { type: 'json' }

// Only bind UI copy. Song metadata, nicknames, inputs and lyrics are never
// scanned for translations, even when they match an interface label.
const labels = new WeakMap()
let language = 'zh'

export function tr(key, ...values) {
  const format = language === 'en' && Object.hasOwn(english, key) ? english[key] : key
  return values.length ? format.replace(/\{(\d+)\}/g, (_, i) => values[i]) : format
}

function bind(node, key, values) {
  labels.set(node, { key, values })
  node.nodeValue = tr(key, ...values)
}

export function label(element, key, ...values) {
  if (element.nodeType === Node.TEXT_NODE) return bind(element, key, values)
  const node = document.createTextNode('')
  bind(node, key, values)
  element.replaceChildren(node)
}

export function attribute(element, name, key, ...values) {
  element.setAttribute(name, key)
  bind(element.getAttributeNode(name), key, values)
}

function visit(root, handle) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let node = root; node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) handle(node)
    else {
      for (const name of ['title', 'aria-label', 'placeholder']) {
        const attr = node.getAttributeNode(name)
        if (attr) handle(attr)
      }
    }
  }
}

// Called once on each new static template, before inserting any room data.
export function bindTemplate(root) {
  visit(root, (node) => {
    const key = node.nodeValue.replace(/\s+/g, ' ').trim()
    if (Object.hasOwn(english, key)) bind(node, key, [])
  })
}

export function setLanguage(next) {
  if (next !== 'zh' && next !== 'en') return false
  document.body.lang = next === 'zh' ? 'zh-CN' : 'en'
  if (language === next) return false
  language = next
  visit(document.body, (node) => {
    const copy = labels.get(node)
    if (copy) node.nodeValue = tr(copy.key, ...copy.values)
  })
  return true
}

// Older room workers include the count in their notice string.
export function notice(message) {
  const key = message.replace(/\d+/, '{0}')
  return Object.hasOwn(english, key) ? tr(key, message.match(/\d+/)?.[0]) : message
}
