// Public documentation only. Room state, credentials and invitation data never enter this page.

export const guideCopy = {
  zh: {
    htmlLang: 'zh-CN',
    title: '音乐平台指南 · KTV Tower',
    description:
      'KTV Tower 房间内音乐来源（YouTube MV、Apple Music）图文配置步骤、常见问题与安全 Agent 提示词。',
    homeLabel: '返回首页',
    langLabel: 'English',
    llmsLabel: 'Agent 文档 (/llms.txt)',
    skipNav: '跳到正文',
    eyebrow: '房主与维护者指南 · 公开文档',
    heading: '音乐平台指南',
    intro:
      '在独立标签页查看各平台配置步骤与截图，原房间播放不会中断。页面不读取房间邀请、歌单或任何密钥；所有登录、授权与填写密钥操作均由本人完成。',
    navLabel: '平台目录',
    inRoomGroup: '房间内可用',
    outsideGroup: '站外使用',
    inRoomBadge: '房间内播放',
    outsideBadge: '仅站外使用',
    stepsHeading: '操作步骤',
    troubleHeading: '常见问题与限制',
    linksHeading: '官方资料',
    promptHeading: '复制给浏览器 Agent 的提示词',
    promptNote:
      '提示词仅用于公开页面核对与操作指引。登录、扫码、付款、授权以及填写或查看密钥与邀请链接，均需本人完成。',
    copyButton: '复制提示词',
    copiedStatus: '已复制到剪贴板',
    manualCopyTitle: '复制失败，请手动全选复制下方提示词',
    manualCopyLabel: '手动复制提示词',
    backToTop: '返回顶部',
    prevDoc: '上一篇',
    nextDoc: '下一篇',
    agentSectionTitle: 'Agent 与自动化访问说明',
    agentSectionBody:
      '本页无需 JavaScript 即可读取全部平台步骤与固定锚点。面向浏览器的完整控件与状态约定请查看',
  },
  en: {
    htmlLang: 'en',
    title: 'Music Platform Guide · KTV Tower',
    description:
      'Illustrated setup steps, official links, troubleshooting and safe browser-agent prompts for KTV Tower music sources (YouTube MV, Apple Music).',
    homeLabel: 'Homepage',
    langLabel: '中文',
    llmsLabel: 'Agent docs (/llms.txt)',
    skipNav: 'Skip to content',
    eyebrow: 'Host & operator guide · Public documentation',
    heading: 'Music Platform Guide',
    intro:
      'Read illustrated setup steps in a separate tab without interrupting room playback. This page never accesses room invitations, queues or keys; sign-in, authorization and entering keys are always completed by you.',
    navLabel: 'Platforms',
    inRoomGroup: 'Available in rooms',
    outsideGroup: 'Outside KTV Tower',
    inRoomBadge: 'In-room playback',
    outsideBadge: 'Outside app only',
    stepsHeading: 'Steps',
    troubleHeading: 'Troubleshooting & limits',
    linksHeading: 'Official references',
    promptHeading: 'Prompt for a browser agent',
    promptNote:
      'Use this prompt for public page checks and step guidance. Always handle sign-in, QR scans, payments, consent, API keys and invite links yourself.',
    copyButton: 'Copy prompt',
    copiedStatus: 'Copied to clipboard',
    manualCopyTitle: 'Clipboard blocked. Select and copy the prompt below manually.',
    manualCopyLabel: 'Manual prompt copy',
    backToTop: 'Back to top',
    prevDoc: 'Previous',
    nextDoc: 'Next',
    agentSectionTitle: 'Agent & automation access',
    agentSectionBody:
      'Every section and anchor on this page works without JavaScript. For site-wide interactive control labels, states and safety rules, see',
  },
}

