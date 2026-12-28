import { label, attribute } from './language.js'
import { validReply, containsInvite } from '../../shared/feedback.js'
import { $, modal, close, toast } from '../ui.js'

export function bindFeedback() {
  const open = $('feedback')
  open.hidden = false
  open.onclick = () => {
    modal(
      '意见反馈',
      `
      <div class="feedbackTypes" role="group" aria-label="反馈类型">
        <button id="suggestFeature" aria-pressed="true">功能建议</button>
        <button id="reportBug" aria-pressed="false">报告问题</button>
      </div>
      <textarea id="feedbackText" rows="5" maxlength="1000" aria-label="反馈内容"></textarea>
      <div class="feedbackCount" id="feedbackCount"></div>
      <div class="feedbackContact">
        <label>姓名（选填）<input id="feedbackName" maxlength="50" autocomplete="off" placeholder="如何称呼你"></label>
        <label>邮箱（选填）<input id="feedbackEmail" type="email" maxlength="254" autocomplete="off" autocapitalize="none" placeholder="方便我们回复你"></label>
      </div>
      <p class="help">可匿名提交。填写的内容会发送至开发者邮箱，请勿附上房间邀请链接。</p>
      <p role="alert" id="feedbackError" hidden></p>
      <button class="primary" id="sendFeedback" disabled>提交反馈</button>
    `
    )
    const feature = $('suggestFeature'),
      bug = $('reportBug')
    const input = $('feedbackText'),
      submit = $('sendFeedback'),
      error = $('feedbackError'),
      nameField = $('feedbackName'),
      emailField = $('feedbackEmail')
    let type
    function update() {
      $('feedbackCount').textContent = input.value.length + ' / 1000'
      error.hidden = true
      submit.disabled = !input.value.trim()
    }
    function select(next) {
      type = next
      feature.setAttribute('aria-pressed', type === 'feature')
      bug.setAttribute('aria-pressed', type === 'bug')
      attribute(
        input,
        'placeholder',
        type === 'feature' ? '你希望增加什么功能？' : '你做了什么操作？遇到了什么问题？'
      )
      update()
    }
    select('feature')
    feature.onclick = () => select('feature')
    bug.onclick = () => select('bug')
    input.oninput = emailField.oninput = nameField.oninput = update
    submit.onclick = async () => {
      const message = input.value.trim()
      if (!message || submit.disabled) return
      function warn(text) {
        label(error, text)
        error.hidden = false
      }
      const name = nameField.value.trim(),
        email = emailField.value.trim()
      if ([name, email, message].some(containsInvite)) return warn('请删除房间邀请链接后再提交。')
      if (!validReply(email)) {
        emailField.focus()
        return warn('请输入有效的邮箱地址，或留空匿名提交。')
      }
      const body = { type, message }
      if (name) body.name = name
      if (email) body.email = email
      open.disabled =
        submit.disabled =
        feature.disabled =
        bug.disabled =
        input.readOnly =
        nameField.readOnly =
        emailField.readOnly =
          true
      label(submit, '正在提交…')
      let status
      try {
        const response = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify(body),
        })
        status = response.status
      } catch {
        status = 0
      }
      open.disabled = false
      const visible = $('panel').open && input.isConnected
      if (status === 204) {
        input.value = nameField.value = emailField.value = ''
        if (visible) close()
        return toast('反馈已提交，谢谢！')
      }
      const reason =
        status === 429
          ? '提交过于频繁，请在一分钟后重试。'
          : status === 0
            ? '未能确认提交结果，请检查网络。'
            : '暂时无法提交，请稍后重试。'
      if (!visible) return toast(reason)
      warn(reason)
      submit.disabled =
        feature.disabled =
        bug.disabled =
        input.readOnly =
        nameField.readOnly =
        emailField.readOnly =
          false
      label(submit, '重新提交')
    }
  }
}
