// 房主运行裁判和全部 AI。访客只从本地目录解析选手和地图，再按序播放房主发来的裁判帧。
import { parseEventLine, parseGhostLine, parseStateLine } from './engine';
import type { AssistSettings } from './assist';
import type { SeatSpec } from './match';
import { MODE_PLAYERS, type Ep11Data, type GameMode, type ParsedReplay } from './types';
import { VOX_KEYS } from './data';

export interface RoomStart {
  id: number;
  mode: GameMode;
  map: string;
  seed: number;
  bots: (string | null)[];
  host: number;
  guest: number;
  hostChar: string;
  guestChar: string;
  humans?: ({name: string; charKey: string} | null)[];
  delay: boolean;
  kings?: [number, number];
  aids?: AssistSettings;
  aidTarget?: 'host' | 'guest';
}

export function matchSeats(spec: RoomStart, data: Ep11Data, makeBot: (id: string) => SeatSpec, makeHuman: (key: string) => SeatSpec) {
  const count = MODE_PLAYERS[spec.mode];
  const seat = (n: number) => Number.isInteger(n) && n >= 0 && n < count;
  if (!Number.isSafeInteger(spec.id) || !Number.isSafeInteger(spec.seed)
    || !data.maps.some(m => m.id === spec.map && m.modes.includes(spec.mode))
    || !Array.isArray(spec.bots) || spec.bots.length !== count || !seat(spec.host) || !seat(spec.guest) || spec.host === spec.guest
    || (spec.aidTarget !== undefined && spec.aidTarget !== 'host' && spec.aidTarget !== 'guest')
    || (spec.mode === 5 && (!Array.isArray(spec.kings) || spec.kings.length !== 2 || !spec.kings.every(seat)
      || spec.kings[0] >= 5 || spec.kings[1] < 5))) throw new Error('房主发来的开局设置无效');
  return spec.bots.map((id, i) => {
    const person = spec.humans?.[i];
    if (person || i === spec.host || i === spec.guest) {
      const key = person?.charKey ?? (i === spec.host ? spec.hostChar : spec.guestChar);
      if (!VOX_KEYS.some(([k]) => k === key)) throw new Error('未知的玩家造型');
      return { ...makeHuman(key), name: person?.name?.replace(/[^\p{L}\p{N}_ ·-]/gu, '').slice(0, 32) || (i === spec.host ? '房主' : '访客'), remote: i !== spec.host };
    }
    if (!data.bots.some(bot => bot.id === id)) throw new Error('未知的 AI 选手');
    return makeBot(id!);
  });
}

export interface RoomFrame { id: number; state: string; ghosts: string; events: string[] }
export function receiveFrame(replay: ParsedReplay, packet: RoomFrame) {
  if (typeof packet.state !== 'string' || !/^S [0-9 |\-]+$/.test(packet.state)
    || typeof packet.ghosts !== 'string' || !Array.isArray(packet.events)) throw new Error('收到无效裁判帧');
  const count = replay.players.length;
  const frame = parseStateLine(packet.state, count, replay.mode, replay.kings);
  // Both clients have already drawn the spawn positions during scene loading.
  if (frame.t === 0 && replay.frames.length === 1) replay.frames.length = 0;
  if (frame.t !== replay.frames.length) throw new Error('裁判帧中断，请重新开局');
  const previous = replay.frames.at(-1);
  if (previous) for (const line of packet.events) {
    if (typeof line !== 'string' || !/^E \d+ [A-Z_0-9]+( -?\d+){4}$/.test(line)) throw new Error('收到无效对局事件');
    const event = parseEventLine(line);
    if (event) previous.events.push(event);
  }
  if (packet.ghosts) Object.assign(frame, parseGhostLine(packet.ghosts, count));
  replay.frames.push(frame);
  return { frame, previous };
}

export const idleAction = '0 0 0 0 0 0';
export function validAction(line: unknown): line is string {
  if (typeof line !== 'string' || line.length > 40 || !/^-?\d+( -?\d+){5}$/.test(line)) return false;
  const [mx, my, action, ax, ay, msg] = line.split(' ').map(Number);
  return [mx, my, ax, ay].every(v => Math.abs(v) <= 1000) && action >= 0 && action <= 4 && msg === 0;
}
