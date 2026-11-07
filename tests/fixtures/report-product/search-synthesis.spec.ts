import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { type ElectronApplication, _electron as electron } from '@playwright/test';
import { createKernelClient } from '../../../packages/client/dist/index.js';
import { decodeReportHeader } from '../../../packages/editor/dist/node.js';
import type {
  ResourceDescriptor,
  ResourceEvidence,
} from '../../../packages/protocol/dist/resources.js';
import { closeDesktop } from '../../desktop-fixture.js';
import { runningKernel } from '../../kernel-fixture.js';
import { startModelKernel } from '../../model-kernel.js';
import { createModelServer, type ModelServer } from '../../model-server.js';
import { createSession, expect, test } from '../../ui/fixture.js';
import { rendererUrl } from '../../ui/renderer-url.js';
import { observeUiRpc } from '../../ui/ui-rpc-observer.js';
import { requestedToolNames } from '../research-workflow-model.js';
import { modelToolResult } from '../search-synthesis-model.js';

const blocks = (body: Record<string, unknown>) =>
  (body.messages as Array<{ content?: unknown }>).flatMap((message) =>
    Array.isArray(message.content) ? message.content : [],
  );

test.use({ actionTimeout: 15000 });

function explicitMaterials(user: string): ResourceEvidence[] {
  return [...user.matchAll(/材料引用：(\{[^\n]+?\})；版本：([^\s\n]+)/g)].map((match) => ({
    ref: JSON.parse(match[1]!),
    basis: match[2]!,
  }));
}

