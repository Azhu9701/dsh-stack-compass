#!/usr/bin/env node
// 不开 DSH 也能用的命令行版本：扫描一个仓库，打印按风险排序的版本差距表。
//
//   node examples/scan-cli.mjs /path/to/repo
//   node examples/scan-cli.mjs /path/to/repo --offline   # 不访问网络，只读本地版本
//   node examples/scan-cli.mjs /path/to/repo --json      # 输出完整 JSON，便于接 CI

import { scanRoots } from '../scanner.js';

const args = process.argv.slice(2);
const offline = args.includes('--offline');
const asJson = args.includes('--json');
const root = args.find((item) => !item.startsWith('--')) || process.cwd();

const report = await scanRoots({ roots: [root], offline, force: !offline });

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const pad = (text, width) => String(text ?? '').padEnd(width).slice(0, width);
const riskLabel = { high: 'HIGH', medium: 'MED', low: 'LOW', ok: 'OK', types: 'TYPE', unknown: '??' };

console.log(`\n技术栈雷达 · ${root}`);
console.log(`检查时间 ${report.checkedAt}  组件 ${report.summary.total} 个  平均风险分 ${report.summary.averageScore}\n`);
console.log(pad('等级', 6) + pad('分数', 5) + pad('组件', 34) + pad('当前', 14) + pad('最新', 14) + '差距');
console.log('-'.repeat(96));
for (const c of report.components) {
  console.log(
    pad(riskLabel[c.risk] || c.risk, 6) +
    pad(c.score, 5) +
    pad(c.name, 34) +
    pad(c.installed || '未解析', 14) +
    pad(c.latest || '未知', 14) +
    (c.gap ? c.gap.label : '—'),
  );
}
if (report.errors.length) {
  console.log('\n读取告警：');
  for (const line of report.errors) console.log('  · ' + line);
}
