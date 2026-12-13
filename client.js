// 技术罗盘 · 开源早报。宿主 React 负责挂载，所有数据走同源插件接口。
window.__ModuleLoader__.load({
  id: 'dsh-stack-compass',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;

    const REPORT = '/project-ops/stack-report';
    const PROJECT = '/project-ops/project';
    const PREPARE = '/project-ops/project/prepare';
    const CONFIRM = '/project-ops/project/confirm';
    const BROWSE = '/project-ops/browse';
    const OVERVIEW = '/project-ops/ai-overview';
    const PROBE = '/project-ops/ecosystem/probe';
    const ADAPTERS = '/project-ops/ecosystem/adapters';
    const WORKSPACES = '/project-ops/workspaces';
    const TRENDING = '/project-ops/trending';
    const RECOMMEND = '/project-ops/ai-recommend';
    const UPDATES = '/project-ops/updates';
    const PREFLIGHT = '/project-ops/updates/preflight';
    const APPLY = '/project-ops/updates/apply';
    const AI = '/project-ops/ai-interpret';
    const DENSITY_KEY = 'project-ops-density';

    const RISK = {
      high: { label: '优先升级', color: 'var(--red)' },
      medium: { label: '建议排期', color: 'var(--orange)' },
      low: { label: '可顺手升', color: 'var(--blue)' },
      unknown: { label: '待核验', color: 'var(--dsw-alias-label-tertiary,var(--sub))' },
      ok: { label: '已是最新', color: 'var(--green)' },
      types: { label: '类型定义', color: 'var(--dsw-alias-state-done-primary,var(--sub))' },
    };
    const RISK_ORDER = Object.keys(RISK);
    const URGENCY = { now: '现在就做', soon: '排进本迭代', later: '可以等', none: '不必处理' };
    const SOURCE = { all: '全部', deps: '依赖', plugins: '插件', skills: 'Skill' };
    const PERIODS = { daily: '日榜', weekly: '周榜', archive: '归档' };
    const ICONS = {
      folder: 'M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
      down: 'M6 9l6 6 6-6', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
      reload: 'M20 11a8 8 0 0 0-14-4L4 10m0-5v5h5m-5 3a8 8 0 0 0 14 4l2-3m0 5v-5h-5',
      idea: 'M10 21h4m-4-4h4c0-4 4-4 4-9a6 6 0 1 0-12 0c0 5 4 5 4 9zm-8-6h1m18 0h1M2 3l1 1m18 0 1-1',
      star: 'M12 3l2.9 5.7 6.3 1-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.3-1z',
      search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
      calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2m3-2v4m8-4v4M3 11h18',
    };
    function glyph(name, size = 16) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: ICONS[name] }));
    }
    // 首条插图内嵌在客户端包中，不要求宿主额外挂静态资源路径。
    const COVER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 198 150" fill="none">
  <defs>
    <pattern id="grid" x="5" y="4" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".75" fill="#b6b5b2"/></pattern>
    <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M1 0V4" stroke="#22282b" stroke-width=".9"/></pattern>
    <g id="page" stroke="#242526" stroke-width="1.4" stroke-linejoin="round">
      <path d="M15 50l79-37 79 37v6L94 94 15 56Z" fill="white"/>
      <path d="M94 88v6l79-38v-6Z" fill="url(#hatch)"/>
      <path d="M15 50l79 38 79-38"/>
    </g>
  </defs>
  <rect x="1" y="1" width="196" height="148" fill="url(#grid)"/>
  <path d="M15 36v74M94 2v146M173 31v82M3 91l93 47 96-46" stroke="#929797" stroke-dasharray="3 4"/>
  <use href="#page" y="40"/>
  <path d="M15 70l79-37 79 37v6L94 114 15 76Z" fill="#c74230" stroke="#9c3023" stroke-width="1.4"/>
  <path d="M15 70l79 38 79-38" stroke="#fff"/>
  <use href="#page"/>
  <path d="M42 47l52-24 21 10-52 25z" fill="url(#hatch)"/>
  <path d="M71 62l49-24m-40 28 30-14m-21 18 48-23m-40 27 33-16" stroke="#252525" stroke-width="1.6"/>
  <path d="M109 53l40-19 30 14-42 20Z" fill="#c74230" stroke="#a42d22" stroke-width="1.3"/>
  <path d="M124 53l18-9m-10 13 29-14" stroke="white" stroke-width="1.4"/>
  <g stroke="#212529" stroke-width="1.1"><path d="M14 15h8m-4-4v8m156 113h8m-4-4v8"/><path d="M145 31V12h38" stroke="#bd3d2b"/></g>
  <circle cx="145" cy="34" r="3" fill="#bd3d2b"/><circle cx="185" cy="12" r="3" stroke="#bd3d2b" stroke-width="1.4" fill="#fff"/>
</svg>`);
    const formatError = e => e instanceof Error ? e.message : String(e);
    function loading(text) {
      return h('div', { className: 'po-loading', role: 'status' }, h('progress', { 'aria-label': text }), text);
    }
    function errorBox(error, retry) {
      return h('div', { className: 'po-alert', role: 'alert' }, error, ' ', retry && h('button', { className: 'po-text', onClick: retry }, '重试'));
    }
    function httpUrl(url) {
      try { const u = new URL(url); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
    }
    async function getJson(url, options) {
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error || '接口未返回有效结果（HTTP ' + res.status + '）');
      return data;
    }
    function postJson(url, body) {
      return getJson(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    }
    // 同一视图切日期或切项目时，旧请求不得把新结果覆盖掉。
    function useRead(url, revision = 0, scope = '') {
      const [state, set] = useState(null);
      const key = JSON.stringify([url, revision, scope]);
      useEffect(() => {
        if (!url) return undefined;
        const ctrl = new AbortController();
        getJson(url, { signal: ctrl.signal }).then(data => {
          if (!ctrl.signal.aborted) set({ key, data });
        }, error => {
          if (!ctrl.signal.aborted) set({ key, error: formatError(error) });
        });
        return () => ctrl.abort();
      }, [url, key]);
      return state?.key === key ? state : { loading: !!url };
    }
    function Overlay({ onClose, children, label }) {
      const ref = React.useRef(null);
      useEffect(() => {
        const dialog = ref.current;
        const before = document.activeElement;
        const focusable = () => [...dialog.querySelectorAll('button:enabled,input:enabled,select:enabled,a[href]')];
        (focusable()[0] || dialog).focus({ preventScroll: true });
        function trap(event) {
          if (event.key !== 'Tab' || event.target.closest('.po-mask') !== dialog) return;
          const nodes = focusable();
          const index = nodes.indexOf(document.activeElement);
          if (index === -1 || (event.shiftKey ? index === 0 : index === nodes.length - 1)) {
            event.preventDefault();
            (nodes[event.shiftKey ? nodes.length - 1 : 0] || dialog).focus();
          }
        }
        dialog.addEventListener('keydown', trap);
        return () => {
          dialog.removeEventListener('keydown', trap);
          if (before?.isConnected) before.focus({ preventScroll: true });
        };
      }, []);
      return h('div', { className: 'po-mask', ref, role: 'dialog', tabIndex: -1, 'aria-label': label, 'aria-modal': true,
        onClick: e => { e.stopPropagation(); if (e.currentTarget === e.target) onClose?.(); },
        onKeyDown: e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onClose?.(); } },
      }, children);
    }

    const CSS = `
