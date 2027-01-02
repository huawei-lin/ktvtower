import { phoneLimit } from '../../shared/limits.js'
import { routes } from '../routes.js'

const englishPhoneCapacity = `${phoneLimit} ${phoneLimit === 1 ? 'phone' : 'phones'}`

export const homeCopy = {
  zh: {
    htmlLang: 'zh-CN',
    path: routes.home,
    title: 'KTV Tower - 免费在线卡拉 OK，和朋友一起唱',
    description: `无需安装，无需注册。手机扫码点歌，大屏同步播放，最多支持 ${phoneLimit} 部手机同时加入。`,
    updateReady: '新版本已就绪',
    reload: '重新加载',
    reloadTitle: '重新加载 KTV Tower',
    navGuide: '使用方法',
    navFaq: '常见问题',
    langLabel: 'English',
    langHref: routes.english,
    langTarget: 'en',
    eyebrow: ['免安装', '免注册', '一键开唱'],
    heroStart: '随时随地',
    heroJoin: '，',
    heroLead: '一起',
    heroEnd: '卡拉 OK',
    inviteFriends: '邀请朋友一起唱，最多可连接 ',
    phoneCapacity: `${phoneLimit} 部手机`,
    capacitySuffix: '',
    flowCreate: '电脑建房',
    flowJoin: '扫码加入',
    flowQueue: '手机点歌',
    flowSing: '大屏开唱',
    supports: '支持播放',
    subscription: '需订阅',
    premium: '需 Premium',
    createRoom: '创建房间',
    resumePhoneRoom: '恢复房间',
    homeHint: '电脑创建房间，手机扫码或通过邀请链接加入',
    mobileHint: '手机扫码或打开邀请链接加入。',
    mobileCreateHint: '只能在大屏设备上创建房间。',
    loadErrorButton: '重新加载',
    loadErrorHint: '点歌台加载失败，请检查网络后重试。',
    resumeButton: '回到房间',
    pausedHint: (roomNumber) => '房间 ' + roomNumber + ' 已暂停，手机仍可点歌。',
    busyButton: '重新进入',
    busyHint: '此浏览器已有房间，请切回原标签页。',
    privacyLink: '房间数据零留存 · 隐私说明',
    previewLabel: '交互预览',
    demoNow: '当前歌曲',
    demoNext: '下一首',
    demoConnected: '已连接',
    demoSearchPlaceholder: '搜歌名、歌手或拼音',
    demoEditionOriginal: '原唱',
    previewCaption: '点击歌名预览 MV 封面',
    previewSong: (title) => '预览 ' + title,
    previewing: '预览中',
    preview: '预览',
    guideTitle: '使用方法',
    guideSteps: [
      {
        title: '电脑创建房间',
        body: '创建后保持网页打开。可通过屏幕镜像或 HDMI 连接电视。',
      },
      {
        title: '手机扫码加入',
        body: '所有人共用一张二维码。首次加入时填写昵称，同一房间内不能重名。',
      },
      {
        title: '搜索与点歌',
        body: '输入歌名、歌手或拼音首字母，点「＋」加入歌单。在「播放」页调整顺序，点底栏中间的声波查看当前歌曲。',
      },
    ],
    faqTitle: '常见问题',
    faq: [
      {
        summary: '支持哪些音乐平台？',
        paragraphs: [
          'YouTube 提供可自动接歌的 MV。部分站点还支持 Apple Music（需房主登录有效订阅账号）。大屏「房间设置 → 音乐来源」会列出可用平台。点击「音乐平台指南」可在新标签页查看图文步骤。',
        ],
      },
      {
        summary: 'MV 无法播放怎么办？',
        paragraphs: [
          '浏览器拦截自动播放时，在大屏视频中点击播放。若平台限制所在地区或播放权限，请在手机上选择其他版本。',
        ],
      },
      {
        summary: '怎么发弹幕？',
        paragraphs: [
          '仅在播放 Apple Music 且房主允许互动时可用。播放 YouTube 时会显示灰色入口和原因。点手机底栏中央的声波按钮。直接点表情会播放特效。先点输入框就能组合文字和表情，点「发送」一起发出。只发同一种表情时，发得越多，特效越密集。弹幕带昵称在大屏上从右向左滚动，房主可在房间权限里关闭「允许互动」，同时停用弹幕、表情特效和音效。',
        ],
      },
      {
        summary: '可以同时开多个房间吗？',
        paragraphs: [
          '每台电脑可开一个房间。各房间的邀请、歌单和播放控制相互独立。刷新或关闭大屏网页会中断连接。',
        ],
      },
      {
        summary: '房间保留多久？',
        paragraphs: [
          '最后一次操作后保留 1 小时。使用原浏览器可恢复房间，自动播放和刷新不会续期。解散时立即删除本机记录。浏览器关闭期间过期的记录在下次打开时清除。',
        ],
      },
      {
        summary: '手机无法加入怎么办？',
        paragraphs: [
          '确认两台设备均已联网，大屏已打开并允许新成员加入。手机可使用 Wi-Fi 或移动网络。邀请失效时请扫描新码，房间号仅供核对。房主可在大屏「房间设置」里更换二维码。',
        ],
      },
      {
        id: 'privacy',
        summary: '房间数据零留存是什么意思？',
        headings: ['房间里的信息', '你的浏览器', '在线搜索与缓存', '第三方服务', '主动提交的反馈'],
        paragraphs: [
          '房间消息经加密转发。本站服务器不保存昵称、歌单、点歌历史或互动内容，也不建立用户档案。同一房间的成员能看到昵称和歌单。邀请链接含有房间密钥，请勿公开。',
          '房主的浏览器在本机保存房间密钥、歌单和播放进度。解散即清除，最后一次操作后 1 小时过期。若房主填写了自己的 YouTube API Key 或登录 Apple Music，均仅保存在本机浏览器，绝不上传服务器或同步给手机，且仅用于搜歌与本机播放，不读取个人歌单、资料库或听歌偏好。手机会记住昵称，重连凭据只在当前标签页暂存，收到解散或移除通知后清除。',
          '输入时只在本机筛选。点推荐、点「搜索」或按回车，大屏会直接或经本站接口将关键词发给搜索服务。固定推荐的结果可在大屏内存中复用一小时。推荐图片由 QQ 音乐提供，浏览器可缓存。本站临时缓存部分搜索的关键词和结果，供所有房间共用，不关联用户或房间。YouTube 搜索缓存有效期为 24 小时，Apple Music 为 6 小时，空结果的有效期更短。',
          '我们匿名统计连接次数与时长、搜索与播放结果（仅含音源与错误码）、歌词命中、限流和错误。统计项不含房间号、昵称、歌名、搜索词或邀请链接。Cloudflare 托管本站并中转加密消息，可能记录 IP 地址和连接时间，并可能提供无 Cookie 的页面访问统计。为防止滥用，本站按 IP 地址短时统计请求次数。启用建房保护时，大屏会保存有效期 24 小时的授权 Cookie。频繁创建或换码时可能加载 Cloudflare Turnstile，向其提供 IP 地址和浏览器信息。封面和播放平台可收到内容编号和 IP 地址。开启同步歌词后，大屏可能向 LRCLIB 发送歌名和歌手名。',
          '提交反馈后，正文和你选填的姓名、邮箱会保留在开发者邮箱中。反馈表单不会自动附上昵称或邀请链接。',
        ],
      },
    ],
    backToTop: '回到顶部 ↑',
  },
  en: {
    htmlLang: 'en',
    path: routes.english,
    title: 'KTV Tower - Free Online Karaoke with Friends',
    description: `Sing karaoke with friends on the big screen. Scan the QR code to queue songs from up to ${englishPhoneCapacity} per room. No install or sign-up required.`,
    updateReady: 'Update ready',
    reload: 'Reload',
    reloadTitle: 'Reload KTV Tower',
    navGuide: 'How it works',
    navFaq: 'FAQ',
    langLabel: '中文',
    langHref: routes.home,
    langTarget: 'zh-CN',
    eyebrow: ['No install', 'No sign-up', 'One-click karaoke'],
    heroStart: 'Karaoke',
    heroJoin: ' with friends, ',
    heroLead: '',
    heroEnd: 'anytime, anywhere',
    inviteFriends: 'Invite friends · Up to ',
    phoneCapacity: englishPhoneCapacity,
    capacitySuffix: ' per room',
    flowCreate: 'Create a room',
    flowJoin: 'Scan to join',
    flowQueue: 'Queue songs',
    flowSing: 'Sing together',
    supports: 'Playback',
    subscription: 'Subscription required',
    premium: 'Premium required',
    createRoom: 'Create Room',
    resumePhoneRoom: 'Resume room',
    homeHint: 'Create a room on desktop; join on phones via QR code or invite link',
    mobileHint: 'Scan the QR code or open an invite link to join.',
    mobileCreateHint: 'Create rooms on a large-screen device only.',
    loadErrorButton: 'Reload',
    loadErrorHint: 'Failed to load the room. Check your connection and try again.',
    resumeButton: 'Return to room',
    pausedHint: (roomNumber) => 'Room ' + roomNumber + ' is paused. Phones can still add songs.',
    busyButton: 'Try again',
    busyHint: 'A room is already open in this browser. Switch back to its tab.',
    privacyLink: 'Zero Room Data Retention · Privacy',
    previewLabel: 'Interactive preview',
    demoNow: 'Now playing',
    demoNext: 'Up next',
    demoConnected: 'Connected',
    demoSearchPlaceholder: 'Title, artist or pinyin',
    demoEditionOriginal: 'Original',
    previewCaption: 'Click a song to preview its MV cover',
    previewSong: (title) => 'Preview ' + title,
    previewing: 'Previewing',
    preview: 'Preview',
    guideTitle: 'How it works',
    guideSteps: [
      {
        title: 'Create a room on desktop',
        body: 'Keep the page open after creating a room. Mirror your screen or connect via HDMI to a TV.',
      },
      {
        title: 'Scan with phones to join',
        body: 'Everyone scans the same QR code. Choose a nickname the first time you join. Names must be unique within a room.',
      },
      {
        title: 'Search and queue songs',
        body: 'Search by title, artist, or initials, then tap "+" to queue. Reorder songs in Playing. Tap the center waveform to see what’s playing.',
      },
    ],
    faqTitle: 'FAQ',
    faq: [
      {
        summary: 'Which music platforms are supported?',
        paragraphs: [
          'YouTube provides MVs that advance the queue automatically. Some sites also offer Apple Music (requires the host to sign in with an active subscription). Check Room Settings → Music Sources on the big screen for available platforms. Open the Music platform guide in a new tab for illustrated steps.',
        ],
      },
      {
        summary: "What if an MV won't play?",
        paragraphs: [
          'If the browser blocks autoplay, click play inside the big-screen video. If a platform restricts playback by region or permissions, choose another version on your phone.',
        ],
      },
      {
        summary: 'How do I send live comments?',
        paragraphs: [
          'Live comments and emoji reactions are available only during Apple Music playback when the host allows interactions. During YouTube playback, the controls are disabled with an explanation. Tap the waveform in the middle of the bottom bar. Tap an emoji to react, or tap the field first to combine text and emoji, then tap Send. Repeating one emoji on its own makes the effect denser. Comments scroll right to left with your nickname. The host can turn off Allow interactions in room permissions to stop comments, emoji effects and sounds.',
        ],
      },
      {
        summary: 'Can multiple rooms run at the same time?',
        paragraphs: [
          'Each computer can host one room. Invitations, queues, and playback controls are independent per room. Refreshing or closing the big-screen page interrupts the connection.',
        ],
      },
      {
        summary: 'How long is a room kept?',
        paragraphs: [
          'Rooms are kept for 1 hour after the last user action. You can resume in the same browser; autoplay and page refreshes do not extend the expiry. Dissolving a room immediately deletes the local record. Rooms that expire while the browser is closed are cleared on the next visit.',
        ],
      },
      {
        summary: "What if a phone can't join?",
        paragraphs: [
          'Make sure both devices are online and the big screen is open and accepting new members. Phones can use Wi-Fi or cellular data. If an invitation has expired, scan the new QR code—the room number is for verification only. The host can replace the QR code in Room settings on the big screen.',
        ],
      },
      {
        id: 'privacy',
        summary: 'What does zero room data retention mean?',
        headings: [
          'In your room',
          'On your devices',
          'Search and caching',
          'Third-party services',
          'Feedback you send',
        ],
        paragraphs: [
          'Our servers relay encrypted room messages without saving nicknames, queues, song history or reactions. We don’t build user profiles. People in your room can see nicknames and the queue. Keep invite links private because they contain the room key.',
          'The host browser saves the room key, queue and playback position locally. Dissolving the room clears this record. It expires 1 hour after the last user action. Any optional YouTube API key or Apple Music sign-in stays in the host browser only, is never sent to our server or phones, and is used only for search and local playback without reading your library, playlists, or listening preferences. Your phone remembers your nickname. The reconnect token stays in the current tab and is cleared when the phone receives a room closure or removal notice.',
          'Typing filters songs locally. When you select a recommendation, tap Search or press Enter, the big screen sends keywords to search providers directly or through our API. The host can reuse results for preset recommendations in memory for one hour. Your browser can cache recommendation images from QQ Music. Our shared cache stores keywords and some search results without linking them to a person or room. YouTube results are cached for 24 hours and Apple Music results for 6 hours. Empty results expire sooner.',
          'We record anonymous counts and durations for connections, search and playback outcomes (source and error code only), lyrics hits, rate limits and errors. These metrics exclude room numbers, nicknames, song titles, queries and invitations. Cloudflare hosts the site, relays encrypted messages (and may log IP addresses and connection times), and may provide cookie-free page visit analytics. We briefly count requests by IP address to limit abuse. Optional room protection sets a 24-hour authorization cookie on the big screen. Frequent room creation or QR changes may load Cloudflare Turnstile, which can receive your IP address and browser information. Cover and playback providers can receive content IDs and IP addresses. With synced lyrics enabled, the big screen may send the song title and artist to LRCLIB.',
          'The developer’s inbox keeps the message and any name or email address you choose to include. The form does not automatically attach your nickname or invite link.',
        ],
      },
    ],
    backToTop: 'Back to top ↑',
  },
}

