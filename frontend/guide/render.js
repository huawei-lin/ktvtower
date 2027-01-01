import { routes } from '../routes.js'
import { guideCopy, platforms } from './platforms.js'

const escapeHtml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

function renderNavGroup(title, items, lang) {
  const links = items
    .map(
      (platform) =>
        `<li><a href="#${platform.id}" data-guide-nav="${platform.id}">${escapeHtml(platform.name[lang])}</a></li>`
    )
    .join('')
  return `<div class="navGroup"><h2>${escapeHtml(title)}</h2><ul class="navList">${links}</ul></div>`
}

function renderPlatform(platform, lang, copy, prev, next) {
  const content = platform[lang]
  const name = platform.name[lang]
  const badgeClass = platform.inRoom ? 'inRoom' : 'outside'
  const badgeText = platform.inRoom ? copy.inRoomBadge : copy.outsideBadge
  const steps = content.steps
    .map((step) => {
      const stepLinks = step.links?.length
        ? `<div class="stepLinks">${step.links
            .map(
              ([label, href]) =>
                `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"><span>${escapeHtml(label)} <span aria-hidden="true">↗</span></span><code>${escapeHtml(href)}</code></a>`
            )
            .join('')}</div>`
        : ''
      const figure = step.image
        ? `<figure class="stepFigure"><img src="/guide/${escapeHtml(step.image)}" alt="${escapeHtml(step.alt)}" loading="lazy" /><figcaption>${escapeHtml(step.caption)}</figcaption></figure>`
        : ''
      return `<li class="stepItem"><div class="stepTitle">${escapeHtml(step.title)}</div><p>${escapeHtml(step.body)}</p>${stepLinks}${figure}</li>`
    })
    .join('')
  const links = platform.links
    .map(([zhLabel, enLabel, href]) => {
      const label = lang === 'en' ? enLabel : zhLabel
      return `<li><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)} <span aria-hidden="true">↗</span></a></li>`
    })
    .join('')
  const copyButtonLabel = `${copy.copyButton} · ${name}`
  const pager =
    prev || next
      ? `<nav class="docPager" aria-label="${escapeHtml(copy.navLabel)}">
      ${prev ? `<a class="docPagerLink prev" href="#${prev.id}" data-guide-pager="${prev.id}"><span>← ${escapeHtml(copy.prevDoc)}</span><strong>${escapeHtml(prev.name[lang])}</strong></a>` : '<span></span>'}
      ${next ? `<a class="docPagerLink next" href="#${next.id}" data-guide-pager="${next.id}"><span>${escapeHtml(copy.nextDoc)} →</span><strong>${escapeHtml(next.name[lang])}</strong></a>` : ''}
    </nav>`
      : ''
  return `<article class="platformCard" id="${platform.id}" aria-labelledby="heading-${platform.id}" data-platform="${platform.id}">
    <div class="platformHead">
      <h2 id="heading-${platform.id}">${escapeHtml(name)}</h2>
      <span class="badge ${badgeClass}">${escapeHtml(badgeText)}</span>
    </div>
    <p class="platformLead">${escapeHtml(content.lead)}</p>
    <h3>${escapeHtml(copy.stepsHeading)}</h3>
    <ol class="stepList">${steps}</ol>
    <h3>${escapeHtml(copy.troubleHeading)}</h3>
    <p class="troubleBox">${escapeHtml(content.trouble)}</p>
    <h3>${escapeHtml(copy.linksHeading)}</h3>
    <ul class="officialLinks">${links}</ul>
    <div class="promptCard">
      <div class="promptHead">
        <h3>${escapeHtml(copy.promptHeading)}</h3>
        <button type="button" class="copyBtn" data-cmd="copyPrompt" data-platform="${platform.id}" aria-label="${escapeHtml(copyButtonLabel)}">${escapeHtml(copy.copyButton)}</button>
      </div>
      <p class="promptNote">${escapeHtml(copy.promptNote)}</p>
      <pre class="promptText" id="prompt-${platform.id}">${escapeHtml(content.prompt)}</pre>
      <p class="copyStatus" id="status-${platform.id}" role="status" aria-live="polite" hidden></p>
      <div class="manualCopy" id="manual-${platform.id}" hidden>
        <textarea readonly aria-label="${escapeHtml(copy.manualCopyLabel + ' · ' + name)}">${escapeHtml(content.prompt)}</textarea>
      </div>
    </div>
    ${pager}
  </article>`
}

export function renderGuide({ lang = 'zh', brand, css, script, seo = '' }) {
  const copy = guideCopy[lang] || guideCopy.zh
  const homeHref = lang === 'en' ? routes.english : routes.home
  const switchHref = lang === 'en' ? routes.guide : routes.guideEnglish
  const switchLang = lang === 'en' ? 'zh-CN' : 'en'
  const inRoom = platforms.filter((p) => p.inRoom)
  const outside = platforms.filter((p) => !p.inRoom)
  const ordered = [...inRoom, ...outside]
  const cards = ordered
    .map((p, i) => renderPlatform(p, lang, copy, ordered[i - 1], ordered[i + 1]))
    .join('\n')
  return `<!doctype html>
<html lang="${copy.htmlLang}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#0e0c21" />
    <meta name="referrer" content="no-referrer" />
    <link rel="icon" type="image/svg+xml" href="${brand}" />
    <link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs Guide" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'none'"
    />
    <meta name="description" content="${escapeHtml(copy.description)}" />
    <title>${escapeHtml(copy.title)}</title>
    ${seo}
    <style>
${css}
    </style>
  </head>
  <body
    id="top"
    data-copied="${escapeHtml(copy.copiedStatus)}"
    data-manual="${escapeHtml(copy.manualCopyTitle)}"
  >
    <a class="skipLink" href="#guideMain">${escapeHtml(copy.skipNav)}</a>
    <header class="homeBar">
      <div class="brand">
        <a class="brandLink" href="${homeHref}" aria-label="KTV Tower">
          <span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>KTV Tower
        </a>
      </div>
      <a id="guideHome" href="${homeHref}">${escapeHtml(copy.homeLabel)}</a>
      <a id="guideLangSwitch" href="${switchHref}" hreflang="${switchLang}" lang="${switchLang}">${escapeHtml(copy.langLabel)}</a>
      <a id="guideLlms" href="/llms.txt">${escapeHtml(copy.llmsLabel)}</a>
    </header>
    <div class="guideShell">
      <section class="guideHero">
        <span class="eyebrow">${escapeHtml(copy.eyebrow)}</span>
        <h1>${escapeHtml(copy.heading)}</h1>
        <p>${escapeHtml(copy.intro)}</p>
      </section>
      <div class="guideLayout">
        <nav class="guideNav" aria-label="${escapeHtml(copy.navLabel)}">
          ${renderNavGroup(copy.inRoomGroup, inRoom, lang)}
          ${outside.length ? renderNavGroup(copy.outsideGroup, outside, lang) : ''}
        </nav>
        <main id="guideMain" class="guideContent">
          ${cards}
          <section class="agentCard" aria-labelledby="agentHeading">
            <h2 id="agentHeading">${escapeHtml(copy.agentSectionTitle)}</h2>
            <p>${escapeHtml(copy.agentSectionBody)} <a href="/llms.txt">/llms.txt</a></p>
          </section>
        </main>
      </div>
      <footer class="guideFoot">
        <span>KTV Tower</span>
        <a href="#top">${escapeHtml(copy.backToTop)}</a>
      </footer>
    </div>
    <script type="module" src="./${escapeHtml(script)}"></script>
  </body>
</html>
`
}
