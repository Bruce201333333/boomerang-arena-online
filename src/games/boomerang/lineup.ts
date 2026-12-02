import type { SeatSpec } from './match';
import { esc } from '../../common/ui';
import { displayName } from './teams';

type Selection = { bots?: Record<number, string>; kings?: Record<number, number>; guest?: number };
type Kings = [number, number];
const storageKey = 'boomerang-squads-v1';
const knownBots = new Set<string>();
export function registerSquadBots(ids: string[]) {
  ids.forEach(id => knownBots.add(id));
}

function loadSelections(): Record<string, Selection> {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}
const selections = loadSelections();
const partyPositions = new Map<number, Map<string, number>>();
function selection(mode: number): Selection {
  const value = selections[mode];
  return value && typeof value === 'object' ? value : {};
}
function store(mode: number, value: Selection) {
  selections[mode] = value;
  try { localStorage.setItem(storageKey, JSON.stringify(selections)); } catch { /* private mode */ }
}

export function getLineup(mode: number, baseSeats: SeatSpec[], options: {
  makeBot: (id: string) => SeatSpec; makeHuman: (key: string) => SeatSpec; defaultKings?: Kings;
}) {
  const saved = selection(mode);
  const host = baseSeats.findIndex(seat => seat.human);
  const half = baseSeats.length / 2;
  const defaultGuest = mode >= 2 ? (host < half ? half : 0) : 1;
  let guestSeat = -1;
  if (window.ArenaRoom?.role === 'host') {
    const chosen = saved.guest ?? defaultGuest;
    guestSeat = Number.isInteger(chosen) && chosen >= 0 && chosen < baseSeats.length && chosen !== host ? chosen : defaultGuest;
  }
  const seats = baseSeats.map((seat, index) => {
    if (index === guestSeat) {
      return { ...options.makeHuman(seat.charKey || 'astra'), name: '访客', remote: true };
    }
    if (index === host && guestSeat >= 0) return { ...seat, name: '房主' };
    const selected = saved.bots?.[index];
    return !seat.human && selected && knownBots.has(selected) ? options.makeBot(selected) : seat;
  });
  const members = window.ArenaRoom?.members;
  if (host >= 0 && guestSeat >= 0 && members?.length) {
    const available = [guestSeat, ...baseSeats.map((_, i) => i).filter(i => i !== host && i !== guestSeat)];
    const placed = new Map<string, number>();
    for (const member of members.slice(1)) {
      const preferred = partyPositions.get(mode)?.get(member.id);
      if (preferred !== undefined && available.includes(preferred)) {
        placed.set(member.id, preferred);
        available.splice(available.indexOf(preferred), 1);
      }
    }
    const originalBot = saved.bots?.[guestSeat];
    seats[guestSeat] = originalBot && knownBots.has(originalBot) ? options.makeBot(originalBot) : baseSeats[guestSeat];
    seats[host] = { ...baseSeats[host], name: members[0].name, memberId: members[0].id };
    for (const member of members.slice(1)) {
      const index = placed.get(member.id) ?? available.shift();
      if (index === undefined) continue;
      seats[index] = { ...options.makeHuman(baseSeats[index].charKey || 'astra'), name: member.name, memberId: member.id, remote: true };
    }
  }
  let kings: Kings | undefined;
  if (mode === 5) {
    kings = [...(options.defaultKings ?? [0, half])];
    for (const team of [0, 1]) {
      const index = saved.kings?.[team];
      if (typeof index === 'number' && Number.isInteger(index) && index >= team * half && index < (team + 1) * half) kings[team] = index;
    }
  }
  return { seats, kings, guestSeat };
}

export function seatName(seat: SeatSpec) {
  return seat.human ? seat.name : displayName(seat.bot || seat.name) + (seat.bot?.endsWith('-t') ? ' · 终版' : '');
}

export function kingField(team: number, seats: SeatSpec[], king: number) {
  const size = seats.length / 2;
  const options = seats.slice(team * size, (team + 1) * size).map((seat, i) =>
    `<option value="${team * size + i}"${team * size + i === king ? ' selected' : ''}>${i + 1} · ${esc(seatName(seat))}</option>`).join('');
  return `<label class="bm-field squad-king"><span>♛ ${team ? '右' : '左'}队国王</span><select data-king="${team}">${options}</select></label>`;
}

