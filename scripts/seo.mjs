import { routes } from '../frontend/routes.js'

const escapeAttr = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const isTestSite = (site) => site?.config?.vars?.FEEDBACK_TEST === '1'
const siteName = 'KTV Tower'

function structuredData(type, properties) {
  const json = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': type,
    name: siteName,
    ...properties,
  }).replaceAll('<', '\\u003c')
  return `<script type="application/ld+json">${json}</script>`
}

export function seoTags({ lang, copy, site = null, indexable = true }) {
  if (!indexable || isTestSite(site)) return '<meta name="robots" content="noindex, nofollow" />'
  const locale = lang === 'en' ? 'en_US' : 'zh_CN'
  const alternateLocale = lang === 'en' ? 'zh_CN' : 'en_US'
  const title = escapeAttr(copy.title)
  const description = escapeAttr(copy.description)
  const origin = site?.hostname ? 'https://' + site.hostname : ''
  const tags = [
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="${siteName}" />`,
    `<meta property="og:locale" content="${locale}" />`,
    `<meta property="og:locale:alternate" content="${alternateLocale}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
  ]
  if (origin) {
    const pageUrl = origin + copy.path
    const imageUrl = origin + '/og-' + (lang === 'en' ? 'en' : 'zh') + '.png'
    const website = structuredData('WebSite', { url: origin + routes.home })
    const app = structuredData('WebApplication', {
      url: pageUrl,
      applicationCategory: 'EntertainmentApplication',
      operatingSystem: 'Any',
      inLanguage: copy.htmlLang,
      isAccessibleForFree: true,
      description: copy.description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      image: imageUrl,
    })
    tags.unshift(
      `<link rel="canonical" href="${pageUrl}" />`,
      `<link rel="alternate" hreflang="zh-CN" href="${origin}${routes.home}" />`,
      `<link rel="alternate" hreflang="en" href="${origin}${routes.english}" />`,
      `<link rel="alternate" hreflang="x-default" href="${origin}${routes.home}" />`
    )
    tags.push(
      `<meta property="og:url" content="${pageUrl}" />`,
      `<meta property="og:image" content="${imageUrl}" />`,
      `<meta name="twitter:image" content="${imageUrl}" />`,
      website,
      app
    )
  }
  return tags.join('\n    ')
}

export function guideSeoTags({ lang, copy, site = null }) {
  if (isTestSite(site)) return '<meta name="robots" content="noindex, nofollow" />'
  const locale = lang === 'en' ? 'en_US' : 'zh_CN'
  const alternateLocale = lang === 'en' ? 'zh_CN' : 'en_US'
  const title = escapeAttr(copy.title)
  const description = escapeAttr(copy.description)
  const origin = site?.hostname ? 'https://' + site.hostname : ''
  const path = lang === 'en' ? routes.guideEnglish : routes.guide
  const tags = [
    '<meta property="og:type" content="article" />',
    `<meta property="og:site_name" content="${siteName}" />`,
    `<meta property="og:locale" content="${locale}" />`,
    `<meta property="og:locale:alternate" content="${alternateLocale}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    '<meta name="twitter:card" content="summary" />',
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
  ]
  if (origin) {
    const pageUrl = origin + path
    tags.unshift(
      `<link rel="canonical" href="${pageUrl}" />`,
      `<link rel="alternate" hreflang="zh-CN" href="${origin}${routes.guide}" />`,
      `<link rel="alternate" hreflang="en" href="${origin}${routes.guideEnglish}" />`,
      `<link rel="alternate" hreflang="x-default" href="${origin}${routes.guide}" />`
    )
    tags.push(
      `<meta property="og:url" content="${pageUrl}" />`,
      structuredData('TechArticle', {
        headline: copy.title,
        url: pageUrl,
        inLanguage: copy.htmlLang,
        description: copy.description,
      })
    )
  }
  return tags.join('\n    ')
}

export function assetHeaders(headers, site = null) {
  if (!isTestSite(site)) return headers
  return headers.replace(/^\/\*$/m, '/*\n  X-Robots-Tag: noindex, nofollow')
}

export function robotsTxt(site = null) {
  const stage = isTestSite(site)
  const lines = ['User-agent: *', 'Allow: /']
  // Test pages must be crawlable for search engines to see their noindex directives.
  if (!stage)
    lines.push(
      'Disallow: ' + routes.screen,
      'Disallow: ' + routes.remote,
      'Disallow: ' + routes.spotifyCallback
    )
  lines.push('Disallow: /api/', 'Disallow: /pair/')
  if (!stage && site?.hostname) lines.push('', 'Sitemap: https://' + site.hostname + '/sitemap.xml')
  return lines.join('\n') + '\n'
}

export function sitemapXml(site = null) {
  if (!site?.hostname || isTestSite(site)) return null
  const origin = 'https://' + site.hostname
  const pair = (zhPath, enPath) => {
    const zhUrl = origin + zhPath
    const enUrl = origin + enPath
    const alternates = [
      `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${zhUrl}" />`,
      `    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}" />`,
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${zhUrl}" />`,
    ].join('\n')
    const entry = (loc) => `  <url>\n    <loc>${loc}</loc>\n${alternates}\n  </url>`
    return entry(zhUrl) + '\n' + entry(enUrl)
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    pair(routes.home, routes.english) +
    '\n' +
    pair(routes.guide, routes.guideEnglish) +
    '\n</urlset>\n'
  )
}
