import '../../../net/room.js';
import { esc } from '../../common/ui';
import { copyText } from '../../common/arena-kit';

interface LineupNotice {
  kind: 'lineup';
  title: string;
  teams: string[];
  notice?: string;
}

export function roomPanel(refresh: (membershipChanged: boolean) => void) {
  const room = window.ArenaRoom;
  let code = (new URLSearchParams(location.search).get('room') || '').slice(0, 6).toUpperCase();
  let nickname = '', title = '';
  try { nickname = localStorage.getItem('arena-nickname') || ''; } catch {}
  let revealLobby = !!code || new URLSearchParams(location.search).has('lobby');
  let opened = revealLobby, busy = false, message = '';
  let lineup: LineupNotice | null = null;
  let previousRole = room.role, previousPair = room.paired, previousCount = room.members?.length;
  room.addEventListener('change', () => {
    const changed = room.role !== previousRole || room.paired !== previousPair || room.members?.length !== previousCount;
    previousCount = room.members?.length;
    previousRole = room.role; previousPair = room.paired;
    message = '';
    if (!room.role) lineup = null;
    refresh(changed);
  });
  room.addEventListener('disconnect', e => { message = e.detail; refresh(false); });
  room.addEventListener<LineupNotice>('config', e => {
    const data = e.detail;
    if (room.role !== 'guest' || data?.kind !== 'lineup' || typeof data.title !== 'string' || !Array.isArray(data.teams)) return;
    lineup = { kind: 'lineup', title: data.title.slice(0, 80), notice: typeof data.notice === 'string' ? data.notice.slice(0, 180) : '', teams: data.teams.slice(0, 2).map(x => String(x).slice(0, 240)) };
    refresh(false);
  });

  const markup = () => {
    const summary = lineup && room.role === 'guest' ? `<div class="room-lineup"><strong>${esc(lineup.title)}</strong>${lineup.teams.map(x => `<p>${esc(x)}</p>`).join('')}${lineup.notice ? `<p>${esc(lineup.notice)}</p>` : ''}</div>` : '';
    return `<div class="bm-card room-panel">
      <details ${room.role || opened ? 'open' : ''}><summary>好友联机 <span>${room.role ? (room.members ? room.members.length + ' / 10 人' : room.paired ? '2 / 2 人' : '1 / 2 人') : room.members ? '多人房间' : '双人房间'}</span></summary>
      ${room.members && !room.role ? `<label class="bm-field"><span>你的昵称</span><input data-nickname maxlength="16" placeholder="输入昵称" value="${esc(nickname)}"></label>
      <label class="bm-field"><span>房间名（建房用）</span><input data-room-title maxlength="16" placeholder="好友房间" value="${esc(title)}"></label>` : ''}
      ${room.members && room.role ? `<h3>${esc(room.title || '好友房间')}</h3><ul>${room.members.map((p,i)=>`<li>${esc(p.name)}${i===0?'（房主）':''}</li>`).join('')}</ul>` : ''}
      ${room.role ? `<div class="room-code"><span>房间码</span><b>${esc(room.code)}</b></div>
      <p class="sub">${room.role === 'host' ? room.paired ? '好友已加入。选好阵容后，由你开始对战。' : '保持本页打开，让好友加入当前房间。' : '已加入房间。房主选好阵容后，两人一起进场。'}</p>
      ${summary}<div class="room-actions">${room.role === 'host' ? '<button type="button" class="bm-ghost-btn" data-copy-room>复制房间码</button>' : ''}
      ${room.inviteUrl ? '<button type="button" class="bm-ghost-btn" data-copy-invite>复制邀请链接</button>' : ''}
      <button type="button" class="bm-ghost-btn" data-leave-room>离开房间</button></div>` :
      `<p class="sub">和好友单挑，或带上 AI 组队参赛。</p><div class="room-actions">
      <button type="button" class="bm-ghost-btn" data-create-room ${busy ? 'disabled' : ''}>创建房间</button>
      <form data-join-form><input aria-label="6 位房间码" placeholder="6 位房间码" value="${esc(code)}" autocapitalize="characters" spellcheck="false" required pattern="[A-Za-z0-9]{6}">
      <button class="bm-ghost-btn" ${busy ? 'disabled' : ''}>加入</button></form></div>`}
      <p class="room-status" role="status">${esc(message)}</p></details></div>`;
  };
  function bind(el: HTMLElement) {
    const nick = el.querySelector<HTMLInputElement>('[data-nickname]');
    if (nick) nick.oninput = () => { nickname = nick.value; };
    const label = el.querySelector<HTMLInputElement>('[data-room-title]');
    if (label) label.oninput = () => { title = label.value; };
    const details = el.querySelector<HTMLDetailsElement>('details')!;
    if (revealLobby) {
      revealLobby = false;
      requestAnimationFrame(() => document.querySelector('.room-panel')?.scrollIntoView({ block:'center' }));
    }
    details.ontoggle = () => { if (!room.role) opened = details.open; };
    const input = el.querySelector<HTMLInputElement>('.room-actions input');
    if (input) input.oninput = () => {
      code = input.value.normalize('NFKC').replace(/\s/g, '').toUpperCase();
      if (code !== input.value) input.value = code;
    };
    async function connect(join: boolean) {
      if (busy) return;
      opened = true; busy = true; message = '正在连接…'; refresh(false);
      try {
        try { localStorage.setItem('arena-nickname', nickname); } catch {}
        if (join) await room.join(code, nickname); else await room.create(nickname, title);
      } catch (err) {
        message = err instanceof Error ? err.message : '无法连接房间，请重试。';
      } finally { busy = false; refresh(false); }
    }
    const create = el.querySelector<HTMLButtonElement>('[data-create-room]');
    if (create) create.onclick = () => connect(false);
    const join = el.querySelector<HTMLFormElement>('form');
    if (join) join.onsubmit = e => { e.preventDefault(); void connect(true); };
    const leave = el.querySelector<HTMLButtonElement>('[data-leave-room]');
    if (leave) leave.onclick = () => room.leave();
    const invite = el.querySelector<HTMLButtonElement>('[data-copy-invite]');
    if (invite) invite.onclick = async () => {
      const url = room.inviteUrl;
      if (!url) return;
      try { message = await copyText(url) ? '邀请链接已复制，发给好友后让对方点「加入」。' : url; }
      catch { message = url; }
      refresh(false);
    };
    const copy = el.querySelector<HTMLButtonElement>('[data-copy-room]');
    if (copy) copy.onclick = async () => {
      try { message = await copyText(room.code) ? '房间码已复制' : '请选中上方房间码，手动复制。'; }
      catch { message = '请选中上方房间码，手动复制。'; }
      refresh(false);
    };
  }
  return { markup, bind };
}
