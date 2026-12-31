// Public documentation only. Room state, credentials and invitation data never enter this page.
const neteaseDoc = 'https://developer.music.163.com/st/developer/document?docId='

export const guideCopy = {
  zh: {
    htmlLang: 'zh-CN',
    title: '音乐平台指南 · KTV Tower',
    description:
      'KTV Tower 房间内可用音乐来源（YouTube MV、Apple Music、Jamendo）与站外平台（Spotify、QQ 音乐、网易云音乐）图文配置步骤、常见问题与安全 Agent 提示词。',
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
    agentSectionTitle: 'Agent 与自动化访问说明',
    agentSectionBody:
      '本页无需 JavaScript 即可读取全部平台步骤与固定锚点。面向浏览器的完整控件与状态约定见公开的 /llms.txt。',
  },
  en: {
    htmlLang: 'en',
    title: 'Music Platform Guide · KTV Tower',
    description:
      'Illustrated setup steps, official links, troubleshooting and safe browser-agent prompts for in-room KTV Tower sources (YouTube MV, Apple Music, Jamendo) and outside-app platforms (Spotify, QQ Music, NetEase Cloud Music).',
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
    agentSectionTitle: 'Agent & automation access',
    agentSectionBody:
      'Every section and anchor on this page works without JavaScript. For site-wide interactive control labels, states and safety rules, read /llms.txt.',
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
      lead: '直接点歌无需申请 Key。只有维护自己独立站点的人，才需要考虑扩展搜索。',
      steps: [
        {
          title: '先试内置搜索',
          body: '在大屏打开「房间设置 → 音乐来源」，勾选 YouTube。朋友扫码后，在手机输入歌名或歌手，点「搜索」。选带 YouTube MV 标签的版本，点右侧加号。',
        },
        {
          title: '确认是否需要扩展',
          body: '内置曲库和公开目录能找到想唱的版本，就可以停在这里。自建站点需要查找更多新歌或冷门伴奏时，先问维护者是否已配置服务端搜索。',
        },
        {
          title: '自建站点启用接口',
          body: '用站点维护者账号打开下方 Google Cloud 链接，核对项目选择器。选用该应用的原有项目，首次接入才新建。点击「启用」，在「API 和服务 → 凭据」中检查已有密钥。每个客户端使用一个项目，不能通过轮换项目增加配额。',
        },
        {
          title: '创建并限制密钥',
          body: '如确实需要，在「创建凭据」中选「API 密钥」。将 API 限制为 YouTube Data API v3。浏览器密钥还应限制到自有网站。本站不发送来源页，若网站限制导致请求被拒，请改由维护者配置服务端密钥，保留限制。',
        },
        {
          title: '回到原标签页保存',
          body: '在自己部署的大屏展开「扩展 YouTube 搜索（可选）」，本人粘贴受限的浏览器密钥，点「保存」。服务端密钥只放在服务端。请勿在公共电脑上保存。',
          image: 'youtube-zh.png',
          alt: '房间设置中展开后的「扩展 YouTube 搜索（可选）」界面，包含密钥输入框、保存按钮和图文指南链接',
          caption: '大屏设置 · 展开后可保存本机浏览器密钥，已有密钥时可点击清除。',
        },
        {
          title: '核对实际结果',
          body: '「已启用」只表示已在本机保存。用手机明确搜索一个歌名，检查新版本和 Google 控制台用量。常规和伴奏版本可能各消耗一次搜索配额。要停用时点「清除」，再按需在控制台撤销。',
        },
      ],
      trouble:
        '没有新结果时，核对所选项目、接口启用状态、密钥限制和剩余配额。配额不足仍可用内置曲库。若视频不能播放，先在大屏点播放，或换一个可嵌入的版本。为遵守 YouTube 播放器规则，YouTube 播放期间弹幕和表情互动不可用。',
      prompt:
        '请先帮我在 KTV Tower 用默认搜索确认能否点到目标歌曲。仅在我确认自己是自建站点维护者且需要扩展搜索时，帮我核对 Google Cloud 已有项目、YouTube Data API v3 启用条件、密钥限制与每日配额。引导我本人完成创建、限制和在原房间标签页粘贴保存密钥。不要代建额外项目、放宽限制、读取、复制、截屏或展示任何 API Key、账号数据或房间邀请链接。',
    },
    en: {
      lead: 'Start singing without a key. Expanded search is optional for people who maintain their own deployment.',
      steps: [
        {
          title: 'Try the built-in catalog first',
          body: 'Open Room settings → Music sources on the big screen and enable YouTube. Join by phone, enter a title or artist and tap Search. Choose a YouTube MV version and tap the plus button.',
        },
        {
          title: 'Decide whether to expand search',
          body: 'If you found the version you wanted, stop here. For rare backing tracks or brand-new releases, check whether your own deployment already has server search configured.',
        },
        {
          title: 'Enable the API for your own site',
          body: 'As the site maintainer, open Google Cloud below. Select the existing project for this client—create one only for a first integration. Enable the API, then check APIs & Services → Credentials for existing keys. Use one project per client and never rotate projects to increase quota.',
        },
        {
          title: 'Create and restrict a key',
          body: 'If needed, choose Create credentials → API key. Restrict the API to YouTube Data API v3 and restrict browser keys to your own website. This app omits referrers; if website restrictions reject browser requests, keep the restrictions and configure a server-side key instead.',
        },
        {
          title: 'Save in the original tab',
          body: 'On your own deployment, expand Expand YouTube search (optional) on the big screen. Paste the restricted browser key yourself and choose Save. Keep server keys on the server. Avoid saving on shared computers.',
          image: 'youtube-en.png',
          alt: 'Expanded YouTube search section in Room settings showing the password input, Save button and guide link',
          caption: 'Room settings · Expand this section to save or clear a local browser key.',
        },
        {
          title: 'Verify a real search',
          body: 'Enabled confirms local storage only. Search a title on the phone, inspect the results and check usage in Google Cloud. Regular and karaoke searches can each consume quota. To stop, clear the local key and revoke it in Google Cloud if needed.',
        },
      ],
      trouble:
        'Check your project, API enablement, restrictions and remaining quota. The built-in catalog still works when quota runs out. If playback fails, click play on the big screen or choose another embeddable version. Interactions are disabled during YouTube playback to follow YouTube player rules.',
      prompt:
        'Help me find the target song in KTV Tower using default search first. Only if I confirm that I operate my own deployment and want expanded search, check the existing Google Cloud project, YouTube Data API v3 requirements, key restrictions and daily quota. Guide me to personally create, restrict and save the key in the original room tab. Do not create extra projects, weaken restrictions, or read, copy, screenshot or display any API key, account data or room invite link.',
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
          title: '由房主本人授权',
          body: '在 Apple 弹出的窗口中本人登录并确认授权。回到设置，确认订阅有效、来源已勾选，再按需选择 Apple Music 搜索语言。',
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
        '请帮我检查 KTV Tower 大屏「房间设置 → 音乐来源」中是否显示 Apple Music，并提醒我检查浏览器弹窗权限。登录和授权窗口由我本人操作。授权完成后，帮我确认 Apple Music 来源已勾选，并指导我用手机搜索、核对歌手与版本、打开同步歌词。不要购买或变更订阅，不要查看或记录我的账号信息或房间邀请链接。',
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
          title: 'Authorize as the host',
          body: 'Sign in and confirm access yourself in the Apple popup window. Back in settings, verify the active subscription status and source checkbox, then pick your preferred search language.',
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
        'Check whether Apple Music appears under Room settings → Music sources on the KTV Tower big screen and remind me to check popup permissions. I will complete Apple sign-in and authorization myself. Once authorized, help verify the source checkbox is enabled and guide me through searching on a phone, checking the artist/version and viewing synced lyrics. Do not purchase or modify subscriptions, and never read or share account data or room invite links.',
    },
  },
  {
    id: 'jamendo',
    name: { zh: 'Jamendo', en: 'Jamendo' },
    inRoom: true,
    provider: 'jm',
    links: [
      [
        'Jamendo API 使用条款',
        'Jamendo API terms of use',
        'https://devportal.jamendo.com/api_terms_of_use',
      ],
    ],
    zh: {
      lead: '仅在维护者已配置 Jamendo 的站点可用。房主无需在浏览器填写密钥。',
      steps: [
        {
          title: '检查站点支持',
          body: '打开大屏「房间设置 → 音乐来源」。看到 Jamendo 时，确认右侧复选框已勾选。',
          image: 'jamendo-zh.png',
          alt: '房间设置中的 Jamendo 音乐来源复选框已勾选',
          caption: '大屏设置 · 勾选后即可在手机端搜索 Jamendo 音频。',
        },
        {
          title: '核对版本和许可',
          body: '用手机搜索歌手和歌名。找到 Jamendo 标签后可点「查看许可 ↗」，在官方曲目页核对允许用途，再回到手机点歌。',
        },
        {
          title: '验证播放与停用',
          body: '检查歌曲是否进入待播列表，轮到时由大屏播放。需要停用时在大屏取消勾选即可。',
        },
      ],
      trouble:
        '没有该选项时请联系站点维护者（需服务端配置 JAMENDO_CLIENT_ID）。找不到歌时请检查拼写或换一位歌手，独立音乐曲库与主流平台不同。',
      prompt:
        '请帮我确认当前 KTV Tower 站点的大屏「房间设置 → 音乐来源」中是否启用了 Jamendo，并指导我在手机搜索结果中打开官方「查看许可」页面核对曲目许可和版本。不要替我申请任何开发者凭据或密钥。',
    },
    en: {
      lead: 'Available on sites configured for Jamendo. Hosts do not need a browser key.',
      steps: [
        {
          title: 'Check site availability',
          body: 'Open Room settings → Music sources on the big screen. When Jamendo is shown, check the box on the right.',
          image: 'jamendo-zh.png',
          alt: 'Jamendo source checkbox enabled in Room settings',
          caption: 'Room settings · Enable Jamendo to include it in phone searches.',
        },
        {
          title: 'Verify the recording and license',
          body: 'Search an artist and title by phone. Follow View license ↗ on a Jamendo track to confirm permitted uses on its official page before queueing it.',
        },
        {
          title: 'Verify playback',
          body: 'Confirm the track enters the queue and plays on the big screen when its turn comes. Uncheck Jamendo in settings to stop future searches.',
        },
      ],
      trouble:
        'Contact the site operator if Jamendo is not listed (the server requires JAMENDO_CLIENT_ID). Check spelling or try another artist if no results appear—Jamendo carries an independent catalog.',
      prompt:
        'Check whether Jamendo is available under Room settings → Music sources on this KTV Tower site, and guide me to verify the official license page and recording details from a phone search result. Do not request developer credentials or keys.',
    },
  },
  {
    id: 'spotify',
    name: { zh: 'Spotify', en: 'Spotify' },
    inRoom: false,
    provider: null,
    links: [
      ['Spotify Jam 操作说明', 'Spotify Jam guide', 'https://support.spotify.com/us/article/jam/'],
      [
        'Spotify 歌词说明',
        'Spotify lyrics guide',
        'https://support.spotify.com/us/article/lyrics/',
      ],
      [
        'Web API 接入层级',
        'Web API access tiers',
        'https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers',
      ],
      [
        'Spotify 开发者控制台',
        'Spotify Developer Dashboard',
        'https://developer.spotify.com/dashboard',
      ],
      [
        '开发者条款',
        'Developer terms',
        'https://developer.spotify.com/personal/documentation/terms',
      ],
    ],
    zh: {
      lead: '当前 KTV Tower 未接入 Spotify。想和朋友马上同场点歌，直接用官方 Spotify Jam 即可，无需申请 Key；歌单和歌词不会同步到 KTV Tower。',
      steps: [
        {
          title: '用 Spotify Jam 同场点歌（推荐，免申请）',
          body: '房主在大屏电脑打开 Spotify 并登录自己的 Premium 账号，选好出声设备。在桌面版右键单曲或歌单，选择「开始 Jam」，再点「邀请」让同场朋友扫码加入（同场朋友可用免费账号，远程加入需 Premium）。',
          image: 'spotify.png',
          alt: 'Spotify 官方帮助页面的 Start and share a Jam 折叠入口，包含 Desktop、Mobile 与 TV 设备说明',
          caption: '官方帮助页 · 按所用设备展开 Desktop / Mobile / TV 查看开启与邀请步骤。',
        },
        {
          title: '确认队列、歌词与结束方式',
          body: '朋友在 Spotify 中加歌后，确认歌曲出现在队列并从房主设备播放；在桌面播放栏可点「歌词」图标。聚会结束后在 Spotify 中结束 Jam。请勿把 Jam 邀请链接发给 Agent。',
        },
        {
          title: '何时才考虑开发者应用（仅自建独立项目）',
          body: 'KTV Tower 没有 Spotify 授权入口或回调地址。只有在维护你自己的独立个人项目时，才需核对官方接入层级、准备项目真实回调地址后前往开发者控制台创建应用（网页应用用 OAuth + PKCE）。',
        },
        {
          title: '遵守条款与密钥边界',
          body: '同一公开站不能让每位房主各自申请个人凭证替代产品审核；条款也限制第三方歌词整合。切勿将主页、房间邀请或第三方网址填作回调地址，也不要把 Client Secret 填进网页或发给 Agent。',
        },
      ],
      trouble:
        'Spotify Jam 与 KTV Tower 房间彼此独立，无法自动接歌或共享 KTV Tower 队列。部分曲目或设备不提供歌词。若缺少真实独立项目的回调地址，请停止申请开发者应用。',
      prompt:
        '请帮我在同一地点和朋友使用 Spotify Jam。先打开 https://support.spotify.com/us/article/jam/ ，根据我用的设备告诉我从哪里开始 Jam、邀请朋友、查看队列和打开歌词。默认不申请开发者应用。登录、扫码、分享邀请和确认授权由我本人完成。不要查看、截屏或转发我的二维码、邀请链接、账号数据或凭证。\n\n仅当我明确说明在配置自己的独立应用时，再在 https://developer.spotify.com/dashboard 帮我核对创建条件，按我提供的真实用途和项目给出的完整回调地址准备普通表单；缺少回调地址时立即停止，不猜测地址。条款、创建和授权由我确认。不得为 KTV Tower 公共站申请个人凭证，不要读取或搬运 Client Secret、令牌或任何 Key。最后只报告完成了哪一步及还需我做什么。',
    },
    en: {
      lead: 'KTV Tower does not integrate Spotify. To queue songs together right away, use Spotify Jam directly—no API key needed. Queues and lyrics stay inside Spotify.',
      steps: [
        {
          title: 'Sing together with Spotify Jam (no key needed)',
          body: 'On the big-screen computer, open Spotify with a Premium account and select the output device. Right-click a track or playlist, choose Start a Jam, and invite friends in person via QR code or link (in-person guests can use Free accounts; remote guests need Premium).',
          image: 'spotify.png',
          alt: 'Spotify support page showing Start and share a Jam sections for Desktop, Mobile and TV',
          caption:
            'Official support page · Expand Desktop, Mobile or TV for device-specific Jam steps.',
        },
        {
          title: 'Verify queue, lyrics and ending the Jam',
          body: 'Confirm added tracks appear in Spotify’s queue and play on the host device. Open Lyrics from the desktop playback bar when available, and end the Jam in Spotify when finished. Keep Jam invite links private from agents.',
        },
        {
          title: 'Developer apps are for separate personal projects only',
          body: 'KTV Tower has no Spotify sign-in or callback URL. Only if you maintain your own separate application should you check Spotify’s access tiers, obtain your project’s real redirect URI and open the Developer Dashboard (use OAuth Authorization Code + PKCE for web apps).',
        },
        {
          title: 'Respect terms and credential boundaries',
          body: 'Public sites cannot ask each host to supply personal developer credentials instead of proper app review, and Spotify policy restricts third-party lyrics aggregation. Never use KTV Tower URLs or room invites as redirect URIs, and never expose a Client Secret to a browser or agent.',
        },
      ],
      trouble:
        'Spotify Jam is completely separate from KTV Tower rooms and cannot sync queues or lyrics into KTV Tower. Some tracks or devices do not display lyrics. Stop developer app setup if you do not have a real redirect URI for your own project.',
      prompt:
        'Help me use Spotify Jam with friends in the same room. First open https://support.spotify.com/us/article/jam/ and tell me where to start a Jam, invite friends, check the queue and open lyrics on my device. Do not create a developer app by default. I will handle sign-in, QR scanning, sharing invites and authorization myself. Never inspect, screenshot or forward my QR codes, invite links, account data or credentials.\n\nOnly if I explicitly say I am configuring my own separate app, check requirements at https://developer.spotify.com/dashboard and prepare non-sensitive fields using the real purpose and full redirect URI I provide—stop immediately if no redirect URI exists and never guess one. I will review terms, create the app and authorize access. Never request personal credentials for a public KTV Tower site, and never read or copy any Client Secret, token or key. Report only what step is done and what I need to do next.',
    },
  },
  {
    id: 'qq',
    name: { zh: 'QQ 音乐', en: 'QQ Music' },
    inRoom: false,
    provider: null,
    links: [
      [
        'QQ 音乐官方配置页',
        'QQ Music skills setup page',
        'https://y.qq.com/n/ryqq_v2/qqmusic_skills',
      ],
      [
        '腾讯音乐官方仓库',
        'Tencent Music official repo',
        'https://github.com/tencentmusic/qqmusic-skills',
      ],
      [
        '个人工具能力说明',
        'Personal tool skill doc',
        'https://github.com/tencentmusic/qqmusic-skills/blob/main/qqmusic/SKILL.md',
      ],
    ],
    zh: {
      lead: '当前 KTV Tower 未接入 QQ 音乐播放（仅在推荐页按公开编号加载封面图）。公开个人工具暂未提供指定设备自动播歌与结束通知，只想在 KTV Tower 自动接歌可先跳过申请。',
      steps: [
        {
          title: '先核对官方能力清单',
          body: '在本机打开下方 QQ 音乐官方配置页（核对域名为 y.qq.com）与腾讯音乐官方仓库，查看个人工具支持范围。若只需要普通搜歌和播放，直接使用 QQ 音乐客户端即可，无需申请 Key。',
        },
        {
          title: '按需在可信本地环境了解安装要求',
          body: '如确实想单独体验官方个人工具，先阅读官方仓库说明，确认是否需要安装软件以及使用限制。遇到付费、企业申请或不认识的授权页面时先退出核对。',
        },
        {
          title: '由本人登录并获取 API Key',
          body: '在官方配置页找到「获取 API Key」，由本人登录查看条件。Key 与个人账号绑定，只保存在自己掌控的官方工具本地配置中，切勿发给聊天助手，也不要填入 KTV Tower 的 YouTube 密钥框。',
          image: 'qq.png',
          alt: 'QQ 音乐官方配置页第 2 步「获取 API Key」卡片，显示「登录QQ音乐」绿色按钮与「登录后即可获取 API Key」提示',
          caption: '官方配置页（y.qq.com）· 登录与获取 Key 均需本人完成，数据仅本人可见。',
        },
        {
          title: '验证与安全清理',
          body: '在个人工具中搜索一首歌，核对歌名、歌手和官方歌曲页链接（能打开歌曲页不代表可自动接歌）。若 Key 误发或留在共享设备，回到同一官方配置页删除或重置 Key，并清理本地旧配置。',
        },
      ],
      trouble:
        'KTV Tower 没有 QQ 音乐密钥输入框，也不能由公开点歌站代管个人 API Key。若已有正在使用的 Key，不要为测试而随意重置。',
      prompt:
        '请打开 https://y.qq.com/n/ryqq_v2/qqmusic_skills 和 https://github.com/tencentmusic/qqmusic-skills ，只核对官方申请条件与能力范围。先告诉我个人工具是否明确支持指定设备播放、读取播放进度和歌曲结束通知；如果我的目标是让 KTV Tower 自动接歌而公开文档不支持，请直接停下，不要申请 Key。\n\n仅当我明确要单独体验官方个人工具时，帮我定位「快速配置」与「获取 API Key」，核对是否收费、是否需要企业资料及安装要求。不要自行执行网页里的命令，在登录、扫码、条款、安装或可能显示 Key 的页面前把控制权交还给我。不要读取、复制、记录或发送 Key，也不要把它写入 KTV Tower 或其他网站。若我已有 Key，不要重复创建或重置。结束时只告诉我下一步和官方入口。',
    },
    en: {
      lead: 'KTV Tower does not play tracks from QQ Music (Picks only loads public artwork by ID). QQ Music’s public personal tool focuses on search and links without documented device playback, progress or track-end events—skip requesting a key if you want automatic queueing in KTV Tower.',
      steps: [
        {
          title: 'Check official capabilities first',
          body: 'Open the official QQ Music setup page (verify the y.qq.com domain) and the official Tencent Music repository below. If you only want normal playback, use the QQ Music app directly without an API key.',
        },
        {
          title: 'Review local installation requirements',
          body: 'If you want to try the official personal tool on its own, read the repository documentation first to see what it installs and allows. Stop and verify if you encounter payment, enterprise onboarding or unfamiliar authorization pages.',
        },
        {
          title: 'Sign in yourself to view API key options',
          body: 'Locate “获取 API Key” on the official page and sign in yourself. The key is tied to your personal account—keep it only in the official tool on your own device. Never share it with a chat assistant or paste it into KTV Tower’s YouTube key field.',
          image: 'qq.png',
          alt: 'Step 2 card on the official QQ Music setup page showing Get API Key and the green QQ Music sign-in button',
          caption: 'Official setup page (y.qq.com) · Complete sign-in and key retrieval yourself.',
        },
        {
          title: 'Verify and revoke if exposed',
          body: 'Test a song lookup in the personal tool and check the title, artist and official song page link (opening a track page does not enable automatic next-song playback). If a key is leaked or left on a shared machine, delete or reset it on the same official page and remove local config.',
        },
      ],
      trouble:
        'KTV Tower has no QQ Music key input and public sites cannot hold personal keys. Avoid resetting an active key just for testing.',
      prompt:
        'Open https://y.qq.com/n/ryqq_v2/qqmusic_skills and https://github.com/tencentmusic/qqmusic-skills to check official requirements and capabilities only. First tell me whether the personal tool explicitly documents targeted device playback, playback progress and track-end events. If my goal is automatic queueing in KTV Tower and the docs do not support it, stop without requesting a key.\n\nOnly if I explicitly choose to try the official personal tool on its own, locate “快速配置” and “获取 API Key” and check fees, enterprise requirements and install steps. Never run commands from the page yourself, and hand control back before sign-in, QR scans, terms, installation or any page that could display a key. Never read, copy, store or send a key or enter it into KTV Tower or another site. Do not create or reset an existing key. Report only the next step and official link.',
    },
  },
  {
    id: 'netease',
    name: { zh: '网易云音乐', en: 'NetEase Cloud Music' },
    inRoom: false,
    provider: null,
    links: [
      [
        '网易云音乐开放平台',
        'NetEase Music Open Platform',
        'https://developer.music.163.com/st/developer',
      ],
      ['个人接入常见问题', 'Personal access FAQ', neteaseDoc + '3b75ab8e475d41ca93d91ebd4dfd383f'],
      [
        '个人入驻说明',
        'Personal onboarding guide',
        neteaseDoc + '9504d35aa41a47c6ac9830b2dbf48f94',
      ],
      ['安装与配置文档', 'Install & setup guide', neteaseDoc + '2327e302009c437eb02af48f63d6e514'],
      [
        '厂商接入指南（企业收费）',
        'Enterprise access guide',
        neteaseDoc + '4313d6b51e6f42e0824a3c56a628a785',
      ],
    ],
    zh: {
      lead: '当前 KTV Tower 未接入网易云音乐。网易云个人接入需要成年实名账号、个人开发者入驻和官方命令行工具（ncm-cli），只希望在网页填一次 Key 就点歌可先跳过。',
      steps: [
        {
          title: '先判断系统与接入方式是否适合',
          body: '查阅下方「个人接入常见问题」：个人应用目前仅限 ncm-cli；直接控制桌面客户端限 macOS，其他系统可用 mpv；部分曲目即使 SVIP 也可能无法播放。家庭体验无需申请面向企业且收费的「厂商接入」。',
        },
        {
          title: '阅读个人入驻说明并本人提交',
          body: '打开个人入驻说明，确认身份限制（已以厂商身份入驻请勿重复注册）。在开放平台首页点「立即入驻 → 个人入驻」，由本人完成登录、实名认证、填写真实用途并确认条款；若只看到企业流程请先退出核对。',
          image: 'netease.png',
          alt: '网易云音乐开放平台首页顶部区域，红色箭头指向「立即入驻」按钮',
          caption: '网易云音乐开放平台 · 本人点击「立即入驻」并选择个人入驻路径。',
        },
        {
          title: '在控制台检查应用初始化与额度',
          body: '入驻通过后进入控制台「应用管理」。先确认是否已初始化应用，仅首次才点「初始化」，可在应用详情查看当日剩余调用次数。请勿截屏或分享应用详情与私钥。',
        },
        {
          title: '仅在本机官方工具中使用并妥善停用',
          body: '参照官方安装文档核对 Node.js 与播放器要求，仅在本机官方配置向导使用 appId 与 privateKey，并用网易云 App 扫码授权。如需停用请在本机退出登录并检查账号授权管理；若私钥泄露请停止使用并联系平台处理。',
        },
      ],
      trouble:
        '官方命令行工具自带的状态查询和歌词视图属于工具内部能力，不能据此认定 KTV Tower 能接收精确进度、结束事件或歌词。切勿把私钥填入网页、聊天窗口或共享文件。',
      prompt:
        '请先打开 https://developer.music.163.com/st/developer/document?docId=3b75ab8e475d41ca93d91ebd4dfd383f ，帮我判断我的电脑能否使用网易云个人工具（ncm-cli）。我希望尽量少配置、不申请企业服务、不付开发者费用。如果我只想在 KTV Tower 网页填一个 Key，请直接说明个人接口限制并停下。\n\n仅当我明确选择在本地体验官方个人工具时，在 https://developer.music.163.com/st/developer 帮我找到个人入驻流程，整理普通非敏感资料与我提供的真实用途说明。不得代我编造身份、同意条款或提交申请；登录、实名认证、扫码和付费提示必须交还给我。在可能显示 appId/privateKey 的页面前停止，告诉我如何自行初始化和在本地官方工具配置。不要查看、复制或保存私钥，不要安装软件或修改已有应用。最后只汇报当前步骤和下一步。',
    },
    en: {
      lead: 'KTV Tower does not integrate NetEase Cloud Music. Personal access requires an adult real-name account, personal developer onboarding and the official command-line tool (ncm-cli)—skip this if you only want a quick browser key.',
      steps: [
        {
          title: 'Check platform and OS fit first',
          body: 'Read the personal access FAQ below: personal apps currently use ncm-cli only; direct client control is limited to macOS (other OSes can use mpv), and some tracks cannot play even with SVIP. Home users do not need the paid enterprise onboarding track.',
        },
        {
          title: 'Review personal onboarding and apply yourself',
          body: 'Read the personal onboarding doc first (do not register again if already registered as an enterprise). On the Open Platform homepage, choose “立即入驻” → personal onboarding, and complete sign-in, identity verification, real use case and terms yourself. Stop if only enterprise forms appear.',
          image: 'netease.png',
          alt: 'NetEase Cloud Music Open Platform homepage header with a red arrow pointing to the join button',
          caption: 'NetEase Music Open Platform · Choose the personal onboarding flow yourself.',
        },
        {
          title: 'Check app initialization and daily quota',
          body: 'After approval, open App Management in the console. Check whether the app is already initialized—initialize only the first time—and inspect remaining daily calls. Never screenshot or share app details or private keys.',
        },
        {
          title: 'Configure locally in the official tool and clean up when done',
          body: 'Follow the official setup guide to verify Node.js and player requirements, enter appId and privateKey only inside the local official setup wizard, and authorize via the NetEase app QR scan. Sign out locally and review account authorizations when done; stop using any leaked private key immediately.',
        },
      ],
      trouble:
        'Playback status or lyrics shown inside ncm-cli stay inside the official tool and do not mean KTV Tower can receive precise progress, end events or lyrics. Never paste a private key into websites, chats or shared files.',
      prompt:
        'First open https://developer.music.163.com/st/developer/document?docId=3b75ab8e475d41ca93d91ebd4dfd383f and help me check whether my computer can run NetEase’s personal tool (ncm-cli). I want minimal setup, no enterprise application and no developer fees. If I only wanted to paste a key into KTV Tower, explain the personal API limitations and stop.\n\nOnly if I explicitly choose to try the official local tool, locate personal onboarding at https://developer.music.163.com/st/developer and organize non-sensitive fields from the real use case I give you. Never fabricate identity details, accept terms or submit forms; hand control back for sign-in, identity verification, QR scans and any fee notices. Stop before any page that displays appId or privateKey, and tell me how to initialize and configure the local tool myself. Never view, copy or store private keys, install software or modify existing apps. Report only the current step and next step.',
    },
  },
]