test('fulltext sources enter reviewed synthesis and a new session continues from stored results', async ({
  page,
  uiHost,
}, info) => {
  test.setTimeout(400000);
  const directory = process.env.SCHOOLOOM_UI_DATA_DIR!;
  const root = info.outputPath('project');
  await mkdir(info.outputDir, { recursive: true });
  const marker = `综合发现-${randomUUID().slice(0, 8)}`;
  let projectId = '';
  let round = 0;
  let model: ModelServer;
  const prior: ResourceEvidence[] = [];
  const priorText: string[] = [];
  const sourceBodies: Array<{ resource: ResourceEvidence; sample: string; condition: string }> = [];
  model = await createModelServer({
    respond: ({ calls, user }) => {
      const body = model.requests.at(-1)!;
      if (!requestedToolNames(model).has('submit_literature_synthesis')) {
        const continuation = user.includes('新会话继续');
        if (
          continuation &&
          calls.filter((name) => name === 'describe_program_material').length < 2
        ) {
          const index = calls.filter((name) => name === 'describe_program_material').length;
          if (index === 1) {
            const d = modelToolResult(body, 'describe_program_material') as ResourceDescriptor;
            prior[0] = { ref: d.ref, basis: d.basis };
          }
          return {
            tool: {
              name: 'describe_program_material',
              input: {
                locator: {
                  source: 'project',
                  projectId,
                  path: index === 0 ? 'report.md' : 'process.md',
                },
              },
            },
          };
        }
        if (continuation && calls.filter((name) => name === 'read_context_resource').length < 2) {
          const d = modelToolResult(body, 'describe_program_material') as ResourceDescriptor;
          prior[1] = { ref: d.ref, basis: d.basis };
          const index = calls.filter((name) => name === 'read_context_resource').length;
          if (index === 1)
            priorText[0] = (
              modelToolResult(body, 'read_context_resource') as { data: string }
            ).data;
          return {
            tool: {
              name: 'read_context_resource',
              input: { ...prior[index]!, encoding: 'utf8', limit: 2048 },
            },
          };
        }
        if (continuation)
          priorText[1] = (modelToolResult(body, 'read_context_resource') as { data: string }).data;
        if (!calls.includes('discover_research_workflows'))
          return { tool: { name: 'discover_research_workflows', input: {} } };
        if (!calls.includes('load_research_workflow'))
          return {
            tool: {
              name: 'load_research_workflow',
              input: { graphId: 'scholoom.project-literature-synthesis', version: '2' },
            },
          };
        if (calls.includes('start_research_workflow'))
          return { text: '已交接研究，等待核查实际证据。' };
        const materials = explicitMaterials(user);
        assert(materials.length > 0, 'Workflow must consume explicit items delivered to the model');
        return {
          tool: {
            name: 'start_research_workflow',
            input: {
              graphId: 'scholoom.project-literature-synthesis',
              version: '2',
              materials,
              config: {
                question: continuation
                  ? '新增样本C=100条件乙，不可并入原差值25；保存影响。'
                  : '比较条件甲的42与17，排除条件乙的999，说明各n=1。',
                reportTarget: {
                  kind: 'create',
                  path: continuation ? 'continued-report.md' : 'report.md',
                },
                processTarget: {
                  kind: 'create',
                  path: continuation ? 'continued-process.md' : 'process.md',
                },
                requireIndependentReview: false,
                ...(continuation
                  ? { prior, constraints: `当前会话实际重读的旧成果：${priorText.join('\n')}` }
                  : {}),
              },
              text: continuation
                ? '新会话已重读持久报告与过程，保留差值25及限制，对新增不同条件材料重新审核。'
                : '请按显式所选原材料综合，先审核证据。',
            },
          },
        };
      }
      const system = (body.system as Array<{ text?: string }>)
        .map((block) => block.text ?? '')
        .join('\n');
      const sources = JSON.parse(/当前有效来源：([^\n]+)/.exec(system)![1]!) as ResourceEvidence[];
      const previous = blocks(body);
      const results = new Set(
        previous.filter((block) => block.type === 'tool_result').map((block) => block.tool_use_id),
      );
      const reads = previous.filter((block) => block.type === 'tool_use' && results.has(block.id));
      for (const source of sources) {
        const same = (input: Record<string, unknown>) =>
          JSON.stringify(input.ref) === JSON.stringify(source.ref) && input.basis === source.basis;
        if (source.ref.source === 'library') {
          const sections = reads.filter(
            (block) =>
              block.name === 'read_context_document' &&
              same(block.input) &&
              block.input.request.method === 'readDocumentSection',
          );
          if (sections.length) continue;
          const infos = reads.filter(
            (block) =>
              block.name === 'read_context_document' &&
              same(block.input) &&
              block.input.request.method === 'documentInfo',
          );
          if (!infos.length)
            return {
              tool: {
                name: 'read_context_document',
                input: { ...source, request: { method: 'documentInfo', input: {} } },
              },
            };
          const data = modelToolResult(body, 'read_context_document') as {
            sections: Array<{ id: string }>;
          };
          assert(data.sections[0]);
          return {
            tool: {
              name: 'read_context_document',
              input: {
                ...source,
                request: {
                  method: 'readDocumentSection',
                  input: { sectionId: data.sections[0].id, offset: 0, limit: 4096, textOnly: true },
                },
              },
            },
          };
        }
        if (!reads.some((block) => block.name === 'read_context_resource' && same(block.input)))
          return {
            tool: {
              name: 'read_context_resource',
              input: { ...source, encoding: 'utf8', limit: 4096 },
            },
          };
      }
      const phase = /当前职责：(acquire|synthesize|review)/.exec(system)?.[1];
      const continuation = round === 1;
      for (const source of sources) {
        const call = reads.find(
          (block) =>
            ['read_context_resource', 'read_context_document'].includes(block.name) &&
            isDeepStrictEqual(block.input.ref, source.ref) &&
            block.input.basis === source.basis &&
            (block.name === 'read_context_resource' ||
              block.input.request.method === 'readDocumentSection'),
        );
        assert(call, 'Every synthetic conclusion requires its actual body read');
        const reply = previous.find(
          (block) => block.type === 'tool_result' && block.tool_use_id === call.id,
        );
        assert(reply);
        const text =
          typeof reply.content === 'string'
            ? reply.content
            : reply.content.find((part: { type: string }) => part.type === 'text')?.text;
        assert.equal(typeof text, 'string');
        const receipt = JSON.parse(text) as { data?: string; text?: string };
        const content = call.name === 'read_context_resource' ? receipt.data : receipt.text;
        assert(typeof content === 'string');
        const expected = sourceBodies.find((item) => isDeepStrictEqual(item.resource, source));
        assert(expected, 'Read must belong to a known synthetic source');
        for (const fragment of [marker, expected.sample, expected.condition])
          assert(
            content.includes(fragment),
            'Actual body must contain its own sample and condition',
          );
      }
      const conclusion = continuation
        ? '保留42与17相差25、各n=1不能推广。新增样本C=100来自条件乙，不能合并比较；下一步按条件分组独立复验。'
        : '条件甲样本42与17相差25，各n=1不能推广；排除不同条件的样本，下一步独立复验。';
      return {
        tool: {
          name: 'submit_literature_synthesis',
          input: {
            process:
              phase === 'acquire'
                ? '已按原引用实际读取材料，保存范围与纳入理由；各n=1。'
                : conclusion,
            ...(phase === 'synthesize' ? { report: `# 研究比较\n${conclusion}` } : {}),
            next:
              phase === 'acquire' ? 'synthesize' : phase === 'synthesize' ? 'review' : 'deliver',
          },
        },
      };
    },
  });
  let stop: (() => Promise<void>) | undefined;
  let desktop: ElectronApplication | undefined;
  let ui = page;
  let uiRpc: ReturnType<typeof observeUiRpc> | undefined;
  let client: ReturnType<typeof createKernelClient> | undefined;
  let primary: unknown;
  const cleanupErrors: string[] = [];
  const evidence: Record<string, unknown> = {
    host: uiHost,
    model: 'controlled loopback HTTP',
    report: 'installed service and real ReportView',
  };
  try {
    stop = await startModelKernel(directory, model.url);
    if (uiHost === 'electron') {
      desktop = await electron.launch({
        args: [
          `--user-data-dir=${info.outputPath('electron-profile')}`,
          fileURLToPath(new URL('../../../apps/desktop', import.meta.url)),
        ],
        env: {
          ...process.env,
          ELECTRON_RENDERER_URL: rendererUrl,
          SCHOOLOOM_DATA_DIR: directory,
          SCHOOLOOM_NODE_EXECUTABLE: process.execPath,
        },
      });
      ui = await desktop.firstWindow();
      await ui.waitForLoadState('domcontentloaded');
    }
    uiRpc = observeUiRpc(ui);
    const reportEvents: unknown[] = [];
    evidence.reportEvents = reportEvents;
    ui.on('websocket', (socket) => {
      const pending = new Map<
        string | number,
        { method: string; command?: string; bytes: number }
      >();
      socket.on('framesent', ({ payload }) => {
        const value = JSON.parse(payload.toString());
        if (
          typeof value.method === 'string' &&
          /^resources\.report(Open|Get|Exchange|Stop)$/.test(value.method) &&
          pending.size < 32
        )
          pending.set(value.id, {
            method: value.method,
            command: value.params?.command?.type,
            bytes: Buffer.byteLength(payload),
          });
      });
      socket.on('framereceived', ({ payload }) => {
        const value = JSON.parse(payload.toString());
        const request = pending.get(value.id);
        if (!request) return;
        pending.delete(value.id);
        if (request.method === 'resources.reportGet' && !value.error) return;
        if (request.method === 'resources.reportExchange' && !request.command && !value.error)
          return;
        if (reportEvents.length === 64) reportEvents.shift();
        reportEvents.push({
          ...request,
          status: value.result?.status,
          error: value.error?.data,
          packetTypes: value.result?.packets?.map((packet: { type: string }) => packet.type),
        });
      });
    });
    client = createKernelClient(await runningKernel(directory));
    await client.connect();
    let kernel = client;
    await kernel.call('provider.configure', { apiKey: 'synthetic-search-synthesis' });
    const project = await kernel.call('project.create', { path: root, trust: 'trusted' });
    projectId = project.id;
    await kernel.call('library.grant', { read: true, write: true, send: true, autoBackup: false });
    const libraryId = (await kernel.call('library.status', {})).id;
    const a = await kernel.call('library.createNote', {
      libraryId,
      noteId: randomUUID(),
      title: `${marker}-A`,
      content: `${marker} 样本A=42，条件甲，n=1。`,
    });
    const excluded = await kernel.call('library.createNote', {
      libraryId,
      noteId: randomUUID(),
      title: `${marker}-排除`,
      content: `${marker} 排除样本=999，条件乙，n=1。`,
    });
    const html = info.outputPath(`${marker}-B.html`);
    await writeFile(html, `<p>${marker} 样本B=17，条件甲，n=1。</p>`);
    const batch = await kernel.call('library.importFiles', {
      batchId: randomUUID(),
      paths: [html],
      storage: 'managed',
      purpose: '正文',
      version: 'published',
      origin: 'search-synthesis-product',
    });
    await expect
      .poll(async () => (await kernel.call('library.batch', { batchId: batch.id })).batch.state)
      .toBe('completed');
    const attachmentId = (await kernel.call('library.batch', { batchId: batch.id })).entries[0]
      ?.attachmentId;
    assert(attachmentId);
    const attachment = await kernel.call('library.attachment', { attachmentId });
    const aEvidence: ResourceEvidence = {
      ref: { source: 'note', libraryId, noteId: a.note.id },
      basis: a.basis,
    };
    const bEvidence: ResourceEvidence = {
      ref: { source: 'library', attachmentId, materialVersionId: attachment.materialVersionId },
      basis: attachment.materialVersionId,
    };
    const expectedFirst = [aEvidence, bEvidence];
    sourceBodies.push(
      { resource: aEvidence, sample: 'A=42', condition: '条件甲' },
      { resource: bEvidence, sample: 'B=17', condition: '条件甲' },
      {
        resource: {
          ref: { source: 'note', libraryId, noteId: excluded.note.id },
          basis: excluded.basis,
        },
        sample: '=999',
        condition: '条件乙',
      },
    );
    const prepare = async () => {
      const requestId = randomUUID();
      await kernel.call('library.prepareFulltext', {
        libraryId,
        requestId,
        mode: 'refresh',
        kinds: ['note', 'attachment'],
      });
      await expect
        .poll(
          async () =>
            (await kernel.call('library.fulltextJob', { libraryId, requestId })).job.state,
          { timeout: 30000 },
        )
        .toBe('completed');
    };
    await prepare();
    await ui.goto(rendererUrl);
    await createSession(ui, { projectId });
    const currentScope = async () => {
      const sessionId = await ui
        .getByRole('button', { name: /^打开会话 /, pressed: true })
        .evaluate((button) => button.closest('li')?.getAttribute('data-session-id'));
      assert(sessionId);
      return { projectId, sessionId };
    };
    const composer = ui.getByRole('textbox', { name: '研究指令', exact: true });
    const library = ui.getByRole('region', { name: '文献库', exact: true });
    const openResults = async (text: string) => {
      await ui.getByRole('button', { name: '文献库', exact: true }).click();
      await library.getByRole('button', { name: '正文查找', exact: true }).click();
      const panel = library.getByRole('region', { name: '正文搜索', exact: true });
      await panel.getByRole('searchbox', { name: '正文片段', exact: true }).fill(text);
      await panel.getByRole('button', { name: '查找正文', exact: true }).click();
      return panel.getByRole('region', { name: '正文查找结果', exact: true });
    };
    const results = await openResults(marker);
    await expect(results.getByRole('button', { name: /^附加(笔记|附件) / })).toHaveCount(3);
    for (let index = 0; index < 3; index++)
      await results
        .getByRole('button', { name: /^附加(笔记|附件) / })
        .first()
        .click();
    await composer.fill('请比较所附材料，先让我审核证据，保存报告与研究过程。');
    const firstScope = await currentScope();
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    const waitState = async (scope: typeof firstScope, state: string) => {
      await expect
        .poll(
          async () => {
            const run = (await kernel.call('workbench.snapshot', scope)).run;
            if (run?.state === 'failed') throw new Error(JSON.stringify(run));
            return run?.state;
          },
          { timeout: state === 'completed' ? 120000 : 60000 },
        )
        .toBe(state);
      return (await kernel.call('workbench.snapshot', scope)).run!;
    };
    const review = async (scope: typeof firstScope, exclude: boolean) => {
      const waiting = await waitState(scope, 'waiting');
      assert(waiting.graphProgress?.kind === 'graph.waiting');
      expect(waiting.graphProgress.wait.nodeKey).toBe('evidence-review-wait');
      expect(waiting.graph?.libraryId).toBe(libraryId);
      const expand = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
      if (await expand.count()) await expand.click();
      await ui
        .getByRole('button', { name: '打开当前成果 evidence-review.html', exact: true })
        .click();
      const frame = ui.frameLocator('iframe[title="交互报告"]');
      await expect(frame.getByRole('heading', { name: '审核综合证据', exact: true })).toBeVisible({
        timeout: 35000,
      });
      if (exclude) {
        const item = frame.locator('section').filter({ hasText: '排除样本=999' });
        await item.getByRole('checkbox').uncheck();
        await frame
          .getByRole('textbox', { name: '审核说明', exact: true })
          .fill('只比较条件甲，排除不同条件样本。');
        await expect(frame.getByRole('status')).toContainText('已填写');
        await frame
          .getByRole('heading', { name: '审核综合证据', exact: true })
          .scrollIntoViewIfNeeded();
        await ui.screenshot({ path: info.outputPath('search-synthesis-review-light.png') });
        for (
          let i = 0;
          i < 3 && (await ui.locator('html').getAttribute('data-theme')) !== 'dark';
          i++
        )
          await ui.getByRole('button', { name: '切换主题', exact: true }).click();
        await expect(ui.locator('html')).toHaveAttribute('data-theme', 'dark');
        await ui.screenshot({ path: info.outputPath('search-synthesis-review-dark.png') });
        await ui.setViewportSize({ width: 960, height: 700 });
        const note = frame.getByRole('textbox', { name: '审核说明', exact: true });
        await note.scrollIntoViewIfNeeded();
        await expect(note).toBeInViewport();
        await ui.screenshot({ path: info.outputPath('search-synthesis-review-narrow.png') });
        await ui.setViewportSize({ width: 1280, height: 720 });
        await ui.getByRole('button', { name: '关闭 evidence-review.html', exact: true }).click();
        const requests = model.requests.length;
        client?.dispose();
        client = undefined;
        await stop!();
        stop = undefined;
        stop = await startModelKernel(directory, model.url);
        client = createKernelClient(await runningKernel(directory));
        await client.connect();
        kernel = client;
        await ui.reload();
        await expect(ui.getByRole('status', { name: '连接状态' })).toContainText('已连接');
        expect((await client.call('workbench.snapshot', scope)).run?.id).toBe(waiting.id);
        expect(model.requests).toHaveLength(requests);
        const reopen = ui.getByRole('button', { name: '展开 Agent 会话', exact: true });
        if (await reopen.count()) await reopen.click();
        await ui
          .getByRole('button', { name: '打开当前成果 evidence-review.html', exact: true })
          .click();
        await expect(frame.getByRole('heading', { name: '审核综合证据', exact: true })).toBeVisible(
          { timeout: 35000 },
        );
        await expect(
          frame.locator('section').filter({ hasText: '排除样本=999' }).getByRole('checkbox'),
        ).not.toBeChecked();
      }
      const selectedIds = await frame
        .getByRole('checkbox')
        .evaluateAll((inputs) =>
          inputs.filter((input) => (input as HTMLInputElement).checked).map((input) => input.id),
        );
      await frame.getByRole('button', { name: '保存选择并附加', exact: true }).click();
      await expect(ui.getByRole('region', { name: '附加上下文', exact: true })).toContainText(
        `${selectedIds.length + 1} 个附加项`,
      );
      await composer.fill('请保存审核选择并继续综合。');
      await ui.getByRole('button', { name: '发送指令', exact: true }).click();
      const completed = await waitState(scope, 'completed');
      const confirmation = (await kernel.call('workbench.snapshot', scope)).messages
        .filter((message) => message.role === 'user' && !message.origin)
        .at(-1);
      const objects = confirmation?.contextItems
        ?.filter((item) => item.kind === 'object')
        .map((item) => item.objectId);
      expect(objects).toEqual(expect.arrayContaining(['confirm-selection', ...selectedIds]));
      expect(objects).toHaveLength(selectedIds.length + 1);
      expect(completed.id).toBe(waiting.id);
      expect(
        completed.graphProgress?.evidence.roleResults?.map((item) => item.role).sort(),
      ).toEqual(['evidence-review', 'evidence-selection', 'process', 'report']);
      const calls = await kernel.call('research.graphCalls', scope);
      expect(calls.calls[0]?.executions[0]?.check.delivery).toBe('usable');
      return completed;
    };
    const first = await review(firstScope, true);
    const initial = await readFile(join(root, 'report.md'), 'utf8');
    const initialProcess = await readFile(join(root, 'process.md'), 'utf8');
    const expectedPrior = ['report', 'process'].map((role) => {
      const saved = first.graphProgress?.evidence.roleResults?.find((item) => item.role === role);
      assert(saved);
      const { ref, basis } = saved.result.resource;
      return { ref, basis };
    });
    expect(initial).toContain('相差25');
    expect(initial).not.toContain('999');
    const sent = (await kernel.call('workbench.snapshot', firstScope)).messages.find(
      (message) => message.role === 'user' && !message.origin,
    )!;
    expect(sent.contextItems).toHaveLength(3);
    expect(
      first.graphProgress?.evidence.contentReads?.some(
        (item) => item.resource.ref.source === 'note',
      ),
    ).toBe(true);
    expect(
      first.graphProgress?.evidence.contentReads?.some(
        (item) => item.content.kind === 'document-section',
      ),
    ).toBe(true);
    const selection = first.graphProgress!.evidence.roleResults!.find(
      (item) => item.role === 'evidence-selection',
    )!.result.resource;
    const content = await kernel.call('resources.read', {
      ref: selection.ref,
      basis: selection.basis,
      encoding: 'utf8',
      limit: 262144,
    });
    expect(decodeReportHeader(content.data).sources).toEqual(expect.arrayContaining(expectedFirst));
    expect(decodeReportHeader(content.data).sources).toHaveLength(expectedFirst.length);
    expect(first.graphProgress?.evidence.inputs).toEqual(expect.arrayContaining(expectedFirst));
    expect(first.graphProgress?.evidence.inputs).toHaveLength(expectedFirst.length);
    for (const source of expectedFirst)
      expect(
        first.graphProgress?.evidence.contentReads?.some(
          (item) =>
            isDeepStrictEqual(item.resource.ref, source.ref) &&
            item.resource.basis === source.basis &&
            ['text', 'document-section'].includes(item.content.kind),
        ),
      ).toBe(true);
    round = 1;
    const added = await kernel.call('library.createNote', {
      libraryId,
      noteId: randomUUID(),
      title: `${marker}-C`,
      content: `${marker} 新增样本C=100，条件乙，n=1。`,
    });
    const cEvidence: ResourceEvidence = {
      ref: { source: 'note', libraryId, noteId: added.note.id },
      basis: added.basis,
    };
    sourceBodies.push({ resource: cEvidence, sample: 'C=100', condition: '条件乙' });
    await prepare();
    await createSession(ui, { projectId });
    const secondScope = await currentScope();
    const again = await openResults(marker);
    const c = again.locator('li').filter({ hasText: '新增样本C=100' }).last();
    await c.getByRole('button', { name: /^附加(笔记|附件) / }).click();
    await composer.fill(
      '新会话继续：读取report.md与process.md，核查新增样本的影响，保留旧成果并另存后续报告和过程。',
    );
    await ui.getByRole('button', { name: '发送指令', exact: true }).click();
    const second = await review(secondScope, false);
    expect(second.graphProgress?.evidence.inputs).toEqual([cEvidence]);
    expect(
      second.graphProgress?.evidence.contentReads?.some(
        (item) =>
          isDeepStrictEqual(item.resource.ref, cEvidence.ref) &&
          item.resource.basis === cEvidence.basis &&
          item.content.kind === 'text' &&
          item.content.length > 0,
      ),
    ).toBe(true);
    expect(await readFile(join(root, 'report.md'), 'utf8')).toBe(initial);
    expect(await readFile(join(root, 'process.md'), 'utf8')).toBe(initialProcess);
    expect(prior).toEqual(expectedPrior);
    expect(await readFile(join(root, 'continued-report.md'), 'utf8')).toContain('C=100');
    expect(await readFile(join(root, 'continued-process.md'), 'utf8')).toContain('不能合并');
    expect(priorText[0]).toContain('相差25');
    expect(priorText[1]).toContain('n=1');
    Object.assign(evidence, {
      firstScope,
      secondScope,
      first,
      second,
      sent,
      note: a.note.id,
      excluded: excluded.note.id,
      prior,
      modelRequests: model.requests.length,
    });
  } catch (error) {
    primary = error;
    evidence.failure = String(error);
  } finally {
    try {
      for (const name of ['evidence-review.html', 'evidence-selection.html']) {
        const close = ui.getByRole('button', { name: `关闭 ${name}`, exact: true });
        for (let remaining = await close.count(); remaining > 0; remaining--)
          await close.first().click();
      }
      await uiRpc?.save(info);
    } catch (error) {
      cleanupErrors.push(String(error));
    }
    if (desktop) await closeDesktop(desktop).catch((error) => cleanupErrors.push(String(error)));
    client?.dispose();
    try {
      await stop?.();
    } catch (error) {
      cleanupErrors.push(String(error));
    }
    await model.close();
    await writeFile(
      info.outputPath('search-synthesis-evidence.json'),
      JSON.stringify({ ...evidence, modelRequests: model.requests.length, cleanupErrors }, null, 2),
      { mode: 0o600 },
    );
  }
  if (primary) throw primary;
  if (cleanupErrors.length) throw new Error(cleanupErrors.join('\n'));
});
