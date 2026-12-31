export function roomSettings(hasTrack) {
  return /* HTML */ ` <div class="bar roomLanguage">
      <span>房间语言</span>
      <div role="group" aria-label="房间语言">
        <button id="roomZh" lang="zh-CN">中文</button><button id="roomEn" lang="en">English</button>
      </div>
    </div>
    <p class="help languageHelp">大屏和房间内的所有手机一起切换。</p>
    <div class="homeReturn">
      <button id="backHome" class="secondary">返回首页</button
      ><span>暂停播放，保留歌单和手机连接</span>
    </div>
    <div class="codeChange">
      <button
        id="settingsRotate"
        class="secondary"
        aria-controls="rotateConfirm"
        aria-expanded="false"
        aria-describedby="rotateHint"
      >
        更换二维码
      </button>
      <span id="rotateHint"></span>
    </div>
    <div
      hidden
      id="rotateConfirm"
      role="group"
      aria-labelledby="rotateQuestion"
      aria-describedby="rotateWarning"
    >
      <strong id="rotateQuestion">确认更换二维码？</strong>
      <span id="rotateWarning">更换后，原二维码和邀请链接失效，已连接的成员不受影响。</span>
      <div class="actions">
        <button class="secondary" id="cancelRotate">取消</button>
        <button class="primary" id="confirmRotate">确认更换</button>
      </div>
    </div>
    <h3>音乐来源</h3>
    <section class="settingsGroup sourcesGroup" id="platforms">
      <p class="help">优先显示高清 MV。关闭来源不影响已点歌曲。</p>
      <div class="sourceBlock">
        <label class="bar">YouTube<input type="checkbox" id="sourceYT" value="yt" /></label>
        <details id="ytKeyBox">
          <summary id="ytKeySummary">扩展 YouTube 搜索（可选）</summary>
          <div class="ytKeyBody">
            <p class="help">默认搜索无需密钥。自建站点的维护者可在这里扩展搜索。</p>
            <div class="ytKeyRow">
              <input
                type="password"
                id="ytKey"
                autocomplete="off"
                spellcheck="false"
                placeholder="粘贴 YouTube Data API v3 Key"
                aria-label="YouTube Data API v3 Key"
              />
              <button id="saveYtKey" class="secondary">保存</button>
              <button id="clearYtKey" class="secondary" hidden>清除</button>
            </div>
            <p id="ytKeyStatus" hidden role="status" class="help"></p>
            <a id="ytKeyGuideLink" target="_blank" rel="noopener noreferrer"
              ><span>查看 YouTube 图文指南</span> <span aria-hidden="true">↗</span></a
            >
          </div>
        </details>
      </div>
      <label hidden class="bar">Jamendo<input type="checkbox" id="sourceJM" value="jm" /></label>
      <div hidden id="appleBlock" class="sourceBlock">
        <div id="appleRow" class="bar appleRow">
          <div class="appleInfo">
            <label class="appleLabel"
              >Apple Music<input type="checkbox" id="sourceAM" value="am"
            /></label>
            <small id="appleStatus" role="status" class="help"></small>
          </div>
          <button id="appleLogin" class="secondary appleInlineBtn">登录</button>
        </div>
        <label hidden id="appleLangRow" class="subRow"
          ><span>Apple Music 搜索语言</span
          ><select id="appleLang" aria-label="Apple Music 搜索语言">
            <option value="zh-Hans-CN">简体中文</option>
            <option value="zh-Hant-TW">繁體中文</option>
            <option value="en-US">English</option>
            <option value="ja-JP">日本語</option>
            <option value="ko-KR">한국어</option>
          </select></label
        >
        <div id="appleActions" hidden class="actions">
          <button id="appleLogout" class="secondary">退出 Apple Music</button>
        </div>
      </div>
      <div hidden id="spotifyBlock" class="sourceBlock">
        <div id="spotifyRow" class="bar appleRow">
          <div class="appleInfo">
            <label class="appleLabel"
              >Spotify<input type="checkbox" id="sourceSP" value="sp"
            /></label>
            <small id="spotifyStatus" role="status" class="help"></small>
          </div>
          <button id="spotifyLogin" class="secondary appleInlineBtn">登录</button>
        </div>
        <div id="spotifyActions" hidden class="actions">
          <button id="spotifyLogout" class="secondary">退出 Spotify</button>
        </div>
      </div>
      <p class="help privacyNote">
        YouTube API Key、Apple Music 与 Spotify
        登录信息仅保存在本机浏览器，不上传服务器，也不会同步给房间内手机；仅用于搜歌与本机播放，不读取个人歌单、资料库或听歌偏好。
      </p>
    </section>
    <a id="musicGuide" target="_blank" rel="noopener noreferrer"
      ><span>音乐平台指南</span><span aria-hidden="true">↗</span></a
    >
    <h3>播放与歌词</h3>
    <section class="settingsGroup">
      <div class="bar">
        <span>音量</span
        ><input type="range" id="volume" min="0" max="1" step=".01" aria-label="音量" />
      </div>
      ${hasTrack ? '<div class="actions"><button id="localRestart">重唱</button><button id="localPlay">暂停</button><button id="localSkip">切歌</button></div>' : ''}
      <label class="bar"
        ><span
          ><span id="lrclibTitle">LRCLIB 同步歌词</span>
          <small class="help" id="lyricsHint"
            >使用歌名和歌手查询歌词。匹配后可在手机「歌词」页查看和校准。</small
          ></span
        >
        <input
          type="checkbox"
          id="lrclib"
          aria-labelledby="lrclibTitle"
          aria-describedby="lyricsHint"
      /></label>
      <div class="bar lyricSize">
        <span>大屏歌词字号</span>
        <div role="group" aria-label="大屏歌词字号">
          <button id="smallerLyrics" aria-label="减小歌词字号">A−</button>
          <output id="lyricSize" aria-label="当前字号"></output>
          <button id="largerLyrics" aria-label="增大歌词字号">A+</button>
        </div>
      </div>
    </section>
    <h3>房间权限</h3>
    <section class="settingsGroup">
      <label class="bar"
        ><span
          ><span id="sharedTitle">允许所有人控歌</span>
          <small class="help" id="permissionHint"></small
        ></span>
        <input
          type="checkbox"
          id="shared"
          aria-labelledby="sharedTitle"
          aria-describedby="permissionHint"
      /></label>
      <label class="bar" id="interactionSetting" hidden
        ><span
          ><span id="allowInteractionsTitle">允许互动</span>
          <small class="help" id="interactionsHint"
            >仅限 Apple Music 与
            Spotify。关闭后停用弹幕、表情特效和音效，并清空当前和排队中的互动。</small
          >
        </span>
        <input
          type="checkbox"
          id="allowInteractions"
          aria-labelledby="allowInteractionsTitle"
          aria-describedby="interactionsHint"
        />
      </label>
      <label class="bar"
        ><span
          ><span id="allowNewTitle">允许新成员加入</span>
          <small class="help" id="networkHint"></small
        ></span>
        <input
          type="checkbox"
          id="allowNew"
          aria-labelledby="allowNewTitle"
          aria-describedby="networkHint"
      /></label>
    </section>
    <h3 id="memberCount"></h3>
    <section class="settingsGroup membersGroup">
      <p class="help">管理员可控歌、删除待播歌曲和移除普通成员。断线后权限失效。</p>
      <div class="actions"><button id="manage">管理成员</button></div>
    </section>
    <h3>管理房间</h3>
    <div class="actions">
      <button id="openGuide" class="secondary">使用引导</button><button id="end">解散房间</button>
    </div>`
}