export const platforms = [
  {
    id: 'youtube',
    name: { zh: 'YouTube MV', en: 'YouTube MV' },
    inRoom: true,
    provider: 'yt',
    links: [
      [
        '启用 YouTube Data API v3',
        'Enable YouTube Data API v3',
        'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
      ],
      [
        '密钥限制说明',
        'API key restrictions',
        'https://cloud.google.com/api-keys/docs/add-restrictions-api-keys',
      ],
      [
        '查询配额说明',
        'Search quota cost',
        'https://developers.google.com/youtube/v3/determine_quota_cost',
      ],
      [
        'YouTube 开发者政策',
        'YouTube developer policies',
        'https://developers.google.com/youtube/terms/developer-policies',
      ],
    ],
    zh: {
      lead: '直接点歌无需申请 Key。只有需要搜冷门/新歌或维护自己独立站点的人，才需要免费配置 YouTube Data API v3 Key。',
      steps: [
        {
          title: '先试内置搜索（无需密钥）',
          body: '在大屏打开「房间设置 → 音乐来源」，确认已勾选 YouTube。朋友扫码后，在手机输入歌名或歌手点「搜索」，选带 YouTube MV 标签的版本点右侧加号即可。',
          image: 'yt-sources-zh.png',
          alt: '房间设置中的「音乐来源」界面，显示已勾选 YouTube 以及可展开的扩展搜索入口',
          caption: '大屏「房间设置 → 音乐来源」· 默认已勾选 YouTube，无需申请 Key 即可点歌。',
        },
        {
          title: '确认是否需要扩展搜索',
          body: '内置曲库和公开目录能找到想唱的版本，就可以停在这里。需要搜全网冷门歌、刚出的新歌或伴奏时，再按下面步骤免费申请（Google 免费送 10,000 点/天，命中 24 小时缓存不扣额度，用完自动回退公开目录，不扣费）。自建站点请先问维护者是否已配置服务端搜索。',
        },
        {
          title: '打开 Google Cloud 并启用 YouTube Data API v3',
          body: '登录 Google 账号后点下方直达链接。首次接入先在顶部项目选择器新建单个项目（已有项目直接复用，不要轮换多个项目增加配额），然后点击蓝色「启用」按钮，等待约 5 秒生效。',
          links: [
            [
              '新建 Google Cloud 项目（首次使用）',
              'https://console.cloud.google.com/projectcreate',
            ],
            [
              '启用 YouTube Data API v3',
              'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
            ],
          ],
          image: 'yt-gcp-enable-zh.png',
          alt: 'Google Cloud Console 启用 YouTube Data API v3 示意图，标注了顶部项目选择器与蓝色启用按钮',
          caption: '示意图 · ① 在顶部选定或新建单个项目 → ② 点击「启用」。',
        },
        {
          title: '创建 API 密钥并限制仅用于 YouTube Data API v3',
          body: '打开下方「凭据」页面，点顶部「+ 创建凭据」→ 选择「API 密钥」，复制生成的 AIza... 密钥。接着点击该密钥名称进入编辑页，在「API 限制」中选「限制密钥」并仅勾选 YouTube Data API v3，点击「保存」。注意：本站请求不发送来源页（Referer），若网站限制导致浏览器请求被拒，请保留限制并改由自建维护者配置服务端环境变量 YOUTUBE_API_KEY。',
          links: [
            ['打开 API 和服务 → 凭据', 'https://console.cloud.google.com/apis/credentials'],
            [
              'Google 密钥限制官方文档',
              'https://cloud.google.com/api-keys/docs/add-restrictions-api-keys',
            ],
          ],
          image: 'yt-gcp-key-zh.png',
          alt: 'Google Cloud Console 凭据页创建 API 密钥并将 API 限制为 YouTube Data API v3 的标注示意图',
          caption: '示意图 · ① 创建并复制 API 密钥 → ② API 限制只勾 YouTube Data API v3 → ③ 保存。',
        },
        {
          title: '回到 KTV Tower 原大屏标签页粘贴保存',
          body: '切回原大屏标签页，在「房间设置 → 音乐来源」中展开「扩展 YouTube 搜索（可选）」，本人粘贴刚刚复制的密钥并点「保存」（仅存本机浏览器，不上传服务器；自建服务端密钥请只放在环境变量中，勿在公共电脑保存）。',
          image: 'youtube-zh.png',
          alt: '房间设置中展开后的「扩展 YouTube 搜索（可选）」界面，包含密钥输入框、保存按钮和图文指南链接',
          caption: '大屏设置 · 展开后粘贴密钥并点击「保存」。',
        },
        {
          title: '核对「已启用」状态与实际搜索配额',
          body: '保存后会显示「已启用」与「清除」按钮。用手机明确搜索一首新歌确认出现更多 YouTube 结果，并可在下方配额页查看每日用量。常规和伴奏版本可能各消耗一次搜索配额。要停用时点「清除」，再按需在凭据页撤销该密钥。',
          links: [
            [
              '查看 YouTube Data API v3 每日配额用量',
              'https://console.cloud.google.com/apis/api/youtube.googleapis.com/quotas',
            ],
          ],
          image: 'yt-enabled-zh.png',
          alt: '房间设置中保存本机 YouTube API Key 后的已启用状态，显示绿色提示与清除按钮',
          caption: '大屏设置 · 密钥生效后显示已启用状态，可随时点击「清除」移除本机密钥。',
        },
      ],
      trouble:
        '没有新结果时，核对所选项目、接口启用状态、密钥限制和剩余配额。配额不足仍可用内置曲库。若视频不能播放，先在大屏点播放，或换一个可嵌入的版本。为遵守 YouTube 播放器规则，YouTube 播放期间弹幕和表情互动不可用。',
      prompt:
        '【背景】我正在使用 KTV Tower（免安装网页卡拉 OK，公开站点 https://ktvtower.com ，开源仓库 https://github.com/huawei-lin/ktvtower ）。大屏页面在 /screen，手机点歌页在 /remote，公开文档见 /music-guide 与 /llms.txt。KTV Tower 默认内置曲库与公开目录可直接播 YouTube MV，无需 API Key；扩展 YouTube 搜索仅用于自建部署或冷门/新歌搜索，使用 Google Cloud 免费的 YouTube Data API v3 Key（10,000 点/天），可保存在大屏浏览器本地（/screen → 房间设置 #settings → 音乐来源 → 展开「扩展 YouTube 搜索（可选）」#ytKeySummary → 输入 #ytKey → 点保存 #saveYtKey），或由自建维护者写入服务端环境变量 YOUTUBE_API_KEY。\n\n【任务】\n1. 先问我当前访问的是官方站点还是自建部署，并帮我确认是否真的需要扩展 YouTube 搜索（默认搜索够用即可停止）。\n2. 若我确认要配置，请带我一步步完成：打开 https://console.cloud.google.com/apis/library/youtube.googleapis.com → 选择或新建单个项目 → 启用 YouTube Data API v3 → 在「API 和服务 → 凭据」创建 API 密钥 → 将 API 限制为仅限 YouTube Data API v3（浏览器密钥按需限制网站；若本站不发送 Referer 导致被拒，提示改配服务端 YOUTUBE_API_KEY）。\n3. 完成后指导我回到原 KTV Tower 大屏标签页粘贴保存，并在手机端实际搜一首歌核对结果与 Google Cloud 配额。\n\n【安全边界】所有登录、验证、创建/复制/粘贴 API Key 及操作 Google Cloud 控制台均由我本人完成；请勿代建多余项目、放宽密钥限制，也不要读取、记录、截屏或转发任何 API Key、账号信息或房间邀请链接。',
    },
    en: {
      lead: 'Start singing without a key. Expanded search is optional when you need obscure/new tracks or maintain your own deployment.',
      steps: [
        {
          title: 'Try the built-in catalog first (no key needed)',
          body: 'Open Room settings → Music sources on the big screen and confirm YouTube is checked. Join by phone, enter a title or artist, tap Search, choose a YouTube MV version and tap the plus button.',
          image: 'yt-sources-en.png',
          alt: 'Music sources section in Room settings showing YouTube checked and the expandable YouTube search toggle',
          caption: 'Room settings → Music sources · YouTube works out of the box with no API key.',
        },
        {
          title: 'Decide whether you need expanded search',
          body: 'If you already found the version you wanted, stop here. For obscure tracks, brand-new releases or rare karaoke versions, continue below for a free YouTube Data API v3 key (10,000 free units/day, cached hits cost 0, automatic fallback with no charges). On a self-hosted site, check first whether server search is already configured.',
        },
        {
          title: 'Open Google Cloud and enable YouTube Data API v3',
          body: 'Sign in to Google and open the direct links below. Select the existing project for this client—create a new project only for a first setup (never rotate projects to increase quota)—then click the blue ENABLE button and wait ~5 seconds.',
          links: [
            [
              'Create a Google Cloud project (first-time setup)',
              'https://console.cloud.google.com/projectcreate',
            ],
            [
              'Enable YouTube Data API v3',
              'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
            ],
          ],
          image: 'yt-gcp-enable-en.png',
          alt: 'Annotated Google Cloud Console illustration highlighting the project selector and blue ENABLE button for YouTube Data API v3',
          caption: 'Illustration · ① Select or create one project → ② Click ENABLE.',
        },
        {
          title: 'Create an API key and restrict it to YouTube Data API v3',
          body: 'Open Credentials below, click + CREATE CREDENTIALS → API key, and copy the AIza... key. Then click the key name to edit it, choose Restrict key under API restrictions, check only YouTube Data API v3, and click SAVE. Because this app omits Referer headers, if website referrer restrictions reject browser calls, keep the restrictions and configure a server-side YOUTUBE_API_KEY instead.',
          links: [
            [
              'Open APIs & Services → Credentials',
              'https://console.cloud.google.com/apis/credentials',
            ],
            [
              'Google API key restrictions guide',
              'https://cloud.google.com/api-keys/docs/add-restrictions-api-keys',
            ],
          ],
          image: 'yt-gcp-key-en.png',
          alt: 'Annotated Google Cloud Console Credentials illustration showing API key creation and restricting API access to YouTube Data API v3',
          caption:
            'Illustration · ① Create & copy API key → ② Restrict strictly to YouTube Data API v3 → ③ Save.',
        },
        {
          title: 'Save in your original KTV Tower big-screen tab',
          body: 'Return to your KTV Tower big-screen tab, open Room settings → Music sources, expand Expand YouTube search (optional), paste the restricted browser key yourself and click Save. Local keys stay in this browser only; keep server keys in server environment variables and avoid saving on shared computers.',
          image: 'youtube-en.png',
          alt: 'Expanded YouTube search section in Room settings showing the password input, Save button and guide link',
          caption: 'Room settings · Expand this section, paste your key, and click Save.',
        },
        {
          title: 'Verify Enabled status and quota usage',
          body: 'After saving, the section shows Enabled and a Clear button. Search a new song on a phone to confirm expanded YouTube results and check daily usage in Google Cloud Quotas below. Regular and karaoke searches can each consume quota. Click Clear to disable locally, and revoke the key in Credentials if no longer needed.',
          links: [
            [
              'Check YouTube Data API v3 daily quota usage',
              'https://console.cloud.google.com/apis/api/youtube.googleapis.com/quotas',
            ],
          ],
          image: 'yt-enabled-en.png',
          alt: 'Expanded YouTube search section in Room settings after saving a local key, showing Enabled status and Clear button',
          caption: 'Room settings · Active local key state with a one-click Clear button.',
        },
      ],
      trouble:
        'Check your project, API enablement, restrictions and remaining quota. The built-in catalog still works when quota runs out. If playback fails, click play on the big screen or choose another embeddable version. Interactions are disabled during YouTube playback to follow YouTube player rules.',
      prompt:
        '[Context] I am using KTV Tower (a no-install web karaoke app; public site: https://ktvtower.com , repo: https://github.com/huawei-lin/ktvtower ). The host big screen is /screen, phone remote is /remote, and public docs/control references live at /music-guide-en and /llms.txt. Default YouTube MV playback works with no API key. Expanded YouTube search is optional (for obscure/new tracks or self-hosted deployments) using a free Google Cloud YouTube Data API v3 key (10,000 units/day), saved either locally in the host browser (/screen → Room settings #settings → Music sources → expand "Expand YouTube search (optional)" #ytKeySummary → paste into #ytKey → click Save #saveYtKey) or server-side via YOUTUBE_API_KEY.\n\n[Task]\n1. Ask whether I am using the public site or my own deployment and confirm whether default search is already enough.\n2. If I want expanded search, guide me step by step through https://console.cloud.google.com/apis/library/youtube.googleapis.com : select or create one project, enable YouTube Data API v3, create an API key under APIs & Services → Credentials, and restrict it strictly to YouTube Data API v3 (note: KTV Tower omits Referer headers, so if website referrer restrictions reject browser calls, keep restrictions and guide me to set server-side YOUTUBE_API_KEY instead).\n3. Guide me back to the original KTV Tower big-screen tab to save the key and verify a real search from a phone plus Google Cloud quota usage.\n\n[Safety boundaries] I will personally handle all sign-ins, verification, creating/copying/pasting API keys, and console changes. Never create extra projects, weaken key restrictions, or read, log, screenshot, or share any API key, account data, or room invite link.',
    },
  },
  {
    id: 'apple',
    name: { zh: 'Apple Music', en: 'Apple Music' },
    inRoom: true,
    provider: 'am',
    links: [['Apple Music 官方帮助', 'Apple Music support', 'https://support.apple.com/music']],
    zh: {
      lead: '仅在站点已配置 Apple Music 时可用。只有房主需要有效订阅，朋友无需登录，也不用申请开发者密钥。',
      steps: [
        {
          title: '在大屏检查入口',
          body: '打开「房间设置 → 音乐来源」。如果没有 Apple Music 一行，请联系站点维护者，手机端无法开启。',
          image: 'apple-zh.png',
          alt: '房间设置中的 Apple Music 音乐来源一行，右侧显示登录按钮',
          caption: '大屏设置 · 在 Apple Music 右侧点「登录」。',
        },
        {
          title: '由房主本人授权并选择搜索语言',
          body: '在 Apple 弹出的窗口中本人登录并确认授权。回到设置，确认显示「已登录 Apple Music」且来源已勾选，再按需选择「Apple Music 搜索语言」。',
          links: [['检查 Apple Music 网页端订阅状态', 'https://music.apple.com']],
          image: 'apple-signed-in-zh.png',
          alt: '房间设置中已登录 Apple Music 后的界面，显示已勾选来源、Apple Music 搜索语言下拉框和退出按钮',
          caption: '大屏设置 · 授权成功后可勾选来源、选择搜索语言或点击退出。',
        },
        {
          title: '从手机点一首歌',
          body: '搜索歌名，核对歌手和 Apple Music 标签再点加号。听到完整歌曲后，打开手机「歌词」页。若房主已开启「允许互动」，可在「当前播放」发弹幕或表情。',
        },
        {
          title: '离开共享电脑前退出',
          body: '回到大屏设置，点「退出 Apple Music」，确认恢复「登录」入口。取消勾选来源只影响之后的搜索。',
        },
      ],
      trouble:
        '未出现登录窗口时检查浏览器弹窗拦截设置。若只能试听片段，请核对 Apple 账号和订阅状态。没有同步歌词时，检查「LRCLIB 同步歌词」开关与歌曲版本，部分录音暂无匹配的时间轴。',
      prompt:
        '【背景】我正在使用 KTV Tower（免安装网页卡拉 OK，公开站点 https://ktvtower.com ，开源仓库 https://github.com/huawei-lin/ktvtower ）。大屏页面在 /screen，手机点歌页在 /remote，公开文档见 /music-guide 与 /llms.txt。KTV Tower 的 Apple Music 功能由服务端签发 MusicKit Developer Token（自建站点需配置 APPLE_TEAM_ID / APPLE_KEY_ID / APPLE_PRIVATE_KEY；官方站已配好），房主只需在大屏登录自己已订阅的 Apple Music 账号即可全曲播放并联动 LRCLIB 同步歌词与弹幕互动，房间内手机无需登录 Apple Music。\n\n【任务】\n1. 先问我当前是作为普通房主直接登录，还是自建站点维护者需要配置 Apple Developer MusicKit 密钥。\n2. 普通房主流程：指导我打开大屏 /screen → 房间设置（#settings）→ 音乐来源，确认是否显示 Apple Music（若无说明该站点未配置），检查浏览器弹窗拦截设置，由我本人点击「登录」（#appleLogin）完成 Apple 官方授权；授权后确认 #sourceAM 已勾选并按需选择「Apple Music 搜索语言」（#appleLang），再在手机搜索并点歌验证完整播放与同步歌词。\n3. 若是自建站点维护者：按 KTV Tower 文档指导我在 Apple Developer 创建 MusicKit Media ID 与 .p8 私钥，并把 APPLE_TEAM_ID、APPLE_KEY_ID、APPLE_PRIVATE_KEY 配进服务端环境变量（不提交到 Git）。\n\n【安全边界】所有 Apple 登录、双重认证、订阅操作、.p8 私钥生成与环境变量填写均由我本人完成；请勿购买或变更订阅，不要读取、记录、截屏或转发任何私钥、账号信息或房间邀请链接。',
    },
    en: {
      lead: 'Available on sites configured for Apple Music. Only the host needs an active subscription; guests need no account or developer key.',
      steps: [
        {
          title: 'Find the source on the big screen',
          body: 'Open Room settings → Music sources on the big screen. If the Apple Music row is missing, contact your site operator. Phones cannot enable it.',
          image: 'apple-en.png',
          alt: 'Apple Music source row in Room settings with a Sign in button on the right',
          caption: 'Room settings · Choose Sign in next to Apple Music.',
        },
        {
          title: 'Authorize as the host and pick a search language',
          body: 'Sign in and confirm access yourself in the Apple popup window. Back in settings, verify the signed-in status and source checkbox, then pick your preferred Apple Music search language.',
          links: [['Check Apple Music web subscription status', 'https://music.apple.com']],
          image: 'apple-signed-in-en.png',
          alt: 'Room settings after signing in to Apple Music, showing the checked source toggle, search language selector and Sign out button',
          caption:
            'Room settings · Signed-in state with source toggle, search language selector and Sign out.',
        },
        {
          title: 'Request a song by phone',
          body: 'Search a title, check the artist and Apple Music badge, then tap plus. Once full playback starts, open Lyrics on your phone. When Allow interactions is enabled, you can also send live comments and emoji in Now Playing.',
        },
        {
          title: 'Sign out on shared computers',
          body: 'In Room settings, click Sign out of Apple Music and verify that Sign in returns. Unchecking the source affects future searches only.',
        },
      ],
      trouble:
        'Check browser popup permissions if the sign-in window does not appear. If only short previews play, check your Apple account and subscription status. If synced lyrics do not appear, check the LRCLIB toggle and track version—some recordings have no matching timestamps.',
      prompt:
        '[Context] I am using KTV Tower (a no-install web karaoke app; public site: https://ktvtower.com , repo: https://github.com/huawei-lin/ktvtower ). The host big screen is /screen, phone remote is /remote, and public docs/control references live at /music-guide-en and /llms.txt. Apple Music in KTV Tower uses server-signed MusicKit developer tokens (already configured on the public site; self-hosted sites need APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY). Only the host needs an active Apple Music subscription on the big screen for full-track playback, LRCLIB synced lyrics, and live interactions; guest phones need no Apple Music account.\n\n[Task]\n1. Ask whether I am a host signing in on a configured site, or a self-hosted maintainer setting up Apple Developer MusicKit credentials.\n2. Host flow: guide me to open /screen → Room settings (#settings) → Music sources, check whether Apple Music is shown, remind me to allow browser popups, let me personally click Sign in (#appleLogin) to complete Apple authorization, then confirm #sourceAM is checked, set "Apple Music search language" (#appleLang), and test queueing a track from a phone with synced lyrics.\n3. Self-hosted maintainer flow: guide me to create a MusicKit Media ID and .p8 private key in Apple Developer and configure APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY as server secrets (never committed to git).\n\n[Safety boundaries] I will personally handle all Apple sign-ins, 2FA, subscriptions, .p8 key handling, and server secrets. Never purchase/modify subscriptions or read, log, screenshot, or share private keys, account data, or room invite links.',
    },
  },
]