export function pageLang() {
  return document.documentElement.lang?.toLowerCase().startsWith('en') ? 'en' : 'zh'
}

const escapeHtml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

export function renderHome(template, lang = 'zh') {
  const t = homeCopy[lang] || homeCopy.zh
  const values = {
    htmlLang: t.htmlLang,
    title: t.title,
    description: t.description,
    updateReady: t.updateReady,
    reloadTitle: t.reloadTitle,
    reload: t.reload,
    navGuide: t.navGuide,
    navFaq: t.navFaq,
    langHref: t.langHref,
    langTarget: t.langTarget,
    langLabel: t.langLabel,
    eyebrow0: t.eyebrow[0],
    eyebrow1: t.eyebrow[1],
    eyebrow2: t.eyebrow[2],
    heroStart: t.heroStart,
    heroJoin: t.heroJoin,
    heroLead: t.heroLead,
    heroEnd: t.heroEnd,
    inviteFriends: t.inviteFriends,
    phoneCapacity: t.phoneCapacity,
    capacitySuffix: t.capacitySuffix,
    flowCreate: t.flowCreate,
    flowJoin: t.flowJoin,
    flowQueue: t.flowQueue,
    flowSing: t.flowSing,
    supports: t.supports,
    subscription: t.subscription,
    premium: t.premium,
    createRoom: t.createRoom,
    resumePhoneRoom: t.resumePhoneRoom,
    homeHint: t.homeHint,
    privacyLink: t.privacyLink,
    previewLabel: t.previewLabel,
    demoNow: t.demoNow,
    demoNext: t.demoNext,
    demoConnected: t.demoConnected,
    demoSearchPlaceholder: t.demoSearchPlaceholder,
    previewCaption: t.previewCaption,
    guideTitle: t.guideTitle,
    faqTitle: t.faqTitle,
    backToTop: t.backToTop,
  }
  t.guideSteps.forEach((step, i) => {
    values['stepTitle' + i] = step.title
    values['stepBody' + i] = step.body
  })
  t.faq.forEach((item, i) => {
    values['faqSummary' + i] = item.summary
    item.headings?.forEach((text, j) => {
      values['faqHeading' + i + '_' + j] = text
    })
    item.paragraphs.forEach((text, j) => {
      values['faqBody' + i + '_' + j] = text
    })
  })
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw Error('Missing home copy key: ' + key)
    return escapeHtml(values[key])
  })
}

