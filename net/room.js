// The simulator lives on the host. All game messages stay on one ordered socket.
class RoomConnection extends EventTarget {
  role = null;
  code = '';
  paired = false;
  #socket = null;

  create() {
    return this.#connect('create', '');
  }

  join(code) {
    const normalized = String(code).trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(normalized)) {
      return Promise.reject(new Error('请输入房主提供的 6 位房间码'));
    }
    return this.#connect('join', normalized);
  }

  async #connect(action, code) {
    if (this.#socket) throw new Error('请先离开当前房间');
    if (!['http:', 'https:'].includes(location.protocol)) {
      throw new Error('请通过联机服务的网址打开游戏');
    }
    const url = new URL('/room-socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    this.#socket = socket;
    await new Promise((resolve, reject) => {
      let reason = '联机服务连接中断，请重新创建或加入房间';
      const timeout = setTimeout(() => close('连接超时，请检查联机服务地址'), 10000);
      const close = (message) => {
        reason = message;
        socket.close();
      };

      socket.onopen = () => socket.send(JSON.stringify({ type: action, code }));
      socket.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'error' || msg.type === 'closed') {
          close(msg.message);
          return;
        }
        if (this.#socket !== socket) return;
        if (msg.type === 'joined') {
          clearTimeout(timeout);
          this.role = msg.role;
          this.code = msg.code;
          this.paired = msg.paired;
          this.#change();
          resolve();
        } else if (msg.type === 'paired') {
          this.paired = true;
          this.#change();
        } else {
          this.dispatchEvent(new CustomEvent(msg.type, { detail: msg.payload }));
        }
      };
      socket.onerror = () => {
        if (!this.role) reason = '连接失败，请通过联机服务的网址打开游戏';
      };
      socket.onclose = () => {
        clearTimeout(timeout);
        reject(new Error(reason));
        if (this.#socket !== socket) return;
        this.#reset(reason);
      };
    });
    return this.code;
  }

  send(type, payload) {
    const socket = this.#socket;
    if (!this.paired || socket?.readyState !== WebSocket.OPEN) return false;
    if (socket.bufferedAmount > 1024 * 1024) {
      this.#reset('网络积压，请重新进入房间');
      socket.close();
      return false;
    }
    socket.send(JSON.stringify({ type, payload }));
    return true;
  }

  leave() {
    const socket = this.#socket;
    if (!socket) return;
    this.#reset('已离开房间');
    socket.close();
  }

  #change() {
    const { role, code, paired } = this;
    this.dispatchEvent(new CustomEvent('change', { detail: { role, code, paired } }));
  }

  #reset(reason) {
    const wasInRoom = Boolean(this.role);
    this.#socket = null;
    this.role = null;
    this.code = '';
    this.paired = false;
    this.#change();
    if (wasInRoom) this.dispatchEvent(new CustomEvent('disconnect', { detail: reason }));
  }
}

window.ArenaRoom = new RoomConnection();
