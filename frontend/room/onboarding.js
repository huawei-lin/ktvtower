import { phoneLimit } from '../../shared/limits.js'
import { $, close, modal } from '../ui.js'
import { label } from './language.js'

export function onboardingModalHtml() {
  return /* HTML */ `<ol class="guideDialogList">
      <li>
        <strong>设置音源与权限</strong>
        <p class="help">
          默认已开启 YouTube；可在设置中登录 Apple Music、切换房间语言、开关同步歌词或指定管理员。
        </p>
      </li>
      <li>
        <strong>邀请朋友扫码</strong>
        <p class="help">
          用手机扫右侧二维码，或复制邀请链接发到群里。输入昵称即可点歌，免安装、免注册。
        </p>
      </li>
      <li>
        <strong>全屏投到电视</strong>
        <p class="help">
          通过 HDMI 或屏幕镜像连到电视，点击全屏获得最佳舞台效果。唱歌期间保持本页打开。
        </p>
      </li>
    </ol>
    <p class="help" id="guideDialogCapacity"></p>`
}

export function createOnboarding({ onCopy, onSettings, onFullscreen, hasCurrent }) {
  let played = false
  let collapsed = false
  let manual = false
  let visitedSettings = false
  let online = 0

  function shouldShow() {
    if (hasCurrent() || collapsed) return false
    return manual || !played
  }

  function render() {
    const visible = shouldShow()
    document.body.classList.toggle('guided', visible)
    $('onboarding').hidden = !visible
    $('first').hidden = visible || hasCurrent()

    const settingsDone = visitedSettings
    const scanDone = online > 0
    const fullDone = !!document.fullscreenElement
    const doneCount = Number(settingsDone) + Number(scanDone) + Number(fullDone)

    label($('guideHeading'), doneCount ? '已就绪 {0}/3' : '3 步开始唱歌', doneCount)
    label($('guideCapacity'), '所有手机共用同一个二维码，最多 {0} 部手机同时在线。', phoneLimit)

    $('guideStepSettings').classList.toggle('done', settingsDone)
    $('guideStepSettings').classList.toggle('active', !settingsDone)
    label($('guideSettingsChip'), settingsDone ? '已查看' : '推荐先设置')

    $('guideStepScan').classList.toggle('done', scanDone)
    $('guideStepScan').classList.toggle('active', settingsDone && !scanDone)
    label($('guideScanChip'), scanDone ? '已完成' : '等待扫码')
    label(
      $('guideScanText'),
      scanDone
        ? '已有 {0} 部手机连接，正在选歌…'
        : '用手机扫右侧二维码，或复制邀请链接发到群里。输入昵称即可点歌，免安装、免注册。',
      online
    )

    $('guideStepScreen').classList.toggle('done', fullDone)
    $('guideStepScreen').classList.toggle('active', settingsDone && scanDone && !fullDone)
    label($('guideScreenChip'), fullDone ? '已全屏' : '推荐投屏')
    label($('guideFullscreenText'), fullDone ? '退出全屏' : '进入全屏')
  }

  $('collapseGuide').onclick = () => {
    collapsed = true
    manual = false
    render()
  }
  $('showGuide').onclick = () => {
    collapsed = false
    manual = true
    render()
  }
  $('guideCopy').onclick = () => onCopy()
  $('guideSettings').onclick = () => {
    visitedSettings = true
    render()
    onSettings()
  }
  $('guideFullscreen').onclick = () => onFullscreen()

  return {
    sync({ members = online, playing = hasCurrent(), restored = false } = {}) {
      online = members
      if (playing || restored) {
        played = true
        if (playing) manual = false
      }
      render()
    },
    markSettingsVisited() {
      if (visitedSettings) return
      visitedSettings = true
      render()
    },
    openFromSettings() {
      collapsed = false
      if (hasCurrent()) {
        modal('开唱引导', onboardingModalHtml())
        label(
          $('guideDialogCapacity'),
          '所有手机共用同一个二维码，最多 {0} 部手机同时在线。',
          phoneLimit
        )
      } else {
        manual = true
        close()
        render()
      }
    },
    reset() {
      played = false
      collapsed = false
      manual = false
      visitedSettings = false
      online = 0
      document.body.classList.remove('guided')
      $('onboarding').hidden = true
    },
  }
}
