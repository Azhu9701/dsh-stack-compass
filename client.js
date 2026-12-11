// Client half of dsh-project-ops: 技术栈雷达面板。
// 紧凑卡片 + 风险排序筛选 + 详情抽屉 + AI 解读（走宿主 LLM，无需自带密钥）。
// 所有请求走同源接口，不读别的插件 DOM，不依赖宿主之外的东西。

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
    const APPLY = '/project-ops/updates/apply';
    const AI = '/project-ops/ai-interpret';
    const DENSITY_KEY = 'project-ops-density';

    const RISK = {
      high: { label: '需优先升级', color: '#ef4444', soft: 'rgba(239,68,68,.14)' },
      medium: { label: '建议排期', color: '#f59e0b', soft: 'rgba(245,158,11,.14)' },
      low: { label: '可顺手升', color: '#38bdf8', soft: 'rgba(56,189,248,.14)' },
      ok: { label: '已是最新', color: '#22c55e', soft: 'rgba(34,197,94,.14)' },
      types: { label: '类型定义', color: '#a78bfa', soft: 'rgba(167,139,250,.14)' },
      unknown: { label: '待核验', color: '#94a3b8', soft: 'rgba(148,163,184,.14)' },
    };
    const RISK_ORDER = ['high', 'medium', 'low', 'ok', 'types', 'unknown'];
    const URGENCY = { now: '现在就做', soon: '排进本迭代', later: '可以等', none: '不必处理' };

    const CSS = `
.po-root { display:flex; flex-direction:column; height:100%; min-height:0; background: var(--dsw-alias-bg-base, #0b1020); color: var(--dsw-alias-label-primary, #e5e7eb); font-size:13px; line-height:1.5; }
.po-root * { box-sizing:border-box; }
.po-head { display:flex; align-items:center; gap:14px; padding:12px 20px; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.16)); background: var(--dsw-alias-bg-layer-1, #111827); flex:0 0 auto; flex-wrap:wrap; }
.po-brand { display:flex; align-items:center; gap:10px; }
.po-logo { width:30px; height:30px; border-radius:8px; display:flex; align-items:center; justify-content:center; background: var(--dsw-alias-brand-primary, #3b82f6); color:#fff; }
.po-title { font-size:14px; font-weight:650; }
.po-sub { font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-head-right { margin-left:auto; display:flex; align-items:center; gap:8px; }
.po-main { flex:1 1 auto; min-height:0; overflow:auto; padding:16px 20px 28px; }
.po-wrap { max-width:1240px; margin:0 auto; }
.po-btn { border:1px solid var(--dsw-alias-border-l2, rgba(148,163,184,.25)); background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.1)); color: var(--dsw-alias-label-primary, #e5e7eb); padding:5px 11px; border-radius:7px; cursor:pointer; font-size:12px; }
.po-btn:hover { border-color: var(--dsw-alias-brand-primary, #3b82f6); }
.po-btn:disabled { opacity:.5; cursor:not-allowed; }
.po-btn.primary { background:#2563eb; border-color:#2563eb; color:#fff; }
.po-stats { display:grid; gap:8px; grid-template-columns:repeat(auto-fit,minmax(112px,1fr)); margin-bottom:12px; }
.po-stat { background: var(--dsw-alias-bg-layer-1, #111827); border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.16)); border-radius:10px; padding:9px 11px; }
.po-stat .k { font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-stat .n { font-size:19px; font-weight:700; margin-top:2px; font-variant-numeric: tabular-nums; }
.po-stat .t { font-size:10px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-toolbar { display:flex; gap:7px; flex-wrap:wrap; align-items:center; margin:10px 0 8px; }
.po-input, .po-select { background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.08)); border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.22)); color: inherit; border-radius:7px; padding:5px 9px; font-size:12px; }
.po-input { min-width:180px; }
.po-check { display:inline-flex; align-items:center; gap:6px; font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); cursor:pointer; }
.po-chips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px; }
.po-chip { border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.22)); background:transparent; color: var(--dsw-alias-label-secondary, #94a3b8); padding:4px 10px; border-radius:999px; cursor:pointer; font-size:11.5px; display:inline-flex; align-items:center; gap:5px; }
.po-chip.active { color: var(--dsw-alias-label-primary, #e5e7eb); background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.1)); border-color: var(--dsw-alias-brand-primary, #3b82f6); }
.po-chip .c { font-variant-numeric: tabular-nums; opacity:.8; }
.po-chip .sw { width:6px; height:6px; border-radius:50%; }
.po-grid { display:grid; gap:8px; }
.po-grid.compact { grid-template-columns:repeat(auto-fill,minmax(198px,1fr)); }
.po-grid.comfy { grid-template-columns:repeat(auto-fill,minmax(268px,1fr)); gap:11px; }
.po-card { text-align:left; background: var(--dsw-alias-bg-layer-1, #111827); border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.16)); border-left:3px solid var(--dsw-alias-border-l1, rgba(148,163,184,.3)); border-radius:9px; cursor:pointer; color:inherit; font:inherit; display:flex; flex-direction:column; gap:5px; }
.po-grid.compact .po-card { padding:8px 10px 7px; }
.po-grid.comfy .po-card { padding:12px 13px 11px; gap:8px; border-left-width:4px; }
.po-card:hover { box-shadow:0 6px 16px rgba(2,6,23,.2); transform:translateY(-1px); transition: transform .12s ease, box-shadow .12s ease; }
.po-card:focus-visible { outline:2px solid var(--dsw-alias-brand-primary, #3b82f6); outline-offset:2px; }
.po-name { font-weight:650; word-break:break-all; }
.po-grid.compact .po-name { font-size:11.5px; line-height:1.3; }
.po-grid.comfy .po-name { font-size:13px; }
.po-svc { font-size:10px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-vers { display:flex; align-items:center; gap:5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; flex-wrap:wrap; }
.po-vers .now { color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-vers .new { font-weight:650; }
.po-bar { height:4px; border-radius:999px; background: rgba(148,163,184,.16); overflow:hidden; }
.po-grid.comfy .po-bar { height:6px; }
.po-bar i { display:block; height:100%; border-radius:999px; }
.po-meta { display:flex; align-items:center; gap:6px; font-size:10px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-pill { padding:0 6px; border-radius:999px; font-size:10px; font-weight:600; border:1px solid transparent; white-space:nowrap; }
.po-score { margin-left:auto; font-variant-numeric: tabular-nums; font-weight:650; }
.po-upd { margin-top: 18px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.16)); padding-top: 12px; }
.po-upd-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.po-upd-chips { display:flex; gap:6px; flex-wrap:wrap; margin:10px 0 8px; }
.po-upd-list { display:flex; flex-direction:column; gap:2px; }
.po-upd-row { display:grid; grid-template-columns: 52px minmax(140px, 1.1fr) minmax(150px, 1fr) 92px minmax(0, 1.6fr); gap:8px; align-items:center; text-align:left; background:transparent; border:0; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.1)); color:inherit; font:inherit; padding:8px 4px; cursor:pointer; border-radius:6px; }
.po-upd-row:hover { background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.06)); }
.po-upd-row.important { box-shadow: inset 3px 0 0 #ef4444; }
.po-upd-src { font-size:10.5px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-upd-name { font-size:12px; font-weight:650; word-break:break-all; }
.po-upd-flag { margin-left:6px; font-size:10px; color:#ef4444; border:1px solid rgba(239,68,68,.5); border-radius:999px; padding:0 6px; }
.po-upd-ver { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-upd-date { font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-upd-sum { font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.po-upd-log { margin-top:10px; border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.18)); border-radius:8px; padding:8px 10px; }
.po-upd-logline { display:flex; gap:4px; font-size:11px; line-height:1.6; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break:break-all; }
@media (max-width: 900px) { .po-upd-row { grid-template-columns: 44px 1fr auto; } .po-upd-date, .po-upd-sum { display:none; } }
.po-empty { padding:36px 12px; text-align:center; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-alert { padding:9px 12px; border-radius:8px; margin-bottom:10px; font-size:12px; background: rgba(245,158,11,.12); border:1px solid rgba(245,158,11,.35); color: var(--dsw-alias-state-warn-primary, #f59e0b); }
.po-mask { position:fixed; inset:0; background: rgba(2,6,23,.55); display:flex; align-items:center; justify-content:center; padding:20px; z-index:90; }
.po-sheet { width:min(620px,100%); max-height:88vh; overflow:auto; background: var(--dsw-alias-bg-layer-1, #111827); border:1px solid var(--dsw-alias-border-l2, rgba(148,163,184,.25)); border-radius:13px; padding:16px 18px; box-shadow:0 26px 64px rgba(0,0,0,.4); }
.po-sheet h3 { margin:0; font-size:15px; word-break:break-all; }
.po-sheet .head { display:flex; gap:10px; align-items:flex-start; }
.po-sheet .head .close { margin-left:auto; }
.po-sheet .meta { display:flex; gap:6px; flex-wrap:wrap; margin:7px 0 10px; }
.po-tag { padding:0 7px; border-radius:6px; font-size:11px; background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.1)); color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-verline { display:flex; gap:8px; flex-wrap:wrap; align-items:baseline; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:13px; margin-bottom:7px; }
.po-verline .lbl { font-family: inherit; font-size:11px; color: var(--dsw-alias-label-secondary, #94a3b8); margin-right:4px; }
.po-sec { margin-top:13px; }
.po-sec h4 { margin:0 0 5px; font-size:11.5px; color: var(--dsw-alias-label-secondary, #94a3b8); font-weight:600; letter-spacing:.3px; display:flex; align-items:center; gap:6px; }
.po-sec ol, .po-sec ul { margin:0; padding-left:17px; font-size:12px; line-height:1.65; }
.po-sec li { margin-bottom:2px; }
.po-kv { display:flex; justify-content:space-between; gap:10px; font-size:11.5px; padding:4px 0; border-bottom:1px dashed var(--dsw-alias-border-l1, rgba(148,163,184,.14)); }
.po-kv:last-child { border-bottom:0; }
.po-kv .k { color: var(--dsw-alias-label-secondary, #94a3b8); white-space:nowrap; }
.po-kv .v { text-align:right; word-break:break-all; }
.po-ai { margin-top:13px; border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.22)); border-radius:10px; padding:11px 12px; background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.05)); }
.po-ai .top { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.po-ai .badge { font-size:10px; padding:1px 7px; border-radius:999px; background: rgba(167,139,250,.15); color:#a78bfa; border:1px solid rgba(167,139,250,.4); }
.po-ai .grow { margin-left:auto; }
.po-pick { max-width:660px; margin:26px auto 0; }
.po-pick h2 { margin:0 0 4px; font-size:15px; }
.po-pick .desc { font-size:12px; color: var(--dsw-alias-label-secondary, #94a3b8); margin-bottom:14px; line-height:1.6; }
.po-mode { display:flex; gap:6px; margin-bottom:10px; }
.po-field { display:flex; gap:8px; }
.po-field .po-input { flex:1 1 auto; min-width:0; }
.po-ws { display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:8px; margin:12px 0 4px; }
.po-ws-item { text-align:left; border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.22)); border-radius:9px; padding:8px 10px; background: var(--dsw-alias-bg-layer-1, #111827); color:inherit; font:inherit; cursor:pointer; display:flex; flex-direction:column; gap:2px; }
.po-ws-item:hover { border-color: var(--dsw-alias-brand-primary, #3b82f6); }
.po-ws-item.active { border-color: var(--dsw-alias-brand-primary, #3b82f6); box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary, #3b82f6) inset; }
.po-ws-name { font-weight:650; font-size:12.5px; display:flex; align-items:center; gap:6px; }
.po-ws-meta { font-size:10.5px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-ws-path { font-size:10px; color: var(--dsw-alias-label-secondary, #94a3b8); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.po-sugg { display:flex; gap:6px; flex-wrap:wrap; margin:8px 0 0; }
.po-sugg button { border:1px dashed var(--dsw-alias-border-l1, rgba(148,163,184,.3)); background:transparent; color: var(--dsw-alias-label-secondary, #94a3b8); border-radius:6px; padding:3px 8px; font-size:11px; cursor:pointer; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.po-sugg button:hover { border-color: var(--dsw-alias-brand-primary, #3b82f6); color: inherit; }
.po-nav { display:flex; gap:6px; }
.po-nav .po-chip { font-size:12px; }
.po-trend { border-top:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.14)); }
.po-trend-row { display:flex; align-items:flex-start; gap:9px; padding:10px 6px; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.1)); font-size:12px; }
.po-trend-row:hover { background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.06)); }
.po-trend-rank { width:22px; text-align:right; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-trend-main { flex:1 1 auto; min-width:0; }
.po-trend-repo { font-weight:650; word-break:break-all; }
.po-trend-repo a { color: inherit; text-decoration:none; }
.po-trend-repo a:hover { text-decoration:underline; }
.po-trend-desc { font-size:11.5px; color: var(--dsw-alias-label-secondary, #94a3b8); margin-top:4px; line-height:1.65; white-space:normal; overflow:visible; text-overflow:clip; word-break:break-word; }
.po-trend-num { flex:0 0 auto; text-align:right; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary, #94a3b8); white-space:nowrap; font-size:11px; }
.po-trend-num b { color: var(--dsw-alias-label-primary, #e5e7eb); }
.po-badge { padding:0 6px; border-radius:999px; font-size:10px; border:1px solid transparent; white-space:nowrap; }
.po-badge.new { color:#22c55e; background:rgba(34,197,94,.12); border-color:rgba(34,197,94,.35); }
.po-badge.up { color:#f59e0b; background:rgba(245,158,11,.12); border-color:rgba(245,158,11,.35); }
.po-badge.down { color:#94a3b8; }
.po-history { display:flex; gap:6px; flex-wrap:wrap; margin:10px 0; }
.po-datebar { display:flex; align-items:center; gap:8px; margin:12px 0 4px; }
.po-datebar .po-sub { white-space:nowrap; }
.po-datesel { padding:3px 7px; font-size:11.5px; max-width:120px; }
.po-dash { display:grid; grid-template-columns:minmax(0,1fr) 360px; gap:16px; align-items:start; }
.po-dash-side { position:sticky; top:10px; }
@media (max-width:1150px) { .po-dash { grid-template-columns:1fr; } .po-dash-side { position:static; } }
.po-side-card { border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.18)); border-radius:12px; padding:11px 12px; background: var(--dsw-alias-bg-layer-1, #111827); }
.po-side-head { display:flex; align-items:flex-start; gap:8px; margin-bottom:8px; flex-wrap:wrap; }
.po-side-title { font-size:13px; font-weight:650; }
.po-side-actions { display:flex; gap:6px; margin-top:8px; }
.po-side-actions .po-btn { flex:1 1 auto; }
.po-trend-row.compact { padding:10px 3px; gap:6px; }
.po-trend-row.compact .po-trend-repo { font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.po-trend-row.compact .po-trend-repo a { display:inline; }
.po-trend-row.compact .po-trend-main { overflow:visible; min-width:0; }
.po-trend-row .po-trend-repo { min-width:0; }
.po-trend-row.compact .po-trend-desc { font-size:11px; line-height:1.65; margin-top:4px; }
.po-trend-row.compact .po-trend-rank { width:18px; flex:0 0 18px; font-size:10.5px; }
.po-trend-row.compact .po-trend-num { font-size:10px; }
.po-badge.same { color:#38bdf8; border-color:rgba(56,189,248,.35); background:rgba(56,189,248,.12); }
.po-browse { width:min(640px,100%); max-height:82vh; overflow:auto; background: var(--dsw-alias-bg-layer-1, #111827); border:1px solid var(--dsw-alias-border-l2, rgba(148,163,184,.25)); border-radius:13px; padding:15px 17px; box-shadow:0 26px 64px rgba(0,0,0,.4); }
.po-browse .bar { display:flex; gap:8px; align-items:center; margin-bottom:8px; }
.po-browse .path { flex:1 1 auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11.5px; color: var(--dsw-alias-label-secondary, #94a3b8); word-break:break-all; }
.po-browse .short { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px; }
.po-browse .short button { border:1px dashed var(--dsw-alias-border-l1, rgba(148,163,184,.3)); background:transparent; color: var(--dsw-alias-label-secondary, #94a3b8); border-radius:6px; padding:3px 8px; font-size:11px; cursor:pointer; }
.po-browse .list { border-top:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.14)); }
.po-browse .folder { display:flex; align-items:center; gap:8px; width:100%; text-align:left; background:transparent; border:0; border-bottom:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.1)); color:inherit; font:inherit; padding:7px 4px; cursor:pointer; border-radius:6px; }
.po-browse .folder:hover { background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.08)); }
.po-browse .folder .n { flex:1 1 auto; font-size:12.5px; }
.po-browse .folder .mark { font-size:10px; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-browse .foot { display:flex; gap:8px; justify-content:flex-end; margin-top:12px; }
.po-over { width:min(680px,100%); max-height:86vh; overflow:auto; background: var(--dsw-alias-bg-layer-1, #111827); border:1px solid var(--dsw-alias-border-l2, rgba(148,163,184,.25)); border-radius:13px; padding:16px 18px; box-shadow:0 26px 64px rgba(0,0,0,.4); }
.po-over .prio { border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.18)); border-left:3px solid var(--dsw-alias-border-l1, rgba(148,163,184,.3)); border-radius:9px; padding:10px 12px; margin-bottom:9px; }
.po-over .prio .nm { font-weight:700; font-size:13px; display:flex; align-items:center; gap:7px; }
.po-over .prio .no { width:18px; height:18px; flex:0 0 18px; border-radius:50%; background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.12)); color: var(--dsw-alias-label-secondary, #94a3b8); font-size:11px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; }
.po-over .prio .row { display:flex; gap:7px; margin-top:7px; font-size:12px; line-height:1.6; }
.po-over .prio .row .lb { flex:0 0 74px; text-align:center; font-size:10.5px; font-weight:650; padding:1px 7px; border-radius:5px; height:fit-content; white-space:nowrap; }
.po-over .prio .row.benefit { border-left:2px solid #22c55e; padding-left:8px; }
.po-over .prio .row.benefit .lb { color:#16a34a; background:rgba(34,197,94,.12); }
.po-over .prio .row.risk { border-left:2px solid #f59e0b; padding-left:8px; }
.po-over .prio .row.risk .lb { color:#d97706; background:rgba(245,158,11,.13); }
.po-over .prio .row.action { border-left:2px solid #38bdf8; padding-left:8px; }
.po-over .prio .row.action .lb { color:#0284c7; background:rgba(56,189,248,.13); }
.po-lead { font-size:13px; line-height:1.8; color: var(--dsw-alias-label-primary, #f1f5f9); }
.po-lead-box { border-left:3px solid var(--dsw-alias-brand-primary, #3b82f6); padding:9px 13px; border-radius:0 9px 9px 0; background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.06)); }
.po-sec h4 { font-size:11.5px; margin:0 0 8px; color: var(--dsw-alias-label-secondary, #94a3b8); font-weight:650; letter-spacing:.5px; }
.po-foot { border-top:1px dashed var(--dsw-alias-border-l1, rgba(148,163,184,.2)); margin-top:14px; padding-top:9px; font-size:10.5px; line-height:1.6; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-over .po-sec { margin-top:18px; }
.po-over .po-sec:first-child { margin-top:12px; }
.po-over ul { margin:0; padding-left:17px; font-size:12px; line-height:1.7; }
.po-over ul li { margin-bottom:5px; }
.po-preview { margin-top:12px; border:1px solid var(--dsw-alias-border-l1, rgba(148,163,184,.22)); border-radius:10px; padding:12px 13px; background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.05)); }
.po-preview .row { display:flex; justify-content:space-between; gap:12px; font-size:12px; padding:3px 0; }
.po-preview .row .k { color: var(--dsw-alias-label-secondary, #94a3b8); white-space:nowrap; }
.po-preview .row .v { text-align:right; word-break:break-all; }
.po-preview .foot { display:flex; gap:8px; justify-content:flex-end; margin-top:10px; }
@media (max-width: 900px) {
  .po-main { padding: 10px 12px 20px; }
  .po-head { padding: 10px 12px; gap: 8px; }
  .po-brand { flex: 1 1 100%; }
  .po-head-right { margin-left: 0; width: 100%; flex-wrap: wrap; }
  .po-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .po-toolbar .po-input, .po-toolbar .po-select { flex: 1 1 100%; min-width: 0; }
  .po-grid.compact { grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 6px; }
  .po-grid.comfy { grid-template-columns: 1fr; }
  .po-chips { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; -webkit-overflow-scrolling: touch; }
  .po-chip { flex: 0 0 auto; min-height: 34px; display: inline-flex; align-items: center; }
  .po-btn { min-height: 34px; }
  .po-mask { padding: 0; align-items: flex-end; }
  .po-sheet, .po-over, .po-browse { width: 100%; max-width: 100%; max-height: 92vh; border-radius: 14px 14px 0 0; }
  .po-datebar { flex-wrap: wrap; gap: 6px; }
  .po-datesel { max-width: none; flex: 1 1 120px; min-height: 34px; }
  .po-side-card { padding: 10px; }
  .po-ws { grid-template-columns: 1fr; }
  .po-field { flex-wrap: wrap; }
  .po-field .po-input { flex: 1 1 100%; }
  .po-field .po-btn { flex: 1 1 auto; }
}
@media (max-width: 560px) {
  .po-title { font-size: 13px; }
  .po-stat { padding: 8px 10px; }
  .po-stat .n { font-size: 17px; }
  .po-grid.compact { grid-template-columns: 1fr 1fr; }
  .po-card { padding: 8px; }
  .po-trend-row { padding: 9px 2px; }
  .po-over .prio .row .lb { flex: 0 0 64px; }
  .po-sheet { max-height: 94vh; }
  .po-over, .po-browse { max-height: 94vh; }
}
/* ---- 排版与可访问性打磨（Web Interface Guidelines） ---- */
.po-root { --po-ring: var(--dsw-alias-brand-primary, #3b82f6); }
.po-title, .po-side-title, .po-over h3, .po-sheet h3, .po-pick h2, .po-browse h3 { text-wrap: balance; }
.po-note, .po-trend-desc, .po-preview .row .v, .po-kv .v { text-wrap: pretty; }
.po-stat .n, .po-score, .po-trend-num, .po-upd-ver, .po-datesel, .po-upd-date { font-variant-numeric: tabular-nums; }
.po-btn, .po-chip, .po-ws-item, .po-upd-row, .po-card, .po-sugg button, .po-folder { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.po-btn { min-height: 30px; padding: 5px 11px; line-height: 1.2; }
.po-btn:hover { background: var(--dsw-alias-bg-layer-2, rgba(148,163,184,.12)); }
.po-btn:active { transform: translateY(1px); }
.po-btn:focus-visible, .po-chip:focus-visible, .po-ws-item:focus-visible, .po-upd-row:focus-visible,
.po-card:focus-visible, .po-sugg button:focus-visible, .po-folder:focus-visible, .po-input:focus-visible,
.po-select:focus-visible, a:focus-visible { outline: 2px solid var(--po-ring); outline-offset: 2px; }
.po-input, .po-select { min-height: 30px; }
.po-mask, .po-sheet, .po-over, .po-browse, .po-upd-list { overscroll-behavior: contain; }
.po-upd-src, .po-upd-date { white-space: nowrap; }
.po-upd-name, .po-upd-sum { min-width: 0; }
.po-upd-row > * { min-width: 0; }
.po-sec h4, .po-upd-head b { letter-spacing: .2px; }
.po-card:hover { transform: translateY(-1px); }
.po-upd-log { max-height: 220px; overflow: auto; }
@media (prefers-reduced-motion: reduce) {
  .po-card, .po-btn, .po-upd-row, .po-bar i, .po-ws-item { transition: none !important; }
  .po-card:hover, .po-btn:active { transform: none; }
}
.po-note { margin-top:10px; font-size:10.5px; line-height:1.6; color: var(--dsw-alias-label-secondary, #94a3b8); }
.po-loading { padding:28px 12px; text-align:center; color: var(--dsw-alias-label-secondary, #94a3b8); }
`;

    function nf(value) {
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

    function RiskPill(props) {
      const meta = RISK[props.risk] || RISK.unknown;
      return h('span', {
        className: 'po-pill',
        style: { color: meta.color, background: meta.soft, borderColor: meta.color + '55' },
      }, props.children || meta.label);
    }

    function Card(props) {
      const c = props.component;
      const meta = RISK[c.risk] || RISK.unknown;
      const width = c.score > 0 ? Math.max(6, Math.min(100, c.score)) : 0;
      const open = () => props.onOpen(c);
      return h('article', {
        className: 'po-card',
        style: { borderLeftColor: meta.color },
        role: 'button',
        tabIndex: 0,
        'aria-label': c.name + '，' + meta.label,
        onClick: open,
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            open();
          }
        },
      },
      h('div', { className: 'po-name' }, c.name),
      h('div', { className: 'po-svc' }, c.service + (c.depType === 'dev' ? ' · 开发' : '')),
      h('div', { className: 'po-vers' },
        h('span', { className: 'now' }, c.installed || '未解析'),
        h('span', { style: { opacity: .55 } }, '→'),
        h('span', { className: 'new' }, c.latest || '未知'),
      ),
      h('div', { className: 'po-bar' }, h('i', { style: { width: width + '%', background: meta.color } })),
      h('div', { className: 'po-meta' },
        h(RiskPill, { risk: c.risk }),
        h('span', null, c.gap && c.gap.label ? c.gap.label : '—'),
        h('span', { className: 'po-score', style: { color: meta.color } }, c.score),
      ));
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
      return h('div', { className: 'po-mask', onClick: props.onClose },
        h('div', { className: 'po-sheet', role: 'dialog', 'aria-modal': 'true', onClick: (event) => event.stopPropagation() },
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
            h('span', { className: 'po-tag' }, '风险分 ' + c.score + '/100'),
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

      return h('div', { className: 'po-mask', onClick: props.onClose },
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
                      h('span', null, '📁'),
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
          const res = await fetch(OVERVIEW, { method: 'POST', credentials: 'same-origin' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setState({ status: 'done', data });
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }, []);

      useEffect(() => { run(); }, [run]);

      const data = state.status === 'done' ? state.data : null;

      return h('div', { className: 'po-mask', onClick: props.onClose },
        h('div', { className: 'po-over', role: 'dialog', 'aria-modal': 'true', onClick: (event) => event.stopPropagation() },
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

      return h('div', { className: 'po-mask', onClick: props.onClose },
        h('div', { className: 'po-over', role: 'dialog', 'aria-modal': 'true', onClick: (event) => event.stopPropagation() },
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

      async function prepare(target) {
        const nextValue = typeof target === 'string' ? target : value;
        setBusy('prepare');
        setActivePath(nextValue);
        setError(null);
        setPreview(null);
        try {
          const res = await fetch(PREPARE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ kind: mode, value: nextValue }),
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
        if (!preview) return;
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
          props.onDone(data.project);
        } catch (err) {
          setError({ message: err && err.message ? err.message : String(err) });
          setBusy('');
        }
      }

      function pickWorkspace(target) {
        setMode('local');
        setValue(target);
        prepare(target);
      }

      const suggestions = Array.isArray(props.suggestions) ? props.suggestions : [];

      return h('div', { className: 'po-pick' },
        h('h2', null, props.canCancel ? '切换要扫描的项目' : '先选择要扫描的项目'),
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
                      onClick: () => { setMode('local'); setValue(item); setPreview(null); setError(null); prepare(item); },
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
                prepare(picked);
              },
            })
          : null,
      );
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
            body: JSON.stringify({ period: props.period || 'daily', date: props.date || '' }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setState({ status: 'done', data });
        } catch (error) {
          setState({ status: 'error', error: error && error.message ? error.message : String(error) });
        }
      }, [props.period, props.date]);

      useEffect(() => { run(); }, [run]);
      const data = state.status === 'done' ? state.data : null;

      return h('div', { className: 'po-mask', onClick: props.onClose },
        h('div', { className: 'po-over', role: 'dialog', 'aria-modal': 'true', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('h3', { style: { margin: 0, fontSize: 15 } }, '先进技术推荐'),
            data ? h('span', { className: 'po-tag' }, (data.model ? data.model.provider + '/' + data.model.model : '') + (data.cached ? ' · 缓存' : '')) : null,
            h('span', { style: { marginLeft: 'auto' } }),
            h('button', { className: 'po-btn', disabled: state.status === 'loading', onClick: run }, state.status === 'loading' ? '分析中…' : '重新推荐'),
            h('button', { className: 'po-btn', onClick: props.onClose }, '关闭'),
          ),
          state.status === 'loading' ? h('div', { className: 'po-loading' }, '正在结合你的技术栈与今日榜单做推荐，通常 15–40 秒。') : null,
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
              h('div', null, '只从当日榜单里选，数字来自榜单快照；README 缺失或被截断会在补充里说明。采用与否自己拍板。'),
            ),
          ) : null,
        ),
      );
    }

    function TrendingView(props) {
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [viewing, setViewing] = useState('');
      const [period, setPeriod] = useState('daily');
      const [archiveDate, setArchiveDate] = useState('');
      const [recommendOpen, setRecommendOpen] = useState(false);
      const compact = !!props.compact;
      const ecosystems = Array.isArray(props.ecosystems) ? props.ecosystems : [];
      const sameEcosystem = (language) => {
        const map = { TypeScript: 'npm', JavaScript: 'npm', Rust: 'cargo', Python: 'python', Go: 'go', C: 'c', 'C++': 'c' };
        const eco = map[language];
        return eco && ecosystems.includes(eco);
      };

      const load = useCallback(async (dateKey, force, nextPeriod) => {
        const activePeriod = nextPeriod || period;
        setState((prev) => ({ ...prev, loading: true, error: '' }));
        try {
          const query = ['period=' + encodeURIComponent(activePeriod)];
          if (dateKey) query.push('date=' + encodeURIComponent(dateKey));
          if (force) query.push('force=1');
          const res = await fetch(TRENDING + '?' + query.join('&'), { credentials: 'same-origin', cache: 'no-store' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setState({ loading: false, error: '', data });
        } catch (error) {
          setState({ loading: false, error: error && error.message ? error.message : String(error), data: null });
        }
      }, [period]);

      // 只在挂载时按今日加载一次；切周期由 switchPeriod 显式触发
      useEffect(() => { load('', false, 'daily'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

      function pickDate(dateKey) {
        setViewing(dateKey);
        load(dateKey, false, period);
      }

      function switchPeriod(next) {
        setPeriod(next);
        setViewing('');
        load(next === 'archive' && archiveDate ? archiveDate : '', false, next);
      }

      const data = state.data || {};
      const today = data.today || {};
      const items = Array.isArray(today.items) ? today.items : [];
      const history = Array.isArray(data.history) ? data.history : [];

      const sameCount = items.filter((item) => sameEcosystem(item.language)).length;
      const head = h('div', { className: 'po-side-head' },
        h('div', null,
          h('div', { className: 'po-side-title' }, '热门榜'),
          h('div', { className: 'po-sub' },
            (today.date || '—') + (today.source ? ' · ' + today.source : '') + (sameCount ? ' · 同栈 ' + sameCount + ' 条' : ''),
          ),
        ),
        h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' } },
          h('button', { className: 'po-chip' + (period === 'daily' ? ' active' : ''), onClick: () => switchPeriod('daily') }, '今日'),
          h('button', { className: 'po-chip' + (period === 'weekly' ? ' active' : ''), onClick: () => switchPeriod('weekly') }, '本周'),
          h('button', { className: 'po-chip' + (period === 'archive' ? ' active' : ''), onClick: () => switchPeriod('archive') }, '归档'),
        ),
      );

      const body = state.loading
        ? h('div', { className: 'po-loading', style: { padding: '18px 8px' } }, '正在读取榜单…')
        : state.error
          ? h('div', null,
              h('div', { className: 'po-alert', style: { margin: '8px 0' } }, state.error),
              h('button', { className: 'po-btn', onClick: () => load(viewing, true, period) }, '重试'),
            )
          : h('div', null,
              h('div', { className: 'po-datebar' },
                h('span', { className: 'po-sub' }, period === 'weekly' ? '期数' : '日期'),
                h('select', {
                  className: 'po-select po-datesel',
                  'aria-label': period === 'weekly' ? '期数' : '日期',
                  value: today.date || '',
                  onChange: (event) => pickDate(event.target.value),
                },
                  period === 'archive'
                    ? (() => {
                        const dates = (history.length ? history : [{ date: today.date }]).map((entry) => entry.date);
                        const byYear = new Map();
                        for (const date of dates) {
                          const year = date.slice(0, 4);
                          if (!byYear.has(year)) byYear.set(year, []);
                          byYear.get(year).push(date);
                        }
                        return Array.from(byYear.entries()).map(([year, list]) => h('optgroup', { key: year, label: year },
                          ...list.map((date) => h('option', { key: date, value: date }, date.slice(5) + (date === today.date ? '（最新）' : ''))),
                        ));
                      })()
                    : (history.length ? history : [{ date: today.date }]).map((entry) => h('option', { key: entry.date, value: entry.date },
                        period === 'weekly'
                          ? entry.date.replace(/^\d{4}-/, '')
                          : entry.date.slice(5) + (entry.date === today.date ? '（最新）' : ''),
                      )),
                ),
                h('span', { className: 'po-sub', style: { marginLeft: 'auto' } },
                  data.archive && data.archive.total ? '收录 ' + nf(data.archive.total) + ' 期' : '共 ' + nf(items.length) + ' 条',
                ),
              ),
              h('div', { className: 'po-trend' },
                ...items.map((item) => h('div', { key: item.repo, className: 'po-trend-row' + (compact ? ' compact' : '') },
                  h('span', { className: 'po-trend-rank' }, item.rank),
                  h('div', { className: 'po-trend-main' },
                    h('div', { className: 'po-trend-repo' },
                      h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, item.repo),
                      sameEcosystem(item.language) ? h('span', { className: 'po-badge same' }, '同栈') : null,
                      item.isNew ? h('span', { className: 'po-badge new' }, '新') : null,
                      item.rankChange > 0 ? h('span', { className: 'po-badge up' }, '↑' + item.rankChange) : null,
                    ),
                    h('div', { className: 'po-trend-desc', title: item.description || '' }, (item.descriptionZh || item.description || '—')),
                  ),
                  h('span', { className: 'po-trend-num' }, h('b', null, nf(item.stars))),
                  h('span', { className: 'po-trend-num', style: { color: '#22c55e' } },
                    item.starsToday ? '+' + nf(item.starsToday) : '—'),
                )),
              ),
              period === 'archive'
                ? h('div', { style: { display: 'flex', gap: 6, marginBottom: 6 } },
                    h('input', {
                      className: 'po-input',
                      style: { flex: '1 1 auto', minWidth: 0, padding: '3px 7px' },
                      placeholder: '2026-11-30',
                      value: archiveDate,
                      onChange: (event) => setArchiveDate(event.target.value),
                      onKeyDown: (event) => { if (event.key === 'Enter') load(archiveDate, false, 'archive'); },
                    }),
                    h('button', { className: 'po-btn', onClick: () => load(archiveDate, false, 'archive') }, '读取'),
                  )
                : null,
              h('div', { className: 'po-side-actions' },
                h('button', {
                  className: 'po-btn primary',
                  disabled: !props.hasProject,
                  title: props.hasProject ? '' : '先在左边确认项目',
                  onClick: () => setRecommendOpen(true),
                }, 'AI 推荐先进技术'),
                h('button', { className: 'po-btn', onClick: () => { setViewing(''); load('', true, period); } }, '刷新'),
              ),
              data.translation && data.translation.available
                ? h('div', { className: 'po-note', style: { marginTop: 6 } },
                    data.translation.translated > 0
                      ? '简介已译 ' + data.translation.translated + ' 条'
                      : '简介译文已缓存',
                    data.translation.errors ? '，' + data.translation.errors + ' 条失败保留原文' : '')
                : null,
            );

      return h('section', { className: 'po-side-card' },
        head,
        body,
        recommendOpen ? h(RecommendModal, { period, date: period === 'archive' ? archiveDate : '', onClose: () => setRecommendOpen(false) }) : null,
      );
    }

    function Panel() {
      const [phase, setPhase] = useState('boot');
      const [project, setProject] = useState({ data: null, suggestions: [] });
      const [state, setState] = useState({ loading: false, error: '', data: null });
      const [refreshing, setRefreshing] = useState(false);
      const [risk, setRisk] = useState('all');
      const [sort, setSort] = useState('risk');
      const [service, setService] = useState('all');
      const [query, setQuery] = useState('');
      const [hideQuiet, setHideQuiet] = useState(true);
      const [detail, setDetail] = useState(null);
      const [overviewOpen, setOverviewOpen] = useState(false);
      const [density, setDensity] = useState(() => {
        try {
          return window.localStorage.getItem(DENSITY_KEY) === 'comfy' ? 'comfy' : 'compact';
        } catch {
          return 'compact';
        }
      });

      const loadProject = useCallback(async () => {
        try {
          const res = await fetch(PROJECT, { credentials: 'same-origin', cache: 'no-store' });
          const data = await res.json();
          setProject({ data: data.project || null, suggestions: Array.isArray(data.suggestions) ? data.suggestions : [] });
          return data.project || null;
        } catch {
          setProject({ data: null, suggestions: [] });
          return null;
        }
      }, []);

      const loadReport = useCallback(async (force) => {
        setState((prev) => ({ ...prev, loading: true, error: '' }));
        try {
          const res = await fetch(REPORT + (force ? '?refresh=1' : ''), { credentials: 'same-origin', cache: 'no-store' });
          if (res.status === 409) {
            setState({ loading: false, error: '', data: null });
            setPhase('select');
            return;
          }
          let data;
          try {
            data = await res.json();
          } catch {
            setState({ loading: false, error: '接口返回了非 JSON（HTTP ' + res.status + '）', data: null });
            return;
          }
          if (!res.ok || data.error) {
            setState({ loading: false, error: data.error || 'HTTP ' + res.status, data: null });
            return;
          }
          setState({ loading: false, error: '', data });
        } catch (error) {
          setState({ loading: false, error: '无法连接插件接口：' + (error && error.message ? error.message : String(error)), data: null });
        }
      }, []);

      useEffect(() => {
        (async () => {
          const current = await loadProject();
          if (current) {
            setPhase('report');
            await loadReport(false);
          } else {
            setPhase('select');
          }
        })();
      }, [loadProject, loadReport]);

      useEffect(() => {
        if (!detail) return undefined;
        const onKey = (event) => { if (event.key === 'Escape') setDetail(null); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [detail]);

      function switchDensity(next) {
        setDensity(next);
        try { window.localStorage.setItem(DENSITY_KEY, next); } catch { /* ignore */ }
      }

      async function refresh() {
        setRefreshing(true);
        await loadReport(true);
        setRefreshing(false);
      }

      async function onProjectConfirmed(saved) {
        setProject((prev) => ({ ...prev, data: saved }));
        setPhase('report');
        setDetail(null);
        await loadReport(true);
      }

      const data = state.data || {};
      const components = Array.isArray(data.components) ? data.components : [];
      const summary = data.summary || {};
      const services = Array.from(new Set(components.map((c) => c.service))).sort();
      const ecosystems = Array.from(new Set(components.map((c) => c.ecosystem)));

      const counts = { all: components.length };
      for (const key of RISK_ORDER) counts[key] = 0;
      for (const c of components) counts[c.risk] = (counts[c.risk] || 0) + 1;

      const needle = query.trim().toLowerCase();
      let rows = components.filter((c) => {
        if (risk !== 'all' && c.risk !== risk) return false;
        if (hideQuiet && (c.risk === 'ok' || c.risk === 'types')) return false;
        if (service !== 'all' && c.service !== service) return false;
        if (needle && !(c.name.toLowerCase().includes(needle) || String(c.service).toLowerCase().includes(needle))) return false;
        return true;
      });
      const sorters = {
        risk: (a, b) => (RISK_ORDER.indexOf(a.risk) - RISK_ORDER.indexOf(b.risk)) || (b.score - a.score) || a.name.localeCompare(b.name),
        behind: (a, b) => behindWeight(b) - behindWeight(a) || b.score - a.score,
        lowfirst: (a, b) => a.score - b.score || a.name.localeCompare(b.name),
        name: (a, b) => a.name.localeCompare(b.name),
        service: (a, b) => String(a.service).localeCompare(String(b.service)) || b.score - a.score,
      };
      rows = rows.slice().sort(sorters[sort] || sorters.risk);

      const actionable = (summary.high || 0) + (summary.medium || 0) + (summary.low || 0);
      const currentProject = data.project || project.data;

      if (phase === 'boot') {
        return h('div', { className: 'po-root' },
          h('style', null, CSS),
          h('div', { className: 'po-loading' }, '正在读取项目选择…'),
        );
      }

      const stackBody = phase === 'select'
        ? h('div', null,
            h(Picker, {
              suggestions: project.suggestions,
              canCancel: !!project.data,
              onCancel: () => setPhase('report'),
              onDone: onProjectConfirmed,
            }),
            h('div', { className: 'po-note', style: { width: 'min(660px,100%)', margin: '10px auto 0' } },
              '还没确认项目时右侧热门榜也能用；技术栈扫描与 AI 推荐需要先选项目。'),
          )
        : h('div', null,
            state.loading ? h('div', { className: 'po-loading' }, '正在读取仓库版本并比对上游最新版…（首次约 10 秒，之后走 6 小时缓存）') : null,
            state.error ? h('div', null,
              h('div', { className: 'po-alert' }, state.error),
              h('button', { className: 'po-btn', onClick: () => loadReport(false) }, '重试'),
            ) : null,
            !state.loading && !state.error ? h('div', null,
              h('div', { className: 'po-stats' },
                h('div', { className: 'po-stat' }, h('div', { className: 'k' }, '需要处理'), h('div', { className: 'n' }, nf(actionable)), h('div', { className: 't' }, '共 ' + nf(summary.total) + ' 个组件')),
                h('div', { className: 'po-stat' }, h('div', { className: 'k', style: { color: RISK.high.color } }, '需优先升级'), h('div', { className: 'n', style: { color: RISK.high.color } }, nf(summary.high || 0)), h('div', { className: 't' }, '跨大版本或已 EOL')),
                h('div', { className: 'po-stat' }, h('div', { className: 'k', style: { color: RISK.medium.color } }, '建议排期'), h('div', { className: 'n', style: { color: RISK.medium.color } }, nf(summary.medium || 0)), h('div', { className: 't' }, '多个小版本落后')),
                h('div', { className: 'po-stat' }, h('div', { className: 'k', style: { color: RISK.ok.color } }, '已是最新'), h('div', { className: 'n', style: { color: RISK.ok.color } }, nf(summary.ok || 0)), h('div', { className: 't' }, '含 ' + nf(summary.types || 0) + ' 个类型定义')),
                h('div', { className: 'po-stat' }, h('div', { className: 'k' }, '整体落后程度'), h('div', { className: 'n' }, nf(summary.averageScore || 0)), h('div', { className: 't' }, '0 最好，越低越省心')),
              ),
              data.errors && data.errors.length ? h('div', { className: 'po-alert' }, '读取告警：' + data.errors.join('；')) : null,
              h('div', { className: 'po-toolbar' },
                h('input', { className: 'po-input', 'aria-label': '搜索组件或服务', placeholder: '搜索组件或服务…', value: query, onChange: (event) => setQuery(event.target.value) }),
                h('select', { className: 'po-select', 'aria-label': '排序方式', value: sort, onChange: (event) => setSort(event.target.value) },
                  h('option', { value: 'risk' }, '排序：风险优先'),
                  h('option', { value: 'behind' }, '排序：落后幅度'),
                  h('option', { value: 'lowfirst' }, '排序：风险从低到高'),
                  h('option', { value: 'name' }, '排序：名称'),
                  h('option', { value: 'service' }, '排序：服务'),
                ),
                h('select', { className: 'po-select', 'aria-label': '服务筛选', value: service, onChange: (event) => setService(event.target.value) },
                  h('option', { value: 'all' }, '全部服务'),
                  ...services.map((name) => h('option', { key: name, value: name }, name)),
                ),
                h('label', { className: 'po-check' },
                  h('input', { type: 'checkbox', checked: hideQuiet, onChange: (event) => setHideQuiet(event.target.checked) }),
                  '隐藏已最新',
                ),
                h('span', { style: { marginLeft: 'auto' } }),
                h('span', { className: 'po-sub' }, '显示 ' + nf(rows.length) + ' / ' + nf(components.length)),
                h('button', { className: 'po-btn', onClick: () => switchDensity(density === 'compact' ? 'comfy' : 'compact') }, density === 'compact' ? '舒适视图' : '紧凑视图'),
                h('button', { className: 'po-btn primary', onClick: () => setOverviewOpen(true) }, 'AI 分析现状'),
                h('button', { className: 'po-btn', disabled: refreshing || state.loading, onClick: refresh }, refreshing ? '检查中…' : '重新检查更新'),
              ),
              h('div', { className: 'po-chips' },
                h('button', { className: 'po-chip' + (risk === 'all' ? ' active' : ''), onClick: () => setRisk('all') }, '全部 ', h('span', { className: 'c' }, nf(counts.all))),
                ...RISK_ORDER.map((key) => h('button', { key, className: 'po-chip' + (risk === key ? ' active' : ''), onClick: () => setRisk(key) },
                  h('span', { className: 'sw', style: { background: RISK[key].color } }),
                  RISK[key].label,
                  h('span', { className: 'c' }, nf(counts[key] || 0)))),
              ),
              rows.length
                ? h('div', { className: 'po-grid ' + density }, ...rows.map((c) => h(Card, { key: c.id, component: c, onOpen: setDetail })))
                : h('div', { className: 'po-empty' }, '当前筛选下没有组件。'),
              h('div', { className: 'po-note' },
                h('div', null, '版本取自锁文件/清单里的已解析版本，最新版来自 npm registry、crates.io、PyPI、Go proxy 与 endoflife.date；查询失败标「待核验」。'),
                h('div', null, '右侧热门榜每天一份快照，简介由官方翻译服务转成中文；AI 推荐会同时用你的技术栈与所选榜单。'),
              ),
            ) : null,
          );

      return h('div', { className: 'po-root' },
        h('style', null, CSS),
        h('header', { className: 'po-head' },
          h('div', { className: 'po-brand' },
            h('span', { className: 'po-logo' }, h(Icon, { size: 17 })),
            h('div', null,
              h('div', { className: 'po-title' }, '技术罗盘'),
              h('div', { className: 'po-sub' },
                currentProject ? currentProject.name + ' · ' + currentProject.path : '未确认项目'),
            ),
          ),
          h('div', { className: 'po-head-right' },
            h('span', { className: 'po-sub' }, data.checkedAt ? '检查于 ' + fmtTime(data.checkedAt) : ''),
            h('button', { className: 'po-btn', onClick: () => setPhase('select') }, '切换项目'),
          ),
        ),
        h('main', { className: 'po-main' },
          h('div', { className: 'po-wrap' },
            h('div', { className: 'po-dash' },
              h('div', { className: 'po-dash-main' }, stackBody, h(UpdatesPanel, { onApplied: () => refresh() })),
              h('aside', { className: 'po-dash-side' }, h(TrendingView, {
                compact: true,
                hasProject: !!currentProject,
                ecosystems,
              })),
            ),
          ),
        ),
        detail ? h(Detail, { component: detail, aiAvailable: data.aiAvailable, onClose: () => setDetail(null) }) : null,
        overviewOpen ? h(OverviewModal, { onClose: () => setOverviewOpen(false) }) : null,
      );
    }

    function UpdatesPanel(props) {
      const [state, setState] = useState({ loading: true, error: '', data: null });
      const [filter, setFilter] = useState('all');
      const [detail, setDetail] = useState(null);
      const [busy, setBusy] = useState('');
      const [log, setLog] = useState(null);

      const load = useCallback(async (force) => {
        setState((prev) => ({ ...prev, loading: true, error: '' }));
        try {
          const res = await fetch(UPDATES + (force ? '?refresh=1' : ''), { credentials: 'same-origin', cache: 'no-store' });
          const data = await res.json();
          if (!res.ok || data.error) throw new Error(data.error || 'HTTP ' + res.status);
          setState({ loading: false, error: '', data });
        } catch (error) {
          setState({ loading: false, error: error && error.message ? error.message : String(error), data: null });
        }
      }, []);

      useEffect(() => { load(false); }, [load]);

      async function apply(ids) {
        setBusy(ids.length > 1 ? 'all' : ids[0]);
        setLog(null);
        try {
          const res = await fetch(APPLY, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids, verify: true }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
          setLog(data);
          setDetail(null);
          await load(true);
          if (props.onApplied) props.onApplied();
        } catch (error) {
          setLog({ results: [], error: error && error.message ? error.message : String(error) });
        } finally {
          setBusy('');
        }
      }

      const data = state.data || {};
      const items = Array.isArray(data.items) ? data.items : [];
      const counts = data.counts || {};
      const visible = items.filter((item) => filter === 'all' || item.source === filter);
      const SOURCE = { deps: '依赖', plugins: '插件', skills: 'Skill' };

      return h('div', { className: 'po-upd' },
        h('div', { className: 'po-upd-head' },
          h('b', null, '更新中心'),
          h('span', { className: 'po-sub' }, data.generatedAt ? '检查于 ' + fmtTime(data.generatedAt) : ''),
          h('span', { className: 'po-sub' }, '共 ' + nf(counts.total) + ' 条' + (counts.important ? ' · 重要 ' + nf(counts.important) : '')),
          h('span', { style: { marginLeft: 'auto' } }),
          h('button', { className: 'po-btn', disabled: state.loading || !!busy, onClick: () => load(true) }, state.loading ? '检查中…' : '重新检查'),
          h('button', {
            className: 'po-btn primary',
            disabled: !items.length || !!busy,
            onClick: () => { if (window.confirm('确定更新全部 ' + items.length + ' 条？更新会修改依赖清单/插件/Skill，并跑一次 ./aiman verify --fast。')) apply(items.map((item) => item.id)); },
          }, busy === 'all' ? '更新中…' : '一键全部更新'),
        ),
        state.loading ? h('div', { className: 'po-loading', style: { padding: '14px 8px' } }, '正在检查依赖、插件与 Skill 的新版本…') : null,
        state.error ? h('div', { className: 'po-alert' }, state.error) : null,
        !state.loading && !state.error ? h('div', null,
          h('div', { className: 'po-upd-chips' },
            ...[['all', '全部'], ['deps', '依赖'], ['plugins', '插件'], ['skills', 'Skill']].map(([key, label]) =>
              h('button', { key, className: 'po-chip' + (filter === key ? ' active' : ''), onClick: () => setFilter(key) },
                label, key === 'all' ? h('span', { className: 'c' }, nf(counts.total)) : h('span', { className: 'c' }, nf(counts[key] || 0)))),
          ),
          visible.length
            ? h('div', { className: 'po-upd-list' }, ...visible.map((item) => h('button', {
                key: item.id,
                className: 'po-upd-row' + (item.important ? ' important' : ''),
                onClick: () => setDetail(item),
              },
                h('span', { className: 'po-upd-src' }, SOURCE[item.source] || item.source),
                h('span', { className: 'po-upd-name' }, item.name, item.important ? h('span', { className: 'po-upd-flag' }, '重要') : null),
                h('span', { className: 'po-upd-ver' }, item.current + ' → ' + item.latest),
                h('span', { className: 'po-upd-date' }, item.publishedAt ? fmtTime(item.publishedAt) : '—'),
                h('span', { className: 'po-upd-sum' }, item.notes && item.notes.summary ? item.notes.summary : (item.summary || (item.notes && item.notes.missing ? '仓库没有 release 说明' : '无变更说明'))),
              )))
            : h('div', { className: 'po-empty' }, '没有待更新的条目。'),
          log
            ? h('div', { className: 'po-upd-log', 'aria-live': 'polite' },
                h('div', { className: 'po-sub' }, '更新结果'),
                ...(log.error ? [h('div', { className: 'po-alert' }, log.error)] : []),
                ...(log.results || []).map((row, i) => h('div', { key: 'r' + i, className: 'po-upd-logline' },
                  h('span', { style: { color: row.ok ? '#22c55e' : '#f59e0b' } }, row.ok ? '✓' : (row.skipped ? '·' : '✗')),
                  h('span', { style: { margin: '0 6px' } }, row.command || ''),
                  h('span', { className: 'po-sub' }, row.output || ''),
                )),
                log.verify ? h('div', { className: 'po-upd-logline' },
                  h('span', { style: { color: log.verify.ok ? '#22c55e' : '#f59e0b' } }, log.verify.ran ? (log.verify.ok ? '✓' : '✗') : '·'),
                  h('span', { style: { margin: '0 6px' } }, '校验'),
                  h('span', { className: 'po-sub' }, log.verify.output || ''),
                ) : null,
              )
            : null,
          h('div', { className: 'po-note', style: { marginTop: 8 } },
            '变更说明优先取 GitHub Releases；仓库没有 release 或接口限流时为空。Skill 只追踪 skills-lock.json 里记录来源的那些。更新会修改项目文件，执行前请确认。'),
        ) : null,
        detail ? h('div', { className: 'po-mask', onClick: () => setDetail(null) },
          h('div', { className: 'po-over', onClick: (event) => event.stopPropagation() },
            h('div', { className: 'head', style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('h3', { style: { margin: 0, fontSize: 15 } }, detail.name),
              h('span', { className: 'po-tag' }, detail.current + ' → ' + detail.latest),
              h('span', { style: { marginLeft: 'auto' } }),
              h('button', { className: 'po-btn', disabled: !!busy, onClick: () => setDetail(null) }, '关闭'),
            ),
            h('div', { className: 'po-note', style: { marginTop: 8 } },
              (detail.publishedAt ? '发布于 ' + fmtTime(detail.publishedAt) : '发布时间未知') + (detail.repoUrl ? ' · ' + detail.repoUrl : '')),
            h('div', { className: 'po-sec' },
              h('h4', null, '变更说明'),
              detail.notes && detail.notes.body
                ? h('div', { style: { fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre-wrap' } }, detail.notes.body)
                : h('div', { className: 'po-note' }, detail.notes && detail.notes.missing ? '这个版本没有 GitHub Release 说明，打开仓库 release 页查看。' : '没有拿到变更说明。'),
              detail.notes && detail.notes.url ? h('a', { className: 'po-btn', href: detail.notes.url, target: '_blank', rel: 'noreferrer', style: { display: 'inline-block', marginTop: 8, textDecoration: 'none' } }, '打开 release 页') : null,
            ),
            h('div', { className: 'foot', style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 } },
              h('button', { className: 'po-btn primary', disabled: !!busy, onClick: () => apply([detail.id]) }, busy === detail.id ? '更新中…' : '更新这一条'),
            ),
          ),
        ) : null,
      );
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