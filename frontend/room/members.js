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
  $('memberCapacity').textContent =
    list.length +
    ' / ' +
    phoneLimit +
    ' 人在线' +
    (list.length >= phoneLimit ? '，房间已满。' : '。') +
    '移除成员后二维码不变。'
  root.replaceChildren()
  for (const member of list) {
    const row = document.createElement('div')
    row.className = 'bar member'
    const label = document.createElement('span')
    const name = (member.name || '未填写昵称') + ' · ' + member.number + ' 号'
    label.textContent = name
    row.append(label)
    if (changeRole && member.name) {
      const role = document.createElement('button')
      role.dataset.action = member.admin ? 'revoke' : 'grant'
      role.textContent = member.admin ? '撤销管理' : '设为管理员'
      role.setAttribute('aria-label', role.textContent + ' ' + name)
      role.onclick = () => changeRole(member.id, !member.admin)
      row.append(role)
    } else if (member.admin) row.append('管理员')
    if (!member.admin) {
      const button = document.createElement('button')
      button.dataset.action = 'kick'
      button.textContent = '移除'
      button.setAttribute('aria-label', '移除 ' + name)
      button.onclick = () => {
        modal(
          '移除成员？',
          '<p id="targetMember"></p><p class="help">已点歌曲保留。对方仍可凭原邀请重新加入。需要让原邀请失效，请房主更换二维码。</p><div class="actions"><button id="cancelKick">取消</button><button class="primary" id="confirmKick">确认移除</button></div>'
        )
        $('targetMember').textContent = name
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
  if (!list.length) root.textContent = '暂无在线成员'
}