export function lineupFields(mode: number, seats: SeatSpec[], kings: Kings | undefined, guestSeat: number,
    botOptions: (id: string, teamFirst: boolean) => string) {
  if (mode === 0) return '';
  const size = seats.length / 2;
  const sideName = (index: number) => index < size ? '左队' : '右队';
  const pos = (index: number) => mode >= 2 ? index % size + 1 : index + 1;
  const humanIndex = seats.findIndex(s => s.human && !s.remote);
  const positionOptions = seats.map((seat, i) => i === humanIndex ? '' :
    `<option value="${i}"${guestSeat === i ? ' selected' : ''}>${mode >= 2 ? sideName(i) + (sideName(i) === sideName(humanIndex) ? '（队友）' : '（对手）') + ' · ' : ''}${pos(i)} 号位</option>`).join('');
  const members = window.ArenaRoom?.members;
  const positions = members ? seats.filter(s => s.remote).map(s => {
    const items = seats.map((v, i) => i === humanIndex ? '' : `<option value="${i}"${s === v ? ' selected' : ''}>${mode >= 2 ? sideName(i) : ''}${pos(i)} 号位</option>`).join('');
    return `<label class="bm-field"><span>${esc(s.name)}的位置</span><select data-member-seat="${esc(s.memberId || '')}">${items}</select></label>`;
  }).join('') : '';
  const seatRow = (seat: SeatSpec, i: number) => {
    const label = `${mode >= 2 ? sideName(i) : ''}${pos(i)} 号位`;
    const field = seat.human ? `<strong class="squad-human">${esc(seatName(seat))}</strong>` :
      `<select aria-label="${label} AI" data-squad-seat="${i}">${botOptions(seat.bot!, mode >= 3)}</select>`;
    return `<div class="squad-seat"><span aria-hidden="true">${pos(i)}</span>${field}</div>`;
  };
  const columns = [0, 1].map(team => `<div class="bm-teamcol s${team}"><h4>${team ? '右' : '左'}队${sideName(humanIndex) === sideName(team * size) ? ' · 你的队伍' : ''}</h4>
    ${seats.slice(team * size, (team + 1) * size).map((seat, i) => seatRow(seat, team * size + i)).join('')}
    ${kings ? kingField(team, seats, kings[team]) : ''}</div>`).join('');
  return `<div class="bm-label">参战阵容<button type="button" class="squad-reset" data-reset-squad>恢复默认阵容</button></div>
    ${members ? positions : guestSeat >= 0 ? `<label class="bm-field"><span>好友的位置</span><select data-guest-seat>${positionOptions}</select></label>` : ''}
    ${mode >= 2 ? `<div class="bm-teams squad-teams">${columns}</div>` : `<div class="bm-seats">${seats.map(seatRow).join('')}</div>`}
    ${kings ? '<p class="bm-mapdesc">国王有三条命，落坑会直接出局。先让对方国王出局的一队获胜。</p>' : ''}`;
}

export function bindLineup(root: HTMLElement, mode: number, refresh: () => void) {
  const saved = selection(mode);
  root.querySelectorAll<HTMLSelectElement>('[data-squad-seat]').forEach(el => el.onchange = () => {
    store(mode, { ...saved, bots: { ...saved.bots, [Number(el.dataset.squadSeat)]: el.value } });
    refresh();
  });
  root.querySelectorAll<HTMLSelectElement>('[data-king]').forEach(el => el.onchange = () => {
    store(mode, { ...saved, kings: { ...saved.kings, [Number(el.dataset.king)]: Number(el.value) } });
    refresh();
  });
  const memberSeats = Array.from(root.querySelectorAll<HTMLSelectElement>('[data-member-seat]'));
  const assignments = new Map(memberSeats.map(el => [el.dataset.memberSeat!, Number(el.value)]));
  for (const select of memberSeats) select.onchange = () => {
    const id = select.dataset.memberSeat!, next = Number(select.value), previous = assignments.get(id)!;
    for (const [other, seat] of assignments) if (seat === next) assignments.set(other, previous);
    assignments.set(id, next);
    partyPositions.set(mode, assignments);
    refresh();
  };
  const friend = root.querySelector<HTMLSelectElement>('[data-guest-seat]');
  if (friend) friend.onchange = () => { store(mode, { ...saved, guest: Number(friend.value) }); refresh(); };
  const reset = root.querySelector<HTMLButtonElement>('[data-reset-squad]');
  if (reset) reset.onclick = () => { partyPositions.delete(mode); store(mode, {}); refresh(); };
}