export function applyHomeLang(lang) {
  const t = homeCopy[lang] || homeCopy.zh
  document.documentElement.lang = t.htmlLang
  document.title = t.title
  const desc = document.querySelector('meta[name="description"]')
  if (desc) desc.content = t.description
  const update = document.getElementById('update')
  if (update) {
    const label = update.querySelector('span')
    const button = document.getElementById('upgrade')
    if (label) label.textContent = t.updateReady
    if (button) {
      button.textContent = t.reload
      button.title = t.reloadTitle
    }
  }
  const home = document.getElementById('home')
  if (!home) return
  const set = (selector, text) => {
    const el = home.querySelector(selector)
    if (el) el.textContent = text
  }
  set('.homeBar a[href="#guide"]', t.navGuide)
  set('.homeBar a[href="#faq"]', t.navFaq)
  const switcher = document.getElementById('langSwitch')
  if (switcher) {
    switcher.textContent = t.langLabel
    switcher.setAttribute('href', t.langHref)
    switcher.setAttribute('hreflang', t.langTarget)
    switcher.setAttribute('lang', t.langTarget)
  }
  home.querySelectorAll('[data-t]').forEach((el) => {
    const key = el.dataset.t
    if (key.startsWith('eyebrow')) el.textContent = t.eyebrow[Number(key.slice(7))]
    else if (key in t) el.textContent = t[key]
  })
  const preview = home.querySelector('.homePreview')
  if (preview) preview.setAttribute('aria-label', t.previewLabel)
  set('#guide h2', t.guideTitle)
  home.querySelectorAll('#guide li').forEach((li, i) => {
    const step = t.guideSteps[i]
    if (!step) return
    li.querySelector('h3').textContent = step.title
    li.querySelector('p').textContent = step.body
  })
  set('#faq h2', t.faqTitle)
  home.querySelectorAll('#faq details').forEach((details, i) => {
    const item = t.faq[i]
    if (!item) return
    details.querySelector('summary').textContent = item.summary
    details.querySelectorAll('h3').forEach((h, j) => {
      h.textContent = item.headings[j]
    })
    details.querySelectorAll('p').forEach((p, j) => {
      if (item.paragraphs[j] !== undefined) p.textContent = item.paragraphs[j]
    })
  })
  set('.homeBottom a', t.backToTop)
}
