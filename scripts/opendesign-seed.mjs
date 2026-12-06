import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { KernelApplication } from '../apps/kernel/dist/application.js';
import { inspectKernel } from '../apps/kernel/dist/lifecycle.js';
import { createModelServer } from '../tests/model-server.ts';

const root = join(process.env.LOCALAPPDATA, 'Scholoom', 'OpenDesignPreview');
const profile = join(root, 'runtime');
const assets = resolve(process.argv[2] ?? '.');
const papers = JSON.parse(await readFile(join(assets, 'preview-library.json'), 'utf8'));
assert.equal((await inspectKernel(profile)).state, 'stopped', '请先关闭隔离工作台');
const scenarios = [
  {
    name: '连续梁桥荷载响应', task: '核对测点与位移单位',
    data: '工况,测点,位移(mm)\n静载一级,M1,2.1\n静载二级,M1,4.3\n卸载,M1,0.2\n',
    turns: [
      ['荷载工况与分析提纲', '怎样组织静载分析？', '按加载、持载、卸载分段，用同一测点的零点统一位移基准。', '如何呈现卸载结果？', '把残余位移单列，并在图注中注明零点采集时刻。'],
      ['跨中观测数据复核', '这组示例数据有哪些明显变化？', 'M1 从 2.1 mm 增至 4.3 mm，卸载后读数为 0.2 mm。', '还需要哪些原始记录？', '需要加载前读数和仪器分辨率，才能判断 0.2 mm 是否超过测量误差。'],
    ],
  },
  {
    name: '路面疲劳试验', task: '复核应变幅和试验温度',
    data: '试件,应变幅(με),寿命(次),温度(°C)\nA1,200,126000,15\nB1,300,54000,15\n',
    turns: [
      ['疲劳试验方案', '应当如何安排试件分组？', '保持温度和频率一致，按应变幅分组，每组设置重复试件。', '哪些条件需要提前记录？', '记录空隙率、温度、加载频率，以及用来判定失效的刚度阈值。'],
      ['循环荷载数据复核', '比较表中的两组示例。', '同为 15 °C，200 με 试件的寿命是 126000 次，300 με 试件为 54000 次。', '这足以拟合寿命曲线吗？', '每组只有一个试件，应先补充重复试验，再估计离散性。'],
    ],
  },
];
async function until(read, ready) {
  const end = Date.now() + 90000;
  do {
    const result = await read();
    if (ready(result)) return result;
    await delay(300);
  } while (Date.now() < end);
  throw Error('隔离数据操作超时');
}
async function keepExisting(work) {
  try { await work; } catch (error) { if (error.code !== 'EEXIST') throw error; }
}
let reply;
const model = await createModelServer({ respond: () => ({ text: reply }) });
const app = new KernelApplication(profile, { modelEndpoint: model.url, environment: { MINIMAX_CN_API_KEY: 'synthetic' } });
try {
  await app.initialize();
  await app.call('library.grant', { read: true, write: true, send: false, autoBackup: false });
  for (const [i, scene] of scenarios.entries()) {
    const paper = papers[i];
    const path = join(root, 'projects', scene.name);
    await mkdir(path, { recursive: true });
    const { id: projectId } = await app.call('project.open', { path });
    await app.call('project.grant', { projectId, trust: 'trusted', autoBackup: false });
    const pdf = paper.title + '.pdf';
    await keepExisting(copyFile(join(assets, paper.pdf), join(path, pdf), constants.COPYFILE_EXCL));
    await keepExisting(writeFile(join(path, '观测数据.csv'), scene.data, { flag: 'wx' }));
    await keepExisting(writeFile(join(path, '研究笔记.md'), '# ' + scene.name + '\n\n## 待核查\n\n' + scene.task + '\n\n## 阅读材料\n\n' + paper.title + '\n\nhttps://doi.org/' + paper.doi + '\n\n数据表为教学示例。\n', { flag: 'wx' }));
    const batchId = 'ac72e063-1521-4d33-9360-00000000000' + i;
    const batch = await app.call('library.importProjectFiles', { projectId, batchId, projectPaths: [pdf], purpose: 'evidence', version: 'published', origin: 'OpenDesign' });
    const imported = await until(() => app.call('library.batch', { batchId: batch.id }), x => x.batch.state === 'completed' || x.batch.state === 'failed');
    assert(imported.entries[0]?.attachmentId, JSON.stringify(imported.entries));
    const attachment = (await app.call('library.attachments', { sourceId: imported.entries[0].sourceId })).attachments[0];
    const material = { attachmentId: attachment.id, materialVersionId: attachment.materialVersionId };
    const info = await app.call('library.pdfInfo', material);
    assert(info.pageCount > 1);
    assert((await app.call('library.readPdfPage', { ...material, pageIndex: 1 })).text.length > 0);
    const taskId = 'ae44e063-1521-4d33-9360-00000000000' + i;
    const tasks = await app.call('tasks.list', { projectId });
    if (!tasks.tasks.some(t => t.title === scene.task || t.id === taskId)) {
      const meta = { kind: 'research-task', formatVersion: 1, id: taskId, title: scene.task, status: 'active' };
      const task = await app.call('tasks.create', { projectId, path: 'tasks/' + taskId + '.task.md', operationId: taskId, content: '---\n' + JSON.stringify(meta) + '\n---\n\n对照观测数据与研究笔记，记录差异。\n' });
      assert.equal(task.state, 'complete');
    }
    for (const [title, ...turns] of scene.turns) {
      const named = title + ' · 受控模型';
      const existing = (await app.call('session.list', { projectId, query: named })).sessions.find(s => s.title === named);
      const session = existing ?? await app.call('session.create', { projectId, title: named });
      const scope = { projectId, sessionId: session.id };
      for (let n = 0; n < turns.length; n += 2) {
        const previous = await app.snapshot(scope);
        if (previous.messages.some(m => m.text === turns[n + 1])) continue;
        reply = turns[n + 1];
        const sent = await app.call('session.send', { ...scope, instructionId: crypto.randomUUID(), text: turns[n], materials: [] });
        const result = await until(() => app.snapshot(scope), x =>
          x.messages.some(m => m.role === 'assistant' && m.text === reply) ||
          (x.run?.id === sent.runId && ['failed','interrupted','cancelled'].includes(x.run.state)));
        assert(result.messages.some(m => m.role === 'assistant' && m.text === reply), result.run?.error);
      }
      console.log(scene.name, named, (await app.snapshot(scope)).messages.length, '条记录');
    }
    console.log(scene.name, info.pageCount, '页 PDF，第二页可读取');
  }
} finally {
  await app.close();
  await model.close();
}
