export interface AssistSettings {
  slow: number;
  linger: number;
  reach: number;
  aim: boolean;
}
export type AidTarget = 'host' | 'guest';

const options = {
  slow: { name: '子弹时间', hint: '放慢全场动作，给你更多反应时间。', values: [1, 0.5, 0.25, 0.1], labels: ['原速', '0.5×', '0.25×', '0.1×'] },
  linger: { name: '劈砍判定时间', hint: '挥刀后，晚一点进入刀口的角色也可能被命中。', values: [0, 3, 6], labels: ['原版', '+0.15 秒', '+0.3 秒'] },
  reach: { name: '劈砍距离', hint: '延长持镖挥刀的攻击距离，飞踢距离保持原样。', values: [1, 1.3, 1.6], labels: ['原版', '×1.3', '×1.6'] },
};
type Setting = keyof typeof options;

export function normalizeAssist(raw: unknown): AssistSettings {
  const pref = raw && typeof raw === 'object' ? raw as Partial<AssistSettings> : {};
  const read = (key: Setting) => options[key].values.find(v => v === pref[key]) ?? options[key].values[0];
  return { slow: read('slow'), linger: read('linger'), reach: read('reach'), aim: pref.aim === true };
}

export function aidLabels(a: AssistSettings): string[] {
  const labels: string[] = [];
  if (a.slow !== 1) labels.push('子弹时间 ' + a.slow + '×');
  if (a.linger) labels.push('劈砍判定 +' + a.linger / 20 + ' 秒');
  if (a.reach !== 1) labels.push('劈砍距离 ×' + a.reach);
  if (a.aim) labels.push('瞄准吸附');
  return labels;
}

export function aidPanel(a: AssistSettings, open: boolean, online: boolean, target: AidTarget) {
  const count = aidLabels(a).length;
  const rows = (Object.keys(options) as Setting[]).map(key => {
    const opt = options[key];
    return `<div class="aid-option"><div class="bm-label">${opt.name}</div><p class="sub">${opt.hint}</p>
      <div class="bm-segbar" role="group" aria-label="${opt.name}">${opt.values.map((v, i) =>
        `<button type="button" data-aid-${key}="${v}" aria-pressed="${v === a[key]}">${opt.labels[i]}</button>`).join('')}</div></div>`;
  });
  return `<details class="bm-card bm-aid" ${open ? 'open' : ''}>
    <summary>人类辅助（黑科技）<span data-aid-count>${count ? '已开启 ' + count + ' 项' : '已关闭'}</span></summary>
    ${rows.join('')}
    <label class="bm-check"><input type="checkbox" id="aid-aim" ${a.aim ? 'checked' : ''}><span>瞄准吸附<small>投镖时，准星左右各约 25°、16 米内有敌人就会修正方向。近战优先瞄向 3 米内最近的敌人。</small></span></label>
    ${online ? `<label class="bm-field"><span>个人辅助给谁</span><select id="aid-target"><option value="host">房主</option><option value="guest" ${target === 'guest' ? 'selected' : ''}>访客</option></select></label><p class="sub">子弹时间影响双方。劈砍和瞄准辅助只给所选玩家。</p>` : ''}
    <p class="sub aid-rating-note">这些设置在开局时生效。多局定级使用原版规则。</p>
  </details>`;
}

export function bindAidPanel(el: HTMLElement, a: AssistSettings, toggle: (open: boolean) => void, changed: (target?: AidTarget) => void) {
  const panel = el.querySelector<HTMLDetailsElement>('.bm-aid')!;
  panel.ontoggle = () => toggle(panel.open);
  function save(target?: AidTarget) {
    const count = aidLabels(a).length;
    panel.querySelector('[data-aid-count]')!.textContent = count ? '已开启 ' + count + ' 项' : '已关闭';
    changed(target);
  }
  for (const key of Object.keys(options) as Setting[]) {
    const attr = 'data-aid-' + key;
    const buttons = panel.querySelectorAll<HTMLButtonElement>('[' + attr + ']');
    buttons.forEach(btn => btn.onclick = () => {
      a[key] = Number(btn.getAttribute(attr));
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      save();
    });
  }
  const aim = panel.querySelector<HTMLInputElement>('#aid-aim')!;
  aim.onchange = () => { a.aim = aim.checked; save(); };
  const target = panel.querySelector<HTMLSelectElement>('#aid-target');
  if (target) target.onchange = () => save(target.value === 'guest' ? 'guest' : 'host');
}