.po-root {
  --paper:var(--dsw-alias-bg-base, Canvas); --tile:var(--dsw-alias-bg-layer-1,var(--paper));
  --fg:var(--dsw-alias-label-primary,CanvasText); --line:var(--dsw-alias-border-l3,color-mix(in srgb,var(--fg) 12%,transparent));
  --sub:color-mix(in srgb,var(--dsw-alias-label-secondary,var(--fg)) 75%,var(--fg));
  --copy:color-mix(in srgb,var(--fg) 82%,var(--paper)); --hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb,var(--fg) 6%,transparent));
  --red:var(--dsw-alias-state-error-primary,var(--fg)); --orange:var(--dsw-alias-state-warn-label,var(--sub));
  --green:var(--dsw-alias-state-success-primary,var(--fg)); --blue:var(--dsw-alias-state-business-primary,var(--sub));
  --accent:color-mix(in srgb,var(--red) 76%,var(--fg)); --soft:color-mix(in srgb,var(--accent) 9%,var(--tile));
  --code:var(--ds-font-family-code,ui-monospace,Menlo,monospace);
  position:relative; contain:layout paint; isolation:isolate; container:compass / inline-size;
  display:flex; flex-direction:column; height:100%; min-height:0; min-width:0; width:100%; overflow:hidden;
  background:var(--paper); color:var(--fg); font-family:inherit; font-size:var(--dsh-content-font-size,14px); line-height:1.5;
  font-variant-numeric:tabular-nums; text-align:left; font-style:normal; overflow-wrap:anywhere;
}
.po-root * {box-sizing:border-box;min-width:0}
.po-root :is(h2,h3,h4,p) {margin:0;font-style:normal}
.po-root h2 {font-size:1.2857em;font-weight:600;line-height:1.35;letter-spacing:-.025em}
.po-root strong {font-weight:600}
.po-root :where(input,button,select) {border:0;padding:0;background:transparent;color:inherit;font:inherit;line-height:1.4;font-variant-numeric:inherit}
.po-root :is(button,a,select,input[type=checkbox]) {touch-action:manipulation;cursor:pointer}
.po-root button {min-height:28px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;gap:6px;text-align:inherit}
.po-root button:disabled {opacity:.5;cursor:default}
.po-root button:enabled:hover {background:var(--hover)}
.po-root :is(button,a,input,select):focus-visible {outline:2px solid var(--accent);outline-offset:2px}
.po-root a {color:var(--accent);text-decoration:none;text-underline-offset:3px}
.po-root a:hover {text-decoration:underline}
.po-root svg {flex:none;vertical-align:middle}
.po-root .po-main {flex:1;overflow:auto;overscroll-behavior:contain;min-height:0;scroll-padding:74px 0 16px}
.po-root .po-wrap {max-width:1370px;margin:auto;padding:0 28px 36px}
.po-root :is(.po-head,.po-nav,.po-actions,.po-line,.po-switch,.po-byline,.po-calendar,.po-mode,.po-chips,.po-controls,.po-field,.po-sugg,.po-meta,.po-verline,.po-ai .top,.po-browse .bar,.po-browse .short,.po-mask .head,.po-mask .foot,.po-over .nm) {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.po-root .po-head {position:sticky;top:0;z-index:3;justify-content:space-between;padding:12px 0 16px;border-bottom:2px solid var(--fg);background:var(--paper)}
.po-root .po-brand {font-size:1.2857em;font-weight:600;letter-spacing:-.025em;padding-inline:4px;margin-left:-4px;gap:8px;min-height:32px;max-width:250px}
.po-root .po-brand svg:first-child {color:var(--accent)}
.po-root .po-nav button {color:var(--sub);padding-inline:10px}
.po-root .po-nav button[aria-current] {font-weight:600;color:var(--fg)}
.po-root .po-count {background:var(--hover);padding:1px 5px;border-radius:4px;font-size:12px;color:var(--copy)}
.po-root .po-btn,.po-root .po-chip,.po-root .po-sugg button,.po-root .po-browse .short button {border:1px solid var(--line);padding:5px 11px;min-height:32px;font-weight:500;background:var(--tile)}
.po-root .po-btn.primary {background:var(--fg);color:var(--paper);border-color:transparent}
.po-root .po-btn.primary:enabled:hover {background:color-mix(in srgb,var(--fg) 87%,var(--paper))}
.po-root .po-text {padding:2px 4px;color:var(--accent);font-weight:500;font-size:12px}
.po-root .po-tail,.po-root .grow,.po-root .close {margin-left:auto}
.po-root .po-dash {display:grid;grid-template-columns:minmax(0,1fr) clamp(297px,30cqw,375px);gap:30px;align-items:start}
.po-root .po-work {border-left:1px solid var(--line);padding-left:24px}
.po-root .po-section {padding-top:21px;outline:none}
.po-root .po-line {min-height:32px;gap:10px}
.po-root :is(.po-sub,.po-note,.po-foot,.po-svc,.po-ws-meta,.po-ws-path,.po-kv,.po-preview,.po-browse .path,.po-browse .mark,.po-pick .desc) {font-size:12px;line-height:1.6;color:var(--sub)}
.po-root .po-note {margin-top:10px;text-wrap:pretty}
.po-root .po-foot {border-top:1px solid var(--line);padding-top:10px;margin-top:16px}
.po-root :is(.po-loading,.po-empty) {padding:28px 6px;color:var(--sub);text-align:center;line-height:1.7}
.po-root .po-alert {margin-block:10px;padding:10px 12px;background:var(--soft);color:var(--fg);border-left:2px solid var(--accent);font-size:13px;line-height:1.6}
.po-root .po-loading progress {display:block;width:90px;height:5px;margin:0 auto 10px;accent-color:var(--accent)}
.po-root .po-input,.po-root .po-select {min-height:32px;max-width:100%;border:1px solid var(--line);padding:4px 8px;border-radius:7px;background:var(--tile);color:var(--fg);font-size:12px}
.po-root input::placeholder {color:var(--sub);opacity:1}
/* 早报正文与项目侧栏仅由主视图滚动。 */
.po-root .po-news {container:news / inline-size}
.po-root .po-news h2 {font:700 2.143em/1.4 'Songti SC','STSong','Noto Serif SC',serif;letter-spacing:.04em}
.po-root .po-imprint {font:500 12px/1.6 var(--code);letter-spacing:.08em;color:var(--accent);margin-left:6px}
.po-root .po-switch button {border-radius:0;min-height:32px;color:var(--sub);padding:0 6px}
.po-root .po-switch button[aria-pressed=true] {color:var(--accent);font-weight:600;box-shadow:inset 0 -2px currentColor}
.po-root .po-edition {margin:8px 0 12px;font-size:12px;color:var(--sub);gap:12px}
.po-root .po-calendar {gap:3px;flex-wrap:nowrap;color:var(--fg)}
.po-root .po-calendar button {width:28px;height:30px;border:1px solid var(--line)}
.po-root .po-calendar label {min-height:30px;display:inline-flex;align-items:center;gap:6px;border-radius:7px;border:1px solid var(--line);padding:0 6px}
.po-root .po-calendar select {min-height:28px;max-width:150px}
.po-root .po-calendar input {width:124px;min-height:28px}
.po-root .po-trend {border-top:1px solid var(--fg)}
.po-root .po-story {display:grid;grid-template-columns:38px minmax(0,1fr);gap:12px;padding:24px 0;border-bottom:1px solid var(--line)}
.po-root .po-rank {color:var(--sub);font:400 2.143em/1.05 Georgia,'Songti SC',serif;letter-spacing:-.035em}
.po-root .po-story:first-child .po-rank {color:var(--accent);font-weight:600}
.po-root .po-repo {font-size:1.2857em;letter-spacing:-.01em;line-height:1.5;overflow-wrap:anywhere}
.po-root .po-repo a {display:inline-block;min-height:24px;color:var(--fg);max-width:100%}
.po-root .po-repo a:hover {color:var(--accent)}
.po-root .po-owner {color:var(--sub)}
.po-root .po-byline {margin-top:6px;gap:10px;color:var(--sub);font-size:12px;min-height:20px}
.po-root .po-byline>span {display:inline-flex;align-items:center;gap:5px}
.po-root .po-dot {display:inline-block;width:8px;height:8px;flex:none;background:currentColor;border-radius:50%}
.po-root .po-positive {color:color-mix(in srgb,var(--green) 63%,var(--fg));font-weight:500}
.po-root .po-art {width:165px;height:125px;float:right;margin:14px 0 12px 22px;object-fit:contain}
body[data-ds-dark-theme] .po-root .po-art {filter:invert(1) hue-rotate(180deg)}
.po-root .po-trend-desc {font-size:1.14286em;margin-top:14px;line-height:1.6;overflow:visible;white-space:normal;text-wrap:pretty;overflow-wrap:anywhere;color:var(--copy)}
.po-root .po-trend-desc p {line-height:inherit;white-space:pre-wrap}
.po-root .po-trend-desc p+p {margin-top:14px}
.po-root .po-opinion {clear:both;margin-top:18px;padding-left:12px;line-height:1.65;border-left:2px solid var(--accent);color:var(--copy)}
.po-root .po-opinion b {margin-right:8px;color:var(--accent)}
.po-root .po-end {margin-top:14px;color:var(--sub);font-size:12px}
/* 只列出扫描到的项目分组，旁边的数字也是筛选入口。 */
.po-root .po-work {container:rail / inline-size}
.po-root .po-meter {display:flex;gap:3px;height:9px;margin:14px 0 8px}
.po-root .po-meter span {border-radius:2px;min-width:3px}
.po-root .po-legend {display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;margin-bottom:9px}
.po-root .po-legend button {padding-inline:5px;font-size:12px;color:var(--copy);width:100%}
.po-root .po-legend button strong {font-size:14px;font-weight:600;margin-left:auto;color:var(--fg)}
.po-root .po-legend button[aria-pressed=true],.po-root .po-chip.active {background:var(--soft);color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.po-root .po-search {position:relative;width:100%;display:flex;align-items:center;color:var(--sub)}
.po-root .po-search svg {position:absolute;left:8px;pointer-events:none}
.po-root .po-search input {width:100%;padding-left:30px}
.po-root .po-controls select {flex:1 1 95px}
.po-root .po-meta {margin:6px 0;min-height:28px;font-size:12px;color:var(--sub)}
.po-root .po-check {display:inline-flex;align-items:center;min-height:28px;gap:5px;cursor:pointer}
.po-root .po-check input {width:24px;height:24px;accent-color:var(--accent);margin:0 -3px 0 0;appearance:none;display:grid;place-items:center}
.po-root .po-check input:before {content:'';grid-area:1/1;width:14px;height:14px;border:1px solid var(--sub);border-radius:4px}
.po-root .po-check input:checked:before {background:var(--accent);border-color:var(--accent)}
.po-root .po-check input:checked:after {content:'';grid-area:1/1;width:8px;height:4px;border:solid var(--paper);border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
.po-root .po-row {display:grid;grid-template-columns:minmax(0,1fr) auto;justify-content:normal;align-items:center;gap:4px 10px;padding:8px 3px;width:100%;border-radius:0;border-bottom:1px solid var(--line);text-align:left}
.po-root .po-comfy .po-row {padding-block:13px;gap:8px}
.po-root .po-pkg {display:flex;align-items:center;gap:9px;overflow-wrap:anywhere}
.po-root .po-score {font-weight:600;text-align:right}
.po-root .po-row .po-svc {padding-left:17px}
.po-root .po-version {text-align:right;font:400 12px/1.55 var(--code);color:var(--sub);overflow-wrap:anywhere}
.po-root .po-version strong {color:var(--fg);font-weight:500}
.po-root .po-row .po-meta-row {grid-column:1/-1;color:var(--sub);font-size:12px;line-height:1.6}
.po-root .po-risk-items .po-meta-row {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto);align-items:center;gap:6px}
.po-root .po-upd {border-top:1px solid var(--fg);margin-top:22px}
.po-root .po-chips {justify-content:space-between;gap:3px;margin:8px 0}
.po-root .po-chip {padding:3px 5px;font-size:12px;color:var(--sub);min-height:28px;border:0}
.po-root .po-chips .po-chip.active {font-weight:600;box-shadow:none}
.po-root .po-upd .po-row {padding:11px 4px;border-bottom:0;border-top:1px solid var(--line)}
.po-root .po-upd .po-version {grid-column:1/-1;text-align:left}
.po-root .po-badge,.po-root .po-pill,.po-root .po-tag,.po-root .badge {font-size:12px;line-height:1.5;border-radius:4px;background:var(--hover);color:var(--sub);padding:1px 5px;display:inline-block}
.po-root .po-badge.same,.po-root .po-flag,.po-root .badge {color:var(--accent);background:var(--soft);white-space:nowrap;font-weight:500}
.po-root .po-upd-log {margin-top:12px;max-height:32vh;overflow:auto;overscroll-behavior:contain}
.po-root .po-upd-log pre,.po-root .po-release-copy {font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;margin:8px 0}
/* 项目选择、详情与校验对话框。 */
.po-root .po-mask {position:fixed;inset:0;background:color-mix(in srgb,var(--fg) 20%,transparent);z-index:10;display:grid;grid-template:minmax(0,1fr) / minmax(0,1fr);place-items:center;padding:22px;overscroll-behavior:contain}
.po-root .po-mask .po-mask {z-index:11}
.po-root .po-mask>:is(.po-over,.po-pick,.po-sheet,.po-browse) {width:min(675px,100%);max-height:100%;overflow:auto;overscroll-behavior:contain;background:var(--tile);border:1px solid var(--line);border-radius:14px;padding:20px;margin:0;box-shadow:0 12px 48px color-mix(in srgb,var(--fg) 15%,transparent)}
.po-root .po-mask .head {align-items:center}
.po-root .po-mask .meta {display:flex;flex-wrap:wrap;gap:6px;margin-block:12px}
.po-root .po-mask .foot {justify-content:flex-end;margin-top:14px}
.po-root .po-mask h3 {font-size:17px;font-weight:600}
.po-root .po-bar {height:5px;background:var(--hover);border-radius:5px;margin:8px 0}
.po-root .po-bar i {height:100%;display:block;border-radius:inherit}
.po-root .po-verline {font-family:var(--code);font-size:13px}
.po-root .po-verline .lbl {font-size:12px;color:var(--sub);margin-right:4px}
.po-root .po-sec,.po-root .po-ai {margin-top:16px}
.po-root .po-sec h4 {font-size:13px;font-weight:600;margin:0 0 7px}
.po-root .po-sec :is(ol,ul) {margin:0;padding-left:20px;line-height:1.65}
.po-root .po-kv,.po-root .po-preview .row {display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--line)}
.po-root .k {flex:none}
.po-root .v {text-align:right}
.po-root .po-ai,.po-root .prio,.po-root .po-preview,.po-root .po-ws-item {border:1px solid var(--line);padding:12px;border-radius:10px}
.po-root .po-lead-box {border-left:2px solid var(--accent);padding-left:12px;line-height:1.7}
.po-root .prio {margin:10px 0}
.po-root .prio .nm {font-weight:600}
.po-root .prio .row {display:flex;gap:12px;margin-top:8px;font-size:13px;line-height:1.65}
.po-root .prio .lb {flex:0 0 92px;color:var(--sub)}
.po-root .prio .benefit .lb {color:color-mix(in srgb,var(--green) 60%,var(--fg))}
.po-root .prio .risk .lb {color:var(--accent)}
.po-root .prio .no {color:var(--sub)}
.po-root .po-ws {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(235px,100%),1fr));gap:8px;margin-top:10px}
.po-root .po-ws-item {display:flex;flex-direction:column;align-items:start;margin:0;overflow-wrap:anywhere}
.po-root .po-ws-item.active {border-color:var(--accent)}
.po-root .po-ws-name {font-weight:600}
.po-root .po-ws-path {font-family:var(--code)}
.po-root .po-field .po-input,.po-root .po-browse .path {flex:1 1 184px}
.po-root :is(.po-mode,.po-pick .desc,.po-browse .bar,.po-browse .short,.po-sugg,.po-preview) {margin-block:10px}
.po-root .po-browse .folder {width:100%;padding:8px 0;border-bottom:1px solid var(--line);justify-content:flex-start}
.po-root .po-browse .folder .n {flex:auto}
.po-root .po-check-result {border-top:1px solid var(--line);padding:10px 0}
.po-root .po-check-result p {margin-top:4px;color:var(--copy);font-size:13px;line-height:1.6;white-space:pre-wrap}
@container news (max-width:520px) {
  .po-root .po-art,.po-root .po-imprint {display:none}
  .po-root .po-story {grid-template-columns:24px minmax(0,1fr);gap:8px;padding-block:20px}
  .po-root .po-rank {font-size:18px;line-height:1.5}
  .po-root .po-edition {gap:4px 12px}
  .po-root .po-calendar {width:100%;margin-bottom:6px}
  .po-root .po-edition .po-tail {margin-left:0}
  .po-root .po-edition .po-text {margin-left:auto}
}
@container rail (min-width:460px) {
  .po-root .po-legend {grid-template-columns:repeat(3,minmax(0,1fr))}
  .po-root .po-search {flex:2 1 170px}
  .po-root .po-chips {justify-content:flex-start;gap:8px}
}
@container compass (max-width:935px) {
  .po-root .po-wrap {padding-inline:20px}
  .po-root .po-dash {grid-template-columns:minmax(0,1fr) 280px;gap:18px}
  .po-root .po-work {padding-left:18px}
  .po-root .po-nav button {padding-inline:5px}
}
@container compass (max-width:790px) {
  .po-root .po-dash {display:block}
  .po-root .po-work {padding:0;border:0}
  .po-root .po-head {padding:8px 0}
  .po-root .po-nav {order:3;width:100%;gap:12px}
  .po-root .po-main {scroll-padding-top:100px}
  .po-root .po-btn,.po-root .po-select,.po-root .po-input {min-height:34px}
}
@container compass (max-width:520px) {
  .po-root .po-wrap {padding-inline:14px}
  .po-root .po-head {gap:6px}
  .po-root .po-head .po-sub,.po-root .po-refresh span {display:none}
  .po-root .po-head .po-brand {max-width:49cqw;font-size:16px}
  .po-root .po-refresh {padding-inline:9px}
  .po-root .po-nav {justify-content:space-between;gap:2px}
  .po-root .po-mask {align-items:end;padding:0}
  .po-root .po-mask>:is(.po-over,.po-pick,.po-sheet,.po-browse) {max-height:96%;padding:14px;border-radius:14px 14px 0 0}
  .po-root .po-field .po-input {flex:1 1 100%}
  .po-root .po-news h2 {font-size:24px}
}
@media (prefers-reduced-motion:reduce) { .po-root * {transition:none;scroll-behavior:auto} }
`;

    function nf(value) {
      if (value == null || value === '') return '—';
      const n = Number(value);
      return Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—';
    }

    function fmtTime(iso) {
      if (!iso) return '—';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return iso;
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function fmtRelative(iso) {
      if (!iso) return '—';
      const time = Date.parse(iso);
      if (!Number.isFinite(time)) return '—';
      const minutes = Math.round((Date.now() - time) / 60000);
      if (minutes < 60) return Math.max(1, minutes) + ' 分钟前';
      const hours = Math.round(minutes / 60);
      if (hours < 24) return hours + ' 小时前';
      const days = Math.round(hours / 24);
      if (days < 30) return days + ' 天前';
      return new Date(time).toISOString().slice(0, 10);
    }

    function behindWeight(component) {
      const gap = component.gap || {};
      return (gap.majorBehind || 0) * 100 + (gap.minorBehind || 0) * 10 + (gap.patchBehind || 0);
    }

    function RiskPill({ risk }) {
      const meta = RISK[risk] || RISK.unknown;
      return h('span', { className: 'po-pill', style: { color: `color-mix(in srgb,${meta.color} 62%,var(--fg))` } }, meta.label);
    }

    function AiBlock(props) {
      const component = props.component;
      const [state, setState] = useState({ status: 'idle' });

      async function run() {
        setState({ status: 'loading' });
        try {
          const res = await fetch(AI, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ component }),
          });
          let data;
          try {
            data = await res.json();
          } catch {
            throw new Error('接口返回了非 JSON（HTTP ' + res.status + '）');
          }
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setState({ status: 'done', data });
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }

      if (!props.available) {
        return h('div', { className: 'po-ai' },
          h('div', { className: 'top' }, h('b', { style: { fontSize: 12 } }, 'AI 解读'), h('span', { className: 'badge' }, '不可用')),
          h('div', { className: 'po-note' }, '当前没有可用的模型。在 DSH 设置里配置一个 LLM 提供方后，这里会显示「升级的好处与风险」。'),
        );
      }

      const data = state.status === 'done' ? state.data : null;

      return h('div', { className: 'po-ai' },
        h('div', { className: 'top' },
          h('b', { style: { fontSize: 12 } }, 'AI 解读'),
          h('span', { className: 'badge' }, '模型观点'),
          data ? h('span', { className: 'po-tag' }, (data.model ? data.model.provider + '/' + data.model.model : '') + (data.cached ? ' · 缓存' : '')) : null,
          h('span', { className: 'grow' }),
          h('button', {
            className: 'po-btn' + (data ? '' : ' primary'),
            disabled: state.status === 'loading',
            onClick: run,
          }, state.status === 'loading' ? '模型分析中…' : data ? '重新解读' : 'AI 解读好处与风险'),
        ),
        state.status === 'error' ? h('div', { className: 'po-alert', style: { marginTop: 9, marginBottom: 0 } }, state.error) : null,
        data ? h('div', null,
          h('div', { className: 'po-sec' },
            h('h4', null, '这个组件在这里干什么'),
            h('div', { style: { fontSize: 12, lineHeight: 1.65 } }, data.purpose || '模型没有给出用途说明。'),
            data.evidence && data.evidence.officialSummary
              ? h('div', { className: 'po-note' }, '官方简介：' + data.evidence.officialSummary.slice(0, 160))
              : null,
            data.evidence && data.evidence.usage && data.evidence.usage.length
              ? h('div', { className: 'po-note' }, '源码引用 ' + data.evidence.usage.length + ' 处：' + data.evidence.usage.map((item) => item.file).join('；'))
              : h('div', { className: 'po-note' }, '源码里没有找到它的直接 import/use（可能是自动 JSX 运行时或通过子依赖间接使用）。'),
          ),
          h('div', { className: 'po-sec' },
            h('h4', null, '升级的好处'),
            data.benefits && data.benefits.length
              ? h('ul', null, ...data.benefits.map((line, i) => h('li', { key: 'b' + i }, line)))
              : h('div', { className: 'po-note' }, '模型没有给出好处。'),
          ),
          h('div', { className: 'po-sec' },
            h('h4', null, '升级的风险'),
            data.risks && data.risks.length
              ? h('ul', null, ...data.risks.map((line, i) => h('li', { key: 'r' + i }, line)))
              : h('div', { className: 'po-note' }, '模型没有给出风险。'),
          ),
          data.action ? h('div', { className: 'po-sec' },
            h('h4', null, '行动建议'),
            h('div', { style: { fontSize: 12 } }, data.action),
            h('div', { className: 'po-note' }, '紧急度：' + (URGENCY[data.urgency] || '可以等') + ' · 生成于 ' + fmtTime(data.generatedAt)),
          ) : null,
        ) : null,
        state.status === 'loading' ? h('div', { className: 'po-note' }, '正在让模型结合版本差距、依赖类型和引用情况分析，通常 10–30 秒。') : null,
        h('div', { className: 'po-note' }, 'AI 解读是基于组件事实的模型观点，可能不准确，也不等同官方发布说明；升级决定仍以发布说明、测试结果和你的判断为准。'),
      );
    }

    function Detail(props) {
      const c = props.component;
      const meta = RISK[c.risk] || RISK.unknown;
      const width = c.score > 0 ? Math.max(6, Math.min(100, c.score)) : 0;
      return h(Overlay, { label: '组件详情', onClose: props.onClose },
        h('div', { className: 'po-sheet', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'head' },
            h('div', null,
              h('h3', null, c.name),
              h('div', { className: 'po-svc' }, c.service + ' · ' + (c.depType === 'dev' ? '开发依赖（不影响运行时）' : '生产依赖（进入运行时）'))),
            h('button', { className: 'po-btn close', onClick: props.onClose }, '关闭'),
          ),
          h('div', { className: 'meta' },
            h(RiskPill, { risk: c.risk }),
            h('span', { className: 'po-tag' }, c.ecosystem),
            h('span', { className: 'po-tag' }, c.gap && c.gap.label ? c.gap.label : '—'),
            !['unknown', 'types'].includes(c.risk) && h('span', { className: 'po-tag' }, '风险分 ' + c.score + '/100'),
          ),
          h('div', { className: 'po-verline' },
            h('span', null, h('span', { className: 'lbl' }, '当前'), c.installed || '未解析'),
            h('span', { style: { opacity: .6 } }, '→'),
            h('span', null, h('span', { className: 'lbl' }, '最新'), c.latest || '未知'),
          ),
          h('div', { className: 'po-bar' }, h('i', { style: { width: width + '%', background: meta.color } })),
          h('div', { className: 'po-sec' },
            h('h4', null, '升级建议'),
            h('ol', null, ...(c.advice && c.advice.length ? c.advice : ['暂无建议']).map((line, i) => h('li', { key: 'a' + i }, line))),
          ),
          h('div', { className: 'po-sec' },
            h('h4', null, '影响范围'),
            h('ul', null, ...(c.impact && c.impact.length ? c.impact : ['暂无影响范围数据']).map((line, i) => h('li', { key: 'i' + i }, line))),
          ),
          h('div', { className: 'po-sec' },
            h('h4', null, '数据来源'),
            h('div', null,
              h('div', { className: 'po-kv' }, h('span', { className: 'k' }, '声明清单'), h('span', { className: 'v' }, (c.manifest || '—') + (c.range ? '（' + c.range + '）' : ''))),
              h('div', { className: 'po-kv' }, h('span', { className: 'k' }, '版本来源'), h('span', { className: 'v' }, c.lockfile || '清单声明')),
              h('div', { className: 'po-kv' }, h('span', { className: 'k' }, '上游最新版'), h('span', { className: 'v' }, (c.latestSource || '—') + (c.latestError ? '（失败：' + c.latestError + '）' : ''))),
            ),
          ),
          h(AiBlock, { component: c, available: !!props.aiAvailable }),
          h('div', { className: 'po-note' }, '风险分规则：补丁 15–33、小版本 45–75、大版本 80–100；开发依赖按 0.8 折算。分数只表示版本差距幅度，不代表实际故障概率。'),
        ));
    }

    function FolderBrowser(props) {
      const [path, setPath] = useState(props.start || '');
      const [listing, setListing] = useState({ loading: true, error: '', data: null });

      const load = useCallback(async (target) => {
        setListing({ loading: true, error: '', data: null });
        try {
          const res = await fetch(BROWSE + '?path=' + encodeURIComponent(target || ''), { credentials: 'same-origin', cache: 'no-store' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setPath(data.path);
          setListing({ loading: false, error: '', data });
        } catch (error) {
          setListing({ loading: false, error: error && error.message ? error.message : String(error), data: null });
        }
      }, []);

      useEffect(() => { load(props.start || ''); }, [load, props.start]);

      return h(Overlay, { label: '浏览文件夹', onClose: props.onClose },
        h('div', { className: 'po-browse', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'bar' },
            h('button', { className: 'po-btn small', disabled: !listing.data || !listing.data.parent, onClick: () => load(listing.data ? listing.data.parent : '') }, '上一级'),
            h('span', { className: 'path' }, listing.data ? listing.data.path : path || '—'),
            h('button', { className: 'po-btn', onClick: () => props.onPick(listing.data ? listing.data.path : path) }, '选择此文件夹'),
          ),
          listing.data && listing.data.shortcuts && listing.data.shortcuts.length
            ? h('div', { className: 'short' },
                ...listing.data.shortcuts.map((item) => h('button', { key: item.path, onClick: () => load(item.path) }, item.label)),
              )
            : null,
          listing.loading ? h('div', { className: 'po-loading' }, '正在读取目录…') : null,
          listing.error ? h('div', { className: 'po-alert', style: { marginTop: 8 } }, listing.error) : null,
          listing.data && !listing.loading
            ? h('div', { className: 'list' },
                ...(listing.data.entries.length
                  ? listing.data.entries.map((entry) => h('button', { key: entry.path, className: 'folder', onClick: () => load(entry.path) },
                      glyph('folder'),
                      h('span', { className: 'n' }, entry.name),
                      entry.npm ? h('span', { className: 'mark' }, 'npm') : null,
                      entry.cargo ? h('span', { className: 'mark' }, 'Cargo') : null,
                      entry.compose ? h('span', { className: 'mark' }, 'compose') : null,
                    ))
                  : [h('div', { key: 'empty', className: 'po-note', style: { padding: '10px 2px' } }, '这个目录下没有可进入的子文件夹，选中它即可。')]),
              )
            : null,
          h('div', { className: 'foot' },
            h('button', { className: 'po-btn', onClick: props.onClose }, '取消'),
            h('button', { className: 'po-btn', disabled: !listing.data, onClick: () => load(listing.data.parent) }, '上级'),
            h('button', { className: 'po-btn primary', disabled: !listing.data, onClick: () => props.onPick(listing.data ? listing.data.path : path) }, '用这个文件夹'),
          ),
        ),
      );
    }

    function OverviewModal(props) {
      const [state, setState] = useState({ status: 'loading' });

      const run = useCallback(async () => {
        setState({ status: 'loading' });
        try {
          const data = await postJson(OVERVIEW, { projectPath: props.projectPath });
          setState({ status: 'done', data });
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }, [props.projectPath]);

      useEffect(() => { run(); }, [run]);

      const data = state.status === 'done' ? state.data : null;

      return h(Overlay, { label: '技术栈现状', onClose: props.onClose },
        h('div', { className: 'po-over', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('h3', { style: { margin: 0, fontSize: 15 } }, '技术栈现状 · AI 分析'),
            data ? h('span', { className: 'po-tag' }, (data.model ? data.model.provider + '/' + data.model.model : '') + (data.cached ? ' · 缓存' : '')) : null,
            h('span', { style: { marginLeft: 'auto' } }),
            h('button', { className: 'po-btn', disabled: state.status === 'loading', onClick: run }, state.status === 'loading' ? '分析中…' : '重新分析'),
            h('button', { className: 'po-btn', onClick: props.onClose }, '关闭'),
          ),
          state.status === 'loading' ? h('div', { className: 'po-loading' }, '正在让模型通读组件清单与版本差距，通常 15–40 秒。') : null,
          state.status === 'error' ? h('div', { className: 'po-alert', style: { marginTop: 10 } }, state.error) : null,
          data ? h('div', null,
            h('div', { className: 'po-sec' },
              h('h4', null, '先说结论'),
              h('div', { className: 'po-lead-box po-lead' }, data.verdict),
            ),
            data.priorities && data.priorities.length
              ? h('div', { className: 'po-sec' },
                  h('h4', null, '先做这几件事（按顺序）'),
                  ...data.priorities.map((item, index) => h('div', { key: 'p' + index, className: 'prio' },
                    h('div', { className: 'nm' }, h('span', { className: 'no' }, String(index + 1)), item.name),
                    item.benefit ? h('div', { className: 'row benefit' }, h('span', { className: 'lb' }, '升了能得到'), h('span', null, item.benefit)) : null,
                    item.risk ? h('div', { className: 'row risk' }, h('span', { className: 'lb' }, '要小心什么'), h('span', null, item.risk)) : null,
                    item.action ? h('div', { className: 'row action' }, h('span', { className: 'lb' }, '第一步'), h('span', null, item.action)) : null,
                  )),
                )
              : null,
            data.patterns && data.patterns.length
              ? h('div', { className: 'po-sec' }, h('h4', null, '顺带发现的规律'), h('ul', null, ...data.patterns.map((line, i) => h('li', { key: 'pa' + i }, line))))
              : null,
            data.leaveAlone && data.leaveAlone.length
              ? h('div', { className: 'po-sec' }, h('h4', null, '可以先放着'), h('ul', null, ...data.leaveAlone.map((line, i) => h('li', { key: 'la' + i }, line))))
              : null,
            h('div', { className: 'po-foot' },
              data.note ? h('div', null, '补充：' + data.note) : null,
              h('div', null, '以上是模型观点，不是发布说明；升不升、怎么升，以官方 CHANGELOG 和你自己的测试为准。'),
            ),
          ) : null,
        ),
      );
    }

    function ProbeModal(props) {
      const [state, setState] = useState({ status: 'loading' });

      const run = useCallback(async () => {
        setState({ status: 'loading' });
        try {
          const res = await fetch(PROBE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: props.path }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setState({ status: 'done', data });
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }, [props.path]);

      useEffect(() => { run(); }, [run]);

      async function save() {
        if (state.status !== 'done') return;
        setState({ ...state, status: 'saving' });
        try {
          const res = await fetch(ADAPTERS, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ adapter: state.data.adapter }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          props.onSaved(state.data.adapter);
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }

      const data = state.status === 'done' || state.status === 'saving' ? state.data : null;

      return h(Overlay, { label: 'AI 探索生态', onClose: props.onClose },
        h('div', { className: 'po-over', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('h3', { style: { margin: 0, fontSize: 15 } }, 'AI 探索生态'),
            data ? h('span', { className: 'po-tag' }, data.adapter.label + ' · ' + data.adapter.upstream) : null,
            h('span', { style: { marginLeft: 'auto' } }),
            h('button', { className: 'po-btn', disabled: state.status === 'loading', onClick: run }, state.status === 'loading' ? '探索中…' : '重新探索'),
            h('button', { className: 'po-btn', onClick: props.onClose }, '关闭'),
          ),
          h('div', { className: 'po-note', style: { marginTop: 8 } }, '目标目录：' + props.path),
          state.status === 'loading' ? h('div', { className: 'po-loading' }, '正在读候选清单并让模型提出适配器，通常 10–30 秒。') : null,
          state.status === 'error' ? h('div', { className: 'po-alert', style: { marginTop: 10 } }, state.error) : null,
          data ? h('div', null,
            h('div', { className: 'po-sec' },
              h('h4', null, '识别结果'),
              h('div', { style: { fontSize: 12, lineHeight: 1.7 } },
                '生态 ' + data.adapter.label + '（' + data.adapter.id + '） · 清单 ' + data.adapter.manifests.join('、') + ' · 上游源 ' + data.adapter.upstream + ' · 提取到 ' + data.total + ' 条依赖'),
            ),
            data.matched && data.matched.length
              ? h('div', { className: 'po-sec' },
                  h('h4', null, '试跑提取'),
                  ...data.matched.map((item, i) => h('div', { key: 'm' + i, className: 'prio' },
                    h('div', { className: 'nm' }, item.file),
                    h('div', { className: 'why' }, item.deps.map((dep) => dep.name + '@' + (dep.version || '未知')).join('、')),
                  )),
                )
              : null,
            h('div', { className: 'po-sec' },
              h('h4', null, '规则'),
              h('div', { className: 'po-note', style: { marginTop: 0 } }, data.adapter.rules.map((rule) => rule.pattern).join('  ‖  ')),
            ),
            h('div', { className: 'po-note' }, '保存后只影响这台机器（~/.dsh/project-ops/adapters.json）；规则先在本地试跑过，提取不到依赖不会保存。'),
          ) : null,
          h('div', { className: 'foot', style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 } },
            h('button', { className: 'po-btn', onClick: props.onClose }, '取消'),
            data ? h('button', { className: 'po-btn primary', disabled: state.status === 'saving', onClick: save }, state.status === 'saving' ? '保存中…' : '保存并重新校验') : null,
          ),
        ),
      );
    }

    function Picker(props) {
      const [mode, setMode] = useState('local');
      const [value, setValue] = useState('');
      const [busy, setBusy] = useState('');
      const [error, setError] = useState(null);
      const [preview, setPreview] = useState(null);
      const [browsing, setBrowsing] = useState(false);
      const [probing, setProbing] = useState(false);
      const [workspaces, setWorkspaces] = useState([]);
      const [showAllWorkspaces, setShowAllWorkspaces] = useState(false);
      const [activePath, setActivePath] = useState('');

      useEffect(() => {
        let alive = true;
        (async () => {
          try {
            const res = await fetch(WORKSPACES, { credentials: 'same-origin', cache: 'no-store' });
            const data = await res.json().catch(() => ({}));
            if (alive && Array.isArray(data.workspaces)) setWorkspaces(data.workspaces);
          } catch {
            /* 读不到就只显示手动输入 */
          }
        })();
        return () => { alive = false; };
      }, []);

      async function prepare(target, kind = mode) {
        if (busy) return;
        const nextValue = (typeof target === 'string' ? target : value).trim();
        setValue(nextValue);
        setBusy('prepare');
        setActivePath(nextValue);
        setError(null);
        setPreview(null);
        try {
          const res = await fetch(PREPARE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ kind, value: nextValue }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const err = new Error(data.error || 'HTTP ' + res.status);
            err.hints = data.hints;
            err.recognized = data.recognized;
            throw err;
          }
          setPreview(data);
        } catch (err) {
          setError({ message: err && err.message ? err.message : String(err), hints: err && err.hints, recognized: err && err.recognized });
        } finally {
          setBusy('');
        }
      }

      async function confirm() {
        if (busy || !preview || value !== activePath || preview.kind !== mode) return;
        setBusy('confirm');
        setError(null);
        try {
          const res = await fetch(CONFIRM, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ kind: preview.kind, path: preview.path, name: preview.name, url: preview.url }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          if (data.project?.path !== preview.path) throw new Error('项目路径已变化，请重新校验。');
          props.onDone(data.project);
        } catch (err) {
          setError({ message: err && err.message ? err.message : String(err) });
          setBusy('');
        }
      }

      function pickWorkspace(target) {
        if (busy) return;
        setMode('local');
        setValue(target);
        prepare(target, 'local');
      }

      const suggestions = Array.isArray(props.suggestions) ? props.suggestions : [];

      return h(Overlay, { label: '选择项目', onClose: busy === 'confirm' ? null : props.onCancel },
        h('fieldset', { className: 'po-pick', disabled: !!busy, 'aria-busy': !!busy },
        h('div', { className: 'head' }, h('h2', null, props.canCancel ? '切换项目' : '选择项目'),
          h('button', { className: 'po-btn close', onClick: props.onCancel, disabled: !!busy }, '关闭')),
        h('div', { className: 'desc' },
          '不会自动扫配置目录。选好之后点「校验」，确认预览里的项目再开始扫描；选错了随时可以切换。',
        ),
        h('div', { className: 'po-mode' },
          h('button', { className: 'po-chip' + (mode === 'local' ? ' active' : ''), onClick: () => { setMode('local'); setPreview(null); setError(null); } }, '本地目录'),
          h('button', { className: 'po-chip' + (mode === 'remote' ? ' active' : ''), onClick: () => { setMode('remote'); setPreview(null); setError(null); } }, '远程仓库'),
        ),
        h('div', { className: 'po-field' },
          h('input', {
            className: 'po-input',
            'aria-label': mode === 'local' ? '本地目录' : '远程仓库地址',
            placeholder: mode === 'local' ? '本地目录绝对路径，或点下方工作区直接选' : 'https://github.com/owner/repo（或 gitee.com）',
            value,
            onChange: (event) => { setValue(event.target.value); setPreview(null); setError(null); },
            onKeyDown: (event) => { if (event.key === 'Enter' && !busy) prepare(); },
          }),
          h('button', { className: 'po-btn', disabled: !!busy, onClick: () => prepare() }, busy === 'prepare' ? (mode === 'remote' ? '克隆中…' : '校验中…') : '校验'),
          mode === 'local'
            ? h('button', { className: 'po-btn', onClick: () => setBrowsing(true) }, '浏览文件夹')
            : null,
          mode === 'local'
            ? h('button', { className: 'po-btn', disabled: !value.trim(), onClick: () => setProbing(true) }, 'AI 探索生态')
            : null,
        ),
        // 结果紧跟表单，点完就能看到，不再被工作区列表挤到屏幕外
        busy === 'prepare'
          ? h('div', { className: 'po-note', style: { marginTop: 8 } }, '正在校验 ' + (activePath || value || '') + ' …')
          : null,
        error
          ? h('div', null,
              h('div', { className: 'po-alert', style: { marginTop: 8 } }, error.message),
              error.recognized && error.recognized.length
                ? h('div', { className: 'po-note', style: { marginTop: 6 } }, '识别到项目标记：' + error.recognized.join('、') + '。这些生态暂时不做版本比对；想扫它需要在 stack 配置里扩展生态并实现对应解析。')
                : null,
              error.hints && error.hints.length
                ? h('div', { className: 'po-sugg' },
                    h('span', { className: 'po-note', style: { marginTop: 0 } }, '试试这些：'),
                    ...error.hints.map((item) => h('button', {
                      key: item,
                      onClick: () => { setMode('local'); setValue(item); setPreview(null); setError(null); prepare(item, 'local'); },
                    }, item)),
                  )
                : null,
            )
          : null,
        preview
          ? h('div', { className: 'po-preview' },
              h('div', { className: 'row' }, h('span', { className: 'k' }, '项目'), h('span', { className: 'v' }, preview.name)),
              h('div', { className: 'row' }, h('span', { className: 'k' }, '路径'), h('span', { className: 'v' }, preview.path)),
              preview.url ? h('div', { className: 'row' }, h('span', { className: 'k' }, '仓库'), h('span', { className: 'v' }, preview.url + (preview.cloned === false ? '（已更新）' : preview.cloned === true ? '（刚克隆）' : ''))) : null,
              h('div', { className: 'row' }, h('span', { className: 'k' }, '检测到'), h('span', { className: 'v' },
                'npm ' + (preview.projects.npm.length) + ' 个 · Cargo ' + (preview.projects.cargo.length) + ' 个' + (preview.projects.compose.length ? ' · compose ' + preview.projects.compose.length + ' 个' : ''),
              )),
              h('div', { className: 'row' }, h('span', { className: 'k' }, '包含'), h('span', { className: 'v' },
                [...preview.projects.npm, ...preview.projects.cargo].slice(0, 6).join('、') || '—',
              )),
              h('div', { className: 'foot' },
                props.canCancel ? h('button', { className: 'po-btn', onClick: props.onCancel }, '取消') : null,
                h('button', { className: 'po-btn primary', disabled: busy === 'confirm', onClick: confirm }, busy === 'confirm' ? '确认中…' : '确认并开始扫描'),
              ),
            )
          : null,
        workspaces.length
          ? h('div', null,
              h('div', { className: 'po-sub', style: { marginTop: 14 } },
                'DSH 里正在开发的项目（' + workspaces.length + ' 个，点一下直接校验）'),
              h('div', { className: 'po-ws' },
                ...(showAllWorkspaces ? workspaces : workspaces.slice(0, 6)).map((ws) => h('button', {
                  key: ws.path,
                  className: 'po-ws-item' + (activePath === ws.path ? ' active' : ''),
                  title: ws.path,
                  onClick: () => pickWorkspace(ws.path),
                },
                  h('span', { className: 'po-ws-name' }, ws.name, ws.detected ? h('span', { className: 'po-badge same' }, '含清单') : null),
                  h('span', { className: 'po-ws-meta' }, ws.sessions + ' 个会话 · ' + fmtRelative(ws.lastActiveAt) + (activePath === ws.path && busy === 'prepare' ? ' · 校验中…' : '')),
                  h('span', { className: 'po-ws-path' }, ws.path),
                )),
              ),
              workspaces.length > 6
                ? h('button', { className: 'po-btn', style: { marginTop: 6 }, onClick: () => setShowAllWorkspaces(!showAllWorkspaces) }, showAllWorkspaces ? '收起' : '显示全部 ' + workspaces.length + ' 个')
                : null,
            )
          : null,
        suggestions.length
          ? h('div', { className: 'po-sugg' },
              ...suggestions.map((item) => h('button', { key: item, onClick: () => { setMode('local'); setValue(item); setPreview(null); } }, item)),
            )
          : null,
        props.canCancel ? h('div', { className: 'foot', style: { display: 'flex', justifyContent: 'flex-end', marginTop: 10 } },
          h('button', { className: 'po-btn', onClick: props.onCancel }, '返回当前项目'),
        ) : null,
        h('div', { className: 'po-note' },
          '远程仓库只接受 https 地址（github.com / gitee.com / gitlab.com / codeberg.org），浅克隆到 ~/.dsh/project-ops/repos 下；只读解析，不执行仓库里的任何脚本。',
        ),
        probing
          ? h(ProbeModal, {
              path: value || '',
              onClose: () => setProbing(false),
              onSaved: () => {
                setProbing(false);
                prepare();
              },
            })
          : null,
        browsing
          ? h(FolderBrowser, {
              start: value || '',
              onClose: () => setBrowsing(false),
              onPick: (picked) => {
                setBrowsing(false);
                setMode('local');
                setValue(picked);
                setPreview(null);
                setError(null);
                prepare(picked, 'local');
              },
            })
          : null,
      ));
    }

    function RecommendModal(props) {
      const [state, setState] = useState({ status: 'loading' });

      const run = useCallback(async () => {
        setState({ status: 'loading' });
        try {
          const res = await fetch(RECOMMEND, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ period: props.period || 'daily', date: props.date || '', projectPath: props.projectPath }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          if (props.date && data.trendingDate !== props.date) throw new Error('榜单期数不匹配，请重新打开推荐。');
          if (!Array.isArray(data.recommendations)) throw new Error('模型未返回可用的推荐。');
          props.onResult(data);
          setState({ status: 'done', data });
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }, [props.period, props.date]);

      useEffect(() => { run(); }, [run]);
      const data = state.status === 'done' ? state.data : null;

      return h(Overlay, { label: 'AI 推荐', onClose: props.onClose },
        h('div', { className: 'po-over', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('h3', { style: { margin: 0, fontSize: 15 } }, 'AI 推荐 · ' + props.date),
            data ? h('span', { className: 'po-tag' }, (data.model ? data.model.provider + '/' + data.model.model : '') + (data.cached ? ' · 缓存' : '')) : null,
            h('span', { style: { marginLeft: 'auto' } }),
            h('button', { className: 'po-btn', disabled: state.status === 'loading', onClick: run }, state.status === 'loading' ? '分析中…' : '重新推荐'),
            h('button', { className: 'po-btn', onClick: props.onClose }, '关闭'),
          ),
          state.status === 'loading' ? h('div', { className: 'po-loading' }, '正在结合项目说明、技术栈和所选榜单做推荐…') : null,
          state.status === 'error' ? h('div', { className: 'po-alert', style: { marginTop: 10 } }, state.error) : null,
          data ? h('div', null,
            data.verdict ? h('div', { className: 'po-sec' },
              h('h4', null, '先说结论'),
              h('div', { className: 'po-lead-box po-lead' }, data.verdict),
            ) : null,
            ...data.recommendations.map((item, index) => h('div', { key: item.repo, className: 'prio' },
              h('div', { className: 'nm' },
                h('span', { className: 'no' }, String(index + 1)),
                h('a', { href: 'https://github.com/' + item.repo, target: '_blank', rel: 'noreferrer', style: { color: 'inherit', textDecoration: 'none' } }, item.repo),
              ),
              item.why ? h('div', { className: 'row benefit' }, h('span', { className: 'lb' }, '为什么用得上'), h('span', null, item.why)) : null,
              item.evidence ? h('div', { className: 'row' }, h('span', { className: 'lb' }, '榜单证据'), h('span', null, item.evidence)) : null,
              item.risk ? h('div', { className: 'row risk' }, h('span', { className: 'lb' }, '要小心什么'), h('span', null, item.risk)) : null,
              item.action ? h('div', { className: 'row action' }, h('span', { className: 'lb' }, '第一步'), h('span', null, item.action)) : null,
            )),
            h('div', { className: 'po-foot' },
              data.note ? h('div', null, '补充：' + data.note) : null,
              h('div', null, '推荐是模型观点。项目说明来自 README，星标与排名请以所选榜单为准。'),
            ),
          ) : null,
        ),
      );
    }

    function paragraphs(value) {
      // 仅按段落或完整句子的边界分段，不截断原文和网址。
      return String(value || '仓库未提供简介。').split(/\r?\n+/).flatMap(line => {
        const lines = [];
        let start = 0;
        for (const match of line.matchAll(/[。！？]|[.!?](?=\s)/g)) {
          const end = match.index + 1;
          if (end - start >= 58 && line.length - end > 24) {
            lines.push(line.slice(start, end));
            start = end;
          }
        }
        lines.push(line.slice(start));
        return lines;
      }).filter(Boolean);
    }

    function Story({ item, index, original, same, previous, weekly, note }) {
      const repo = String(item.repo || '');
      const split = repo.indexOf('/') + 1;
      const url = httpUrl(item.url);
      const description = (original ? item.description : item.descriptionZh) || item.description || item.descriptionZh;
      const delta = item.rankChange;
      return h('article', { className: 'po-story' },
        h('span', { className: 'po-rank' }, String(item.rank || index + 1).padStart(2, '0')),
        h('div', null,
          h('h3', { className: 'po-repo', style: { fontWeight: 400 } },
            h(url ? 'a' : 'span', url ? { href: url, target: '_blank', rel: 'noopener noreferrer' } : {},
              h('span', { className: 'po-owner' }, split ? repo.slice(0, split - 1) + ' / ' : ''),
              h('strong', null, repo.slice(split)))),
          h('div', { className: 'po-byline' },
            item.language && h('span', null, h('i', { className: 'po-dot', style: { color: same ? 'var(--orange)' : 'var(--blue)' } }), item.language),
            same && h('span', { className: 'po-badge same' }, '同栈'),
            previous && (item.isNew ? h('span', null, '新上榜') : delta ? h('span', { title: '对比 ' + previous }, (delta > 0 ? '↑' : '↓') + Math.abs(delta)) : null),
            item.stars != null && h('span', { className: 'po-tail', title: '累计星标' }, glyph('star', 14), nf(item.stars)),
            item.starsToday != null && h('span', { className: 'po-positive', title: weekly ? '本周新增' : '当天新增' }, '+' + nf(item.starsToday))),
          index === 0 && h('img', { className: 'po-art', src: COVER, width: 165, height: 125, alt: '' }),
          h('div', { className: 'po-trend-desc' }, paragraphs(description).map((p, i) => h('p', { key: i }, p))),
          note && h('div', { className: 'po-opinion' }, h('b', null, 'AI 观点'), note)));
    }

    function Edition({ period, date, history, onPick }) {
      const weekly = period === 'weekly';
      const archive = period === 'archive';
      const dates = React.useMemo(() => [...new Set([date, ...(history || []).map(entry => entry.date)])].filter(Boolean).sort().reverse(), [date, history]);
      const index = dates.indexOf(date);
      const year = date?.slice(0, 4);
      const years = archive && [...new Set(dates.map(d => d.slice(0, 4)))];
      return h('div', { className: 'po-calendar' },
        h('button', { 'aria-label': '上一期', disabled: !dates[index + 1], onClick: () => onPick(dates[index + 1]) }, glyph('left', 14)),
        archive && years.length ? h('label', null,
          h('select', { 'aria-label': '归档年份', value: year, onChange: e => onPick(dates.find(d => d.startsWith(e.target.value))) },
            years.map(y => h('option', { key: y, value: y }, y + ' 年')))) : null,
        h('label', null, !archive && glyph('calendar', 15),
          h('select', { 'aria-label': weekly ? '期数' : '日期', value: date, onChange: e => onPick(e.target.value) },
            dates.filter(d => !archive || d.startsWith(year)).map(d => h('option', { key: d, value: d },
              archive ? d.slice(5) : d.replace(/^(\d+)-W(\d+)$/, '$1 年第 $2 周'))))),
        h('button', { 'aria-label': '下一期', disabled: !dates[index - 1], onClick: () => onPick(dates[index - 1]) }, glyph('right', 14)));
    }

    function TrendingView({ sectionRef, issue, setIssue, result, report, recommendation, onTop }) {
      const [original, setOriginal] = useState(false);
      const { period, date } = issue;
      const data = result.data;
      const today = data?.today;
      const items = today?.items || [];
      const languages = new Set(report?.languages || []);
      const matches = item => languages.has(String(item.language || '').toLowerCase());
      const same = items.filter(matches).length;
      const translated = items.some(item => item.descriptionZh);
      const choose = (nextPeriod, key = '') => setIssue({ period: nextPeriod, date: key, serial: issue.serial + 1 });
      const mismatch = date && today && today.date !== date;
      const error = mismatch ? '没有找到所选期数，请重新选择。' : result.error;
      return h('section', { ref: sectionRef, className: 'po-news po-section', 'aria-label': 'GitHub 热门榜', tabIndex: -1 },
        h('div', { className: 'po-line' }, h('h2', null, '开源早报'), h('span', { className: 'po-imprint' }, 'GITHUB TRENDING'),
          h('div', { className: 'po-switch po-tail' }, Object.entries(PERIODS).map(([key, title]) =>
            h('button', { key, 'aria-pressed': key === period, onClick: () => choose(key) }, title)))),
        result.loading && loading('正在读取榜单…'),
        error && h('div', null, errorBox(error, () => choose(period, date)),
          date && h('button', { className: 'po-text', onClick: () => choose(period) }, '返回最新一期')),
        today && !error && h(React.Fragment, null,
          h('div', { className: 'po-line po-edition' },
            h(Edition, { period, date: today.date, history: data.history, onPick: key => choose(period, key) }),
            h('span', { className: 'po-tail' }, (data.archive ? '收录 ' + nf(data.archive.total) + ' 期 · ' : '') + nf(items.length) + ' 个项目' + (report ? ' · 同栈 ' + nf(same) : '')),
            translated && h('button', { className: 'po-text', onClick: () => setOriginal(!original) }, original ? '看中文' : '看原文')),
          (today.fallbackFrom || data.archive?.error) && h('div', { className: 'po-alert' }, today.fallbackFrom ? '本期改用 ' + today.source : data.archive.error),
          data.archive && h('label', { className: 'po-line po-sub' }, '跳转日期',
            h('input', { key: today.date, className: 'po-input', type: 'date', defaultValue: today.date,
              onBlur: e => { if (e.target.value && e.target.value !== today.date) choose(period, e.target.value); },
              onKeyDown: e => { if (e.key === 'Enter') e.currentTarget.blur(); } })),
          h('div', { className: 'po-trend' }, items.length ? items.map((item, index) => h(Story, {
            key: item.repo + ':' + index, item, index, original, previous: today.previousDate, weekly: period === 'weekly', same: matches(item),
            note: recommendation?.recommendations?.find(rec => rec.repo === item.repo)?.why,
          })) : h('div', { className: 'po-empty' }, '本期没有项目。')),
          h('div', { className: 'po-line po-end' },
            h('span', null, today.source || 'GitHub', ' · ', today.date, today.cached ? ' · 本地快照' : '', today.note ? ' · ' + today.note : ''),
            h('button', { className: 'po-text po-tail', onClick: onTop }, '回到顶部 ↑')),
          data.translation && h('p', { className: 'po-note' }, data.translation.available
            ? '可对照译文 ' + nf(items.filter(item => item.descriptionZh).length) + ' 条' + (data.translation.errors ? '，另有 ' + nf(data.translation.errors) + ' 条翻译失败，已保留原文。' : '')
            : '未启用翻译服务，当前显示仓库原文。')));
    }

    function Radar({ report, sectionRef, onOpen, onPick, onOverview, onRetry }) {
      const [risk, setRisk] = useState('all');
      const [sort, setSort] = useState('risk');
      const [service, setService] = useState('all');
      const [query, setQuery] = useState('');
      const [hideQuiet, setHideQuiet] = useState(true);
      const [allRows, setAllRows] = useState(false);
      const [comfy, setComfy] = useState(() => {
        try { return window.localStorage.getItem(DENSITY_KEY) === 'comfy'; } catch { return false; }
      });
      const data = report.data;
      const components = data?.components || [];
      const services = [...new Set(components.map(c => c.service).filter(Boolean))].sort();
      const counts = Object.fromEntries(RISK_ORDER.map(key => [key, 0]));
      for (const c of components) counts[c.risk in RISK ? c.risk : 'unknown']++;
      const needle = query.trim().toLowerCase();
      const rows = components.filter(c => (risk === 'all' || risk === c.risk) && (!hideQuiet || !['ok', 'types'].includes(c.risk)) &&
        (service === 'all' || c.service === service) && (!needle || (c.name + ' ' + c.service).toLowerCase().includes(needle)));
      const sorters = {
        risk: (a, b) => RISK_ORDER.indexOf(a.risk) - RISK_ORDER.indexOf(b.risk) || b.score - a.score || a.name.localeCompare(b.name),
        behind: (a, b) => behindWeight(b) - behindWeight(a) || b.score - a.score,
        lowfirst: (a, b) => a.score - b.score || a.name.localeCompare(b.name),
        name: (a, b) => a.name.localeCompare(b.name),
        service: (a, b) => String(a.service).localeCompare(String(b.service)) || b.score - a.score,
      };
      rows.sort(sorters[sort]);
      function filter(key) {
        setRisk(key === risk ? 'all' : key);
        if (['ok', 'types'].includes(key)) setHideQuiet(false);
        setAllRows(false);
      }
      const visible = allRows ? rows : rows.slice(0, 6);
      return h('section', { ref: sectionRef, className: 'po-section', tabIndex: -1, 'aria-label': '技术栈雷达' },
        h('div', { className: 'po-line' }, h('h2', null, '技术栈雷达'), data && h('span', { className: 'po-sub' }, nf(components.length) + ' 个组件'),
          data && h('button', { className: 'po-text po-tail', onClick: onOverview }, 'AI 解读')),
        report.loading ? loading('正在比对已解析版本和上游版本…') : report.error ? errorBox(report.error, onRetry) : !data
          ? h('div', { className: 'po-empty' }, h('p', null, '确认项目后查看风险和同栈推荐。'), h('button', { className: 'po-btn', onClick: onPick }, '选择项目'))
          : h(React.Fragment, null,
            data.errors?.length > 0 && errorBox(data.errors.join('、')),
            components.length > 0 && h('div', { className: 'po-meter', 'aria-hidden': true }, RISK_ORDER.filter(k => counts[k]).map(key =>
              h('span', { key, style: { flex: counts[key], background: RISK[key].color } }))),
            h('div', { className: 'po-legend' }, RISK_ORDER.filter(key => counts[key] || risk === key).map(key =>
              h('button', { key, 'aria-pressed': risk === key, onClick: () => filter(key) },
                h('i', { className: 'po-dot', style: { color: RISK[key].color } }), RISK[key].label, h('strong', null, nf(counts[key]))))),
            h('div', { className: 'po-controls' },
              h('label', { className: 'po-search' }, glyph('search', 15), h('input', { type: 'search', className: 'po-input', 'aria-label': '搜索组件或服务', placeholder: '搜索组件或服务', value: query, onChange: e => setQuery(e.target.value) })),
              h('select', { className: 'po-select', 'aria-label': '服务筛选', value: service, onChange: e => setService(e.target.value) },
                h('option', { value: 'all' }, '全部服务'), services.map(name => h('option', { key: name, value: name }, name))),
              h('select', { className: 'po-select', 'aria-label': '排序方式', value: sort, onChange: e => setSort(e.target.value) },
                Object.entries({ risk: '风险优先', behind: '落后幅度', lowfirst: '低风险优先', name: '组件名称', service: '所属服务' }).map(([key,title]) => h('option', { key, value: key }, title)))),
            h('div', { className: 'po-meta' },
              h('span', null, nf(rows.length) + ' / ' + nf(components.length) + ' 个组件'),
              (risk !== 'all' || service !== 'all' || needle) && h('button', { className: 'po-text', onClick: () => { setRisk('all'); setQuery(''); setService('all'); } }, '清除筛选'),
              h('label', { className: 'po-check po-tail' }, h('input', { type: 'checkbox', checked: hideQuiet, onChange: e => {
                setHideQuiet(e.target.checked); if (['ok', 'types'].includes(risk)) setRisk('all');
              } }), '隐藏已最新')),
            h('div', { className: 'po-risk-items' + (comfy ? ' po-comfy' : '') }, visible.length ? visible.map(c => {
              const type = RISK[c.risk] || RISK.unknown;
              return h('button', { key: c.id, className: 'po-row', onClick: () => onOpen(c), title: type.label + ' · ' + (c.gap?.label || c.latestError || c.name) },
                h('span', { className: 'po-pkg' }, h('i', { className: 'po-dot', style: { color: type.color }, role: 'img', 'aria-label': type.label }), h('strong', null, c.name)),
                h('span', { className: 'po-score', style: { color: `color-mix(in srgb,${type.color} 65%,var(--fg))` } }, c.risk === 'unknown' || c.risk === 'types' ? '—' : nf(c.score)),
                h('span', { className: 'po-meta-row' }, h('span', { className: 'po-svc' }, c.service, c.depType === 'dev' ? ' · 开发' : ''),
                  h('span', { className: 'po-version' }, c.installed || '未解析', c.latest !== c.installed || !c.installed ? h(React.Fragment, null, ' → ', h('strong', null, c.latest || '待核验')) : null)),
                comfy && h('span', { className: 'po-meta-row' }, type.label + ' · ' + (c.gap?.label || c.ecosystem)));
            }) : h('div', { className: 'po-empty' }, components.length ? '当前筛选下没有组件。' : '未扫描到组件。')),
            h('div', { className: 'po-line' }, rows.length > 6 && h('button', { className: 'po-text', onClick: () => setAllRows(!allRows) }, allRows ? '仅看前 6 项' : '显示全部 ' + nf(rows.length) + ' 项'),
              h('button', { className: 'po-text po-tail', onClick: () => {
                try { window.localStorage.setItem(DENSITY_KEY, comfy ? 'compact' : 'comfy'); } catch { /* 存储不可用时仍允许切换 */ }
                setComfy(!comfy);
              } }, comfy ? '紧凑视图' : '舒适视图')),
            h('p', { className: 'po-sub' }, '风险分反映版本差距，仅供安排升级顺序。', data.summary?.averageScore != null && components.length > 0 ? '平均 ' + data.summary.averageScore + ' 分。' : '')));
    }

    function UpdateDialog({ items, project, onClose, onApplied }) {
      const [phase, setPhase] = useState('detail');
      const [check, setCheck] = useState(null);
      const [failure, setFailure] = useState('');
      const single = items.length === 1 ? items[0] : null;
      const touchesProject = items.some(item => item.source === 'deps' || item.scope === 'project');
      const ids = items.map(item => item.id);
      const busy = phase === 'checking' || phase === 'applying';
      const link = httpUrl(single?.notes?.url) || httpUrl(single?.repoUrl);
      const checks = Array.isArray(check?.checks) ? check.checks : [];
      const canApply = phase === 'review' && check?.ok === true && !check.error && typeof check.token === 'string' && check.token.trim() &&
        checks.length > 0 && checks.every(step => step?.ok === true);

      async function preflight() {
        setPhase('checking'); setCheck(null); setFailure('');
        try {
          const result = await postJson(PREFLIGHT, {
            ids, projectPath: project?.path || null,
            targets: items.map(({ id, current, latest, currentHash, latestHash }) => ({ id, current, latest, currentHash, latestHash })),
          });
          setCheck(result); setPhase('review');
        } catch (error) {
          setFailure(formatError(error)); setPhase('review');
        }
      }
      async function confirm() {
        if (!canApply) return;
        setPhase('applying'); setFailure('');
        try {
          const result = await postJson(APPLY, { ids, token: check.token, confirm: true });
          if (!Array.isArray(result.results) || result.results.length !== ids.length || !ids.every(id => result.results.some(row => row?.id === id))) {
            throw new Error(result.error || '没有收到完整的更新记录。');
          }
          onApplied(result);
        } catch (error) {
          // 确认已发出，断线时服务端可能已经写入。读回清单，不沿用旧凭据重试。
          onApplied({ results: [], unknown: formatError(error) });
        }
      }
      return h(Overlay, { label: '更新详情', onClose: busy ? null : onClose },
        h('div', { className: 'po-over' },
          h('div', { className: 'head' },
            h('h3', null, single?.name || '全部更新 · ' + nf(items.length) + ' 项'),
            h('button', { className: 'po-btn close', disabled: busy, onClick: onClose }, '关闭')),
          phase === 'detail' && single && h('div', { className: 'po-sec' },
            h('div', { className: 'po-meta' }, SOURCE[single.source], single.service, single.scope === 'project' ? '项目级' : single.scope === 'user' ? '用户级' : null,
              h('span', { className: 'po-tag' }, single.current + ' → ' + single.latest),
              single.important && h('span', { className: 'po-badge po-flag' }, '重要'), single.publishedAt ? fmtTime(single.publishedAt) + ' 发布' : '发布时间未知'),
            h('h4', null, '变更说明'), h('p', { className: 'po-release-copy' }, single.notes?.body || single.summary || '上游没有提供可用的变更说明。'),
            link && h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, '查看上游原文 ↗')),
          phase === 'detail' && !single && h('div', { className: 'po-sec' },
            h('p', { className: 'po-sub' }, '包含所有来源，不受当前筛选影响。'),
            items.map(item => h('div', { key: item.id, className: 'po-kv' }, h('strong', null, item.name, item.service && ' · ' + item.service), h('span', { className: 'po-version' }, item.current + ' → ' + item.latest)))),
          phase === 'detail' && h('div', { className: 'po-note' },
            project && h('p', null, '当前项目：', project.path),
            touchesProject && h('p', null, project?.kind === 'remote' ? '远程项目只读，不执行仓库脚本。' : '本地项目校验可能执行 ./aiman verify --fast 或包管理器检查，并生成缓存或校验记录。'),
            h('p', null, '校验不会升级软件，校验通过后还需要确认。')),
          busy && loading(phase === 'checking' ? '正在核对版本与本地状态，等待桌面校验…' : '正在应用已确认的更新…'),
          phase === 'review' && h('div', { className: 'po-sec', 'aria-live': 'polite' },
            h('h4', null, canApply ? '校验通过' : '校验未通过，未执行更新'),
            checks.filter(Boolean).map((step, i) => h('div', { className: 'po-check-result', key: i },
              h('strong', null, step.ok ? '通过 · ' : '未通过 · ', step.label), h('p', null, step.message))),
            (failure || check?.error) && errorBox(failure || check.error),
            canApply && h('div', { className: 'po-alert' }, '确认后将修改所选的 ', nf(items.length), ' 项。涉及插件或 Skill 的改动会影响其他会话。')),
          !busy && h('div', { className: 'foot' },
            h('button', { className: 'po-btn', onClick: onClose }, '取消'),
            canApply ? h('button', { className: 'po-btn primary', onClick: confirm }, '确认更新 ' + nf(items.length) + ' 项')
              : h('button', { className: 'po-btn primary', onClick: preflight }, phase === 'review' ? '重新校验' : '开始校验'))));
    }

    function UpdatesPanel({ sectionRef, state, onRetry, onReview, log }) {
      const [filter, setFilter] = useState('all');
      const items = state.data?.items || [];
      const counts = state.data?.counts;
      const visible = items.filter(item => filter === 'all' || item.source === filter);
      return h('section', { className: 'po-section po-upd', ref: sectionRef, tabIndex: -1, 'aria-label': '更新中心' },
        h('div', { className: 'po-line' }, h('h2', null, '更新中心'),
          counts?.important > 0 && h('span', { className: 'po-sub' }, nf(counts.important) + ' 项重要'),
          items.length > 0 && h('button', { className: 'po-text po-tail', onClick: () => onReview(items) }, '校验全部 ' + nf(items.length) + ' 项')),
        log && h('div', { className: 'po-upd-log', role: 'status' }, h('strong', null, '更新结果'),
          log.unknown && errorBox('更新结果未确认。请核对重新读取的版本清单。' + log.unknown),
          log.results.map(row => h('div', { className: 'po-check-result', key: row.id },
            h('strong', null, row.ok ? '完成 · ' : row.skipped ? '跳过 · ' : '失败 · ', row.command || row.id), h('pre', null, row.output)))),
        state.loading ? loading('正在检查依赖、插件与 Skill…') : state.error ? errorBox(state.error, onRetry) : h(React.Fragment, null,
          h('div', { className: 'po-chips' }, Object.entries(SOURCE).map(([key, title]) => h('button', { key, className: 'po-chip' + (filter === key ? ' active' : ''),
            'aria-pressed': filter === key, onClick: () => setFilter(key) }, title, nf(counts?.[key === 'all' ? 'total' : key])))),
          visible.length ? visible.map(item => h('button', { className: 'po-row', key: item.id, onClick: () => onReview([item]) },
            h('span', { className: 'po-pkg' }, h('strong', null, item.name), item.important && h('span', { className: 'po-badge po-flag' }, '重要')),
            h('span', { className: 'po-sub', title: item.publishedAt || undefined }, item.publishedAt ? fmtTime(item.publishedAt).slice(0, 5) : '日期未知'),
            h('span', { className: 'po-version' }, item.current, ' → ', h('strong', null, item.latest)),
            h('span', { className: 'po-meta-row' }, SOURCE[item.source], item.service && ' · ' + item.service, ' · ', item.notes?.summary || item.summary || '暂无变更说明')))
            : h('div', { className: 'po-empty' }, '没有待更新的条目。'),
          h('p', { className: 'po-note' }, '插件对比已安装的注册表版本，Skill 仅比较来源文件，内容不同未必代表新版。')));
    }

    function Panel() {
      const [revision, bump] = React.useReducer(n => n + 1, 0);
      const [projectKey, refreshProject] = React.useReducer(n => n + 1, 0);
      const [issue, setIssue] = useState({ period: 'daily', date: '', serial: 0 });
      const [modal, setModal] = useState(null);
      const [recommendation, setRecommendation] = useState(null);
      const [log, setLog] = useState(null);
      const [active, setActive] = useState('news');
      const scroll = React.useRef(null);
      const sections = { news: React.useRef(null), radar: React.useRef(null), updates: React.useRef(null) };
      const selection = useRead(PROJECT, projectKey);
      const project = selection.data?.project;
      const identity = [project?.path, project?.confirmedAt].join(':');
      const scan = useRead(project ? REPORT + (revision ? '?refresh=1' : '') : null, revision, identity);
      const updates = useRead(selection.data ? UPDATES + (revision ? '?refresh=1' : '') : null, revision, identity);
      const issueQuery = new URLSearchParams({ period: issue.period });
      if (issue.date) issueQuery.set('date', issue.date);
      if (issue.force) issueQuery.set('force', '1');
      const result = useRead(TRENDING + '?' + issueQuery, issue.serial);
      const today = result.data?.today;
      const adviceKey = [identity, issue.period, today?.date, today?.fetchedAt, revision].join(':');
      const busy = selection.loading || scan.loading || updates.loading || result.loading;
      const ready = project && today?.items?.length && (!issue.date || today.date === issue.date) && scan.data?.aiAvailable !== false;
      const close = () => setModal(null);
      const pick = () => setModal({ type: 'project' });
      function selected() {
        setLog(null); close(); refreshProject();
      }
      function refresh() {
        setLog(null); bump(); refreshProject();
        setIssue(prev => ({ ...prev, serial: prev.serial + 1, force: true }));
      }
      function go(id) {
        const el = sections[id].current;
        if (!el) return;
        setActive(id);
        const area = scroll.current;
        const y = area.scrollTop + el.getBoundingClientRect().top - area.getBoundingClientRect().top - area.querySelector('.po-head').offsetHeight;
        area.scrollTop = id === 'news' ? 0 : Math.max(0, y);
        el.focus({ preventScroll: true });
      }
      const stale = (scan.data?.project && scan.data.project.path !== project?.path) ||
        (updates.data && Object.hasOwn(updates.data, 'projectPath') && updates.data.projectPath !== (project?.path || null));
      const updateCount = !stale && updates.data?.counts?.total;
      return h('div', { className: 'po-root' },
        h('style', null, CSS),
        h('main', { className: 'po-main', ref: scroll, 'aria-label': '技术罗盘', inert: modal ? true : undefined },
          h('div', { className: 'po-wrap' },
            h('header', { className: 'po-head' },
              h('div', { className: 'po-line' },
                h('button', { className: 'po-brand', 'aria-label': project ? '切换项目，当前为 ' + project.name : '选择项目', 'aria-haspopup': 'dialog', title: project?.path || '选择项目', disabled: selection.loading, onClick: pick },
                  glyph('folder', 18), h('span', null, project?.name || (selection.loading ? '读取项目…' : '选择项目')), glyph('down', 14)),
                scan.data?.checkedAt && h('span', { className: 'po-sub', title: fmtTime(scan.data.checkedAt) }, fmtTime(scan.data.checkedAt).slice(-5), ' 检查')),
              h('nav', { className: 'po-nav', 'aria-label': '本页导航' },
                Object.entries({ news: '热门榜', radar: '技术栈', updates: '更新中心' }).map(([id,title]) => h('button', { key: id, 'aria-current': active === id ? 'location' : undefined, onClick: () => go(id) }, title,
                  id === 'updates' && Number.isFinite(updateCount) && h('span', { className: 'po-count' }, nf(updateCount))))),
              h('div', { className: 'po-actions' },
                h('button', { className: 'po-btn po-refresh', 'aria-label': '刷新榜单和项目', disabled: busy, onClick: refresh }, glyph('reload'), h('span', null, busy ? '读取中' : '刷新')),
                h('button', { className: 'po-btn primary', disabled: !ready || stale, title: !project ? '先选择项目' : scan.data?.aiAvailable === false ? '请在 DSH 配置可用的模型' : '结合项目 README 和所选榜单推荐', onClick: () => setModal({ type: 'recommend' }) }, glyph('idea'), 'AI 推荐'))),
            h('div', { className: 'po-dash' },
              h(TrendingView, { result, sectionRef: sections.news, issue, setIssue, report: !stale && scan.data, onTop: () => go('news'),
                recommendation: recommendation?.key === adviceKey ? recommendation.data : null }),
              h('aside', { className: 'po-work' },
                selection.error || stale ? errorBox(selection.error || '项目已切换，请重新读取。', refreshProject) : h(React.Fragment, null,
                  h(Radar, { key: 'radar-' + identity, sectionRef: sections.radar, report: selection.loading ? selection : scan, onRetry: refreshProjectAndScan, onPick: pick,
                    onOpen: component => setModal({ type: 'detail', component }), onOverview: () => setModal({ type: 'overview' }) }),
                  h(UpdatesPanel, { key: 'updates-' + identity, sectionRef: sections.updates, state: selection.loading ? selection : updates, log,
                    onRetry: bump, onReview: items => setModal({ type: 'update', items }) }))))),
        ),
        modal?.type === 'project' && h(Picker, { suggestions: selection.data?.suggestions || [], canCancel: !!project, onCancel: close, onDone: selected }),
        modal?.type === 'detail' && h(Detail, { component: modal.component, aiAvailable: scan.data?.aiAvailable, onClose: close }),
        modal?.type === 'overview' && h(OverviewModal, { onClose: close, projectPath: project.path }),
        modal?.type === 'recommend' && h(RecommendModal, { period: issue.period, date: today.date, projectPath: project.path, onClose: close,
          onResult: data => setRecommendation({ key: adviceKey, data }) }),
        modal?.type === 'update' && h(UpdateDialog, { project, items: modal.items, onClose: close, onApplied: data => { setLog(data); close(); bump(); } }));
      function refreshProjectAndScan() { refreshProject(); bump(); }
    }

    function Icon(props) {
      const size = (props && props.size) || 20;
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
        h('circle', { cx: 12, cy: 12, r: 8.4, stroke: 'currentColor', strokeWidth: 1.5, opacity: .9 }),
        h('circle', { cx: 12, cy: 12, r: 4.4, stroke: 'currentColor', strokeWidth: 1.3, opacity: .55 }),
        h('circle', { cx: 12, cy: 12, r: 1.5, fill: 'currentColor' }),
        h('path', { d: 'M12 12l5.4-6.4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('circle', { cx: 18.6, cy: 4.2, r: 1.9, fill: 'currentColor' }),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            { name: 'sidebar.panellist', id: 'stack-compass', order: 41, label: '技术罗盘' },
            Icon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'stack-compass' }, Panel),
        );
      },
    };
  },
});
