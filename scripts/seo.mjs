import { routes } from '../frontend/routes.js'

const escapeAttr = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const isTestSite = (site) => site?.config?.vars?.FEEDBACK_TEST === '1'

export function seoTags({ lang, copy, site = null, indexable = true }) {
  if (!indexable || isTestSite(site)) return '<meta name="robots" content="noindex, nofollow" />'
  const locale = lang === 'en' ? 'en_US' : 'zh_CN'
  const alternateLocale = lang === 'en' ? 'zh_CN' : 'en_US'
  const title = escapeAttr(copy.title)
  const description = escapeAttr(copy.description)
  const origin = site?.hostname ? 'https://' + site.hostname : ''
  const tags = [
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="KTV Tower" />',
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
    const jsonLd = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'KTV Tower',
      url: pageUrl,
      applicationCategory: 'EntertainmentApplication',
      operatingSystem: 'Any',
      inLanguage: copy.htmlLang,
      isAccessibleForFree: true,
      description: copy.description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      image: imageUrl,
    }).replaceAll('</', '<\\/')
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
      `<script type="application/ld+json">${jsonLd}</script>`
    )
  }
  return tags.join('\n    ')
}

export function robotsTxt(site = null) {
  if (isTestSite(site)) return 'User-agent: *\nDisallow: /\n'
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: ' + routes.screen,
    'Disallow: ' + routes.remote,
    'Disallow: /api/',
    'Disallow: /pair/',
  ]
  if (site?.hostname) lines.push('', 'Sitemap: https://' + site.hostname + '/sitemap.xml')
  return lines.join('\n') + '\n'
}

export function sitemapXml(site = null) {
  if (!site?.hostname || isTestSite(site)) return null
  const origin = 'https://' + site.hostname
  const zhUrl = origin + routes.home
  const enUrl = origin + routes.english
  const alternates = [
    `    <xhtml:link rel="alternate" hreflang="zh-CN" href="${zhUrl}" />`,
    `    <xhtml:link rel="alternate" hreflang="en" href="${enUrl}" />`,
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${zhUrl}" />`,
  ].join('\n')
  const entry = (loc) => `  <url>\n    <loc>${loc}</loc>\n${alternates}\n  </url>`
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    entry(zhUrl) +
    '\n' +
    entry(enUrl) +
    '\n</urlset>\n'
  )
}
