import { tr, label as setLabel } from './language.js'
import { phoneLimit } from '../../shared/limits.js'
import { $, modal, close, toast } from '../ui.js'

let list = []
export function updateMembers(members) {
  list = members
  if ($('memberList') && $('panel').open) renderMembers()
}
let remove, changeRole
export function openMembers(onRemove, onRole) {
  changeRole = onRole
  remove = onRemove
  modal('房间成员', '<p class="help" id="memberCapacity"></p><div id="memberList"></div>')
  renderMembers()
}
function renderMembers() {
  const root = $('memberList')
  setLabel(
    $('memberCapacity'),
    list.length >= phoneLimit
      ? '{0} / {1} 人在线，房间已满。移除成员后二维码不变。'
      : '{0} / {1} 人在线。移除成员后二维码不变。',
    list.length,
    phoneLimit
  )
  root.replaceChildren()
  for (const member of list) {
    const row = document.createElement('div')
    row.className = 'bar member'
    const label = document.createElement('span')
    const key = member.name ? '{0} · {1} 号' : '未填写昵称 · {1} 号'
    const args = [member.name, member.number]
    setLabel(label, key, ...args)
    const name = label.textContent
    row.append(label)
    if (changeRole && member.name) {
      const role = document.createElement('button')
      role.dataset.action = member.admin ? 'revoke' : 'grant'
      role.textContent = tr(member.admin ? '撤销管理' : '设为管理员')
      role.setAttribute('aria-label', role.textContent + ' ' + name)
      role.onclick = () => changeRole(member.id, !member.admin)
      row.append(role)
    } else if (member.admin) {
      const badge = document.createElement('span')
      setLabel(badge, '管理员')
      row.append(badge)
    }
    if (!member.admin) {
      const button = document.createElement('button')
      button.dataset.action = 'kick'
      const action = document.createElement('span')
      setLabel(action, '移除')
      button.append(action)
      button.setAttribute('aria-labelledby', 'remove' + member.number + ' member' + member.number)
      action.id = 'remove' + member.number
      label.id = 'member' + member.number
      button.onclick = () => {
        modal(
          '移除成员？',
          '<p id="targetMember"></p><p class="help">已点歌曲保留。对方仍可凭原邀请重新加入。需要让原邀请失效，请房主更换二维码。</p><div class="actions"><button id="cancelKick">取消</button><button class="primary" id="confirmKick">确认移除</button></div>'
        )
        setLabel($('targetMember'), key, ...args)
        $('cancelKick').onclick = () => openMembers(remove, changeRole)
        $('confirmKick').onclick = () => {
          close()
          if (!list.some((m) => m.id === member.id && m.name === member.name))
            return toast('成员信息已变化，请重新选择')
          remove(member.id)
        }
      }
      row.append(button)
    }
    root.append(row)
  }
  if (!list.length) setLabel(root, '暂无在线成员')
}
