import { Peer } from 'peerjs';

const prefix = 'boomerang-arena-online-v1-';
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const hostMessages = new Set(['config', 'start', 'state', 'end']);
const guestMessages = new Set(['ready', 'input']);

class PeerRoom extends EventTarget {
  role = null;
  code = '';
  paired = false;
  peer = null;
  channel = null;
  cancel = null;

  get inviteUrl() {
    if (this.role !== 'host') return '';
    const url = new URL('https://bruce201333333.github.io/boomerang-arena-online/ep11/play.html');
    url.searchParams.set('room', this.code);
    return url.href;
  }

  create() {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), n => alphabet[n % 32]).join('');
    return this.connect('host', code);
  }

  join(value) {
    const code = value.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return Promise.reject(new Error('请核对 6 位房间码'));
    return this.connect('guest', code);
  }

  async connect(role, code) {
    if (this.peer) throw new Error('请先离开当前房间');
    const host = role === 'host';
    const peer = new Peer(host ? prefix + code : prefix + crypto.randomUUID());
    this.peer = peer;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail('连接超时，请用浏览器打开游戏，或切换网络重试'), 25000);
      this.cancel = reason => { clearTimeout(timer); reject(new Error(reason)); };
      const fail = reason => { if (this.peer === peer) this.leave(reason); };
      const ready = paired => {
        clearTimeout(timer);
        this.cancel = null;
        Object.assign(this, { role, code, paired });
        this.change();
        resolve(code);
      };
      const attach = channel => {
        this.channel = channel;
        channel.on('open', () => {
          if (this.channel !== channel) return;
          if (host) {
            channel.send({type: 'welcome'});
            ready(true);
          }
        });
        channel.on('data', message => {
          if (this.channel !== channel) return;
          if (!host && !this.paired && message?.type === 'welcome') { ready(true); return; }
          if (this.paired && (host ? guestMessages : hostMessages).has(message?.type)) {
            this.dispatchEvent(new CustomEvent(message.type, {detail: message.payload}));
          }
        });
        channel.on('close', () => fail('对方已离开或连接中断，请重新建房'));
        channel.on('error', () => fail('玩家之间的连接失败，请切换网络重试'));
      };
      peer.on('connection', channel => {
        if (!host || this.channel || this.peer !== peer) { channel.close(); return; }
        attach(channel);
      });
      peer.on('open', () => {
        if (host) ready(false);
        else attach(peer.connect(prefix + code, { reliable: true, serialization: 'binary' }));
      });
      peer.on('error', err => fail(err.type === 'peer-unavailable' ? '房间当前不在线。请房主保持房间页面打开，并发送当前房间的邀请链接' : '联机服务连接失败，请重新建房或切换网络'));
      peer.on('disconnected', () => { if (!this.paired) fail('房间连接中断，请重试'); });
    });
  }

  change() {
    this.dispatchEvent(new CustomEvent('change', {detail: {role: this.role, code: this.code, paired: this.paired}}));
  }

  send(type, payload) {
    const channel = this.channel;
    if (!this.paired || !channel?.open || !(this.role === 'host' ? hostMessages : guestMessages).has(type)) return false;
    if (channel.dataChannel.bufferedAmount > 1024 * 1024) { this.leave('网络积压，请重新加入房间'); return false; }
    channel.send({type, payload});
    return true;
  }

  leave(reason = '已离开房间') {
    const peer = this.peer;
    if (!peer) return;
    const wasMember = !!this.role;
    this.cancel?.(reason);
    Object.assign(this, { peer: null, channel: null, cancel: null, role: null, code: '', paired: false });
    peer.destroy();
    this.change();
    if (wasMember) this.dispatchEvent(new CustomEvent('disconnect', {detail: reason}));
  }
}

window.ArenaRoom = new PeerRoom();
