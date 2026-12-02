import { Peer } from 'peerjs';

const prefix = 'boomerang-party-v2-';
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const hostMessages = new Set(['config', 'start', 'state', 'end']);
const guestMessages = new Set(['ready', 'input']);
const clean = (text, fallback) => Array.from(String(text ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}_ ·-]/gu, '').trim()).slice(0, 16).join('') || fallback;

class PeerRoom extends EventTarget {
  role = null;
  code = '';
  members = [];
  title = '';
  locked = false;
  peer = null;
  channels = new Map();
  cancel = null;

  get paired() { return this.members.length > 1; }
  get inviteUrl() {
    if (this.role !== 'host') return '';
    const url = new URL('https://bruce201333333.github.io/boomerang-arena-online/ep11/play.html');
    url.searchParams.set('room', this.code);
    return url.href;
  }

  create(name, title) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), n => alphabet[n % 32]).join('');
    return this.connect('host', code, name, title);
  }

  join(value, name) {
    const code = value.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw new Error('请核对 6 位房间码');
    return this.connect('guest', code, name);
  }

  async connect(role, code, nickname, title) {
    if (this.peer) throw new Error('请先离开当前房间');
    const host = role === 'host';
    const name = clean(nickname, host ? '房主' : '玩家');
    const peer = new Peer(prefix + (host ? code : crypto.randomUUID()));
    this.peer = peer;
    return new Promise((resolve, reject) => {
      const fail = reason => { if (this.peer === peer) this.leave(reason); };
      const timer = setTimeout(() => fail('连接超时，请用系统浏览器打开邀请链接并检查网络'), 30000);
      this.cancel = reason => { clearTimeout(timer); reject(new Error(reason)); };
      const ready = () => {
        clearTimeout(timer);
        this.cancel = null;
        this.role = role;
        this.code = code;
        this.change();
        resolve(code);
      };
      const attach = channel => {
        const id = channel.peer;
        this.channels.set(id, channel);
        const deadline = setTimeout(() => { if (this.channels.get(id) === channel && !this.members.some(p=>p.id===id)) channel.close(); }, 30000);
        channel.on('open', () => {
          if (!host) channel.send({type: 'hello', name});
        });
        channel.on('data', msg => {
          if (this.channels.get(id) !== channel || !msg) return;
          if (host && msg.type === 'hello') {
            if (this.members.some(p=>p.id===id)) return;
            if (this.locked || this.members.length >= 10) {
              channel.send({type:'rejected', reason:this.locked ? '比赛正在进行，请等本局结束再加入' : '房间已满（10人）'});
              return;
            }
            this.members.push({id, name:clean(msg.name, '玩家')});
            clearTimeout(deadline);
            this.publishRoster();
          } else if (!host && msg.type === 'rejected') fail(String(msg.reason).slice(0,80));
          else if (!host && msg.type === 'roster') {
            if (!Array.isArray(msg.members) || msg.members.length > 10 || !msg.members.some(p=>p?.id===peer.id)) return;
            this.members = msg.members.map(p=>({id:String(p.id), name:clean(p.name,'玩家')}));
            this.title = clean(msg.title,'好友房间');
            clearTimeout(deadline);
            if (!this.role) ready(); else this.change();
          } else if (this.paired && (host ? guestMessages : hostMessages).has(msg.type) && (!host || this.members.some(p=>p.id===id))) {
            this.dispatchEvent(new CustomEvent(msg.type,{detail:host ? {...msg.payload, sender:id} : msg.payload}));
          }
        });
        const drop = () => {
          clearTimeout(deadline);
          if (this.channels.get(id)!==channel) return;
          this.channels.delete(id);
          if (!host) { fail('与房主的连接已断开'); return; }
          if (!this.members.some(p=>p.id===id)) return;
          this.members = this.members.filter(p=>p.id!==id);
          if (this.locked) this.dispatchEvent(new CustomEvent('disconnect',{detail:'玩家离开，本局结束，请重新开局'}));
          this.publishRoster();
        };
        channel.on('close',drop);
        channel.on('error',()=>{ drop(); channel.close(); });
      };
      peer.on('connection', channel => {
        if (host && this.peer===peer && !this.channels.has(channel.peer) && this.channels.size<20) attach(channel);
        else channel.close();
      });
      let registered = false;
      let retryCount = 0;
      const reconnect = () => {
        if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
        if (retryCount >= 4) { if (!this.paired) fail('房间已下线，请重新建房'); return; }
        setTimeout(() => {
          if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
          try { peer.reconnect(); } catch { reconnect(); }
        }, Math.min(4000, 500 * 2 ** retryCount++));
      };
      peer.on('open', () => {
        retryCount = 0;
        if (registered) return;
        registered = true;
        if (host) {
          this.title = clean(title, name+'的房间');
          this.members = [{id:peer.id,name}];
          ready();
        } else attach(peer.connect(prefix+code,{reliable:true,serialization:'binary'}));
      });
      peer.on('error',err=> {
        if (registered && err.type === 'network') return;
        if (host && this.role && err.type==='peer-unavailable') return;
        fail(err.type==='peer-unavailable' ? '房间未上线，请让房主保持页面打开并发送新邀请' : '配对服务连接失败，请用系统浏览器重试');
      });
      peer.on('disconnected',()=>{ if (registered) reconnect(); else fail('配对服务连接中断，请重新连接'); });
    });
  }

  change() { this.dispatchEvent(new CustomEvent('change',{detail:{role:this.role,paired:this.paired,code:this.code}})); }
  publishRoster() {
    const packet = {type:'roster',members:this.members,title:this.title};
    for (const p of this.members.slice(1)) this.channels.get(p.id)?.send(packet);
    this.change();
  }
  send(type,payload,target) {
    if (!this.paired || !(this.role==='host' ? hostMessages : guestMessages).has(type)) return false;
    const ids = target ? [target] : this.role==='host' ? this.members.slice(1).map(p=>p.id) : [this.members[0].id];
    for (const id of ids) {
      const channel = this.channels.get(id);
      if (!channel?.open || channel.dataChannel.bufferedAmount > 1024*1024) return false;
      channel.send({type,payload});
    }
    return true;
  }
  leave(reason='已离开房间') {
    if (!this.peer) return;
    const peer=this.peer, member=!!this.role;
    this.cancel?.(reason);
    this.channels.clear();
    Object.assign(this,{role:null,peer:null,code:'',title:'',members:[],locked:false,cancel:null});
    peer.destroy();
    this.change();
    if (member) this.dispatchEvent(new CustomEvent('disconnect',{detail:reason}));
  }
}
window.ArenaRoom = new PeerRoom();
