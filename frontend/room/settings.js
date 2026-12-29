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
      <details id="platforms">
        <summary>音乐来源</summary>
        <p class="help">优先显示高清 MV。关闭来源不影响已点歌曲。</p>
        <label class="bar">YouTube<input type="checkbox" id="sourceYT" value="yt" /></label>
        <label hidden class="bar">Jamendo<input type="checkbox" id="sourceJM" value="jm" /></label>
        <label hidden class="bar"
          >Apple Music<input type="checkbox" id="sourceAM" value="am"
        /></label>
        <label hidden id="appleLangRow" class="bar"
          ><span>Apple Music 语言</span
          ><select id="appleLang" aria-label="Apple Music 语言">
            <option value="zh-Hans-CN">简体中文</option>
            <option value="zh-Hant-TW">繁體中文</option>
            <option value="en-US">English</option>
            <option value="ja-JP">日本語</option>
            <option value="ko-KR">한국어</option>
          </select></label
        >
        <p id="appleStatus" hidden role="status" class="help"></p>
        <div id="appleActions" hidden class="actions">
          <button id="appleLogin" class="secondary">登录 Apple Music</button
          ><button id="appleLogout" class="secondary" hidden>退出 Apple Music</button>
        </div>
        <p class="help">仅使用自有或已获授权的音乐。</p>
      </details>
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
