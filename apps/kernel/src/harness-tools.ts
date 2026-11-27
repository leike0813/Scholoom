import type { HarnessTool, HarnessToolScope } from '@scholoom/harness/node';
import { failure } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import { workbenchContextInternalOperations } from '@scholoom/protocol/harness';
import {
  isLibraryToolCall,
  libraryOperations,
  libraryToolMethods,
} from '@scholoom/protocol/library';
import type { ProgramToolsPort } from '@scholoom/protocol/programs';
import {
  type ProjectTargetReadInputs,
  projectTargetReadOperations,
} from '@scholoom/protocol/projects';
import {
  type ResearchGraphStart,
  type ResearchRequest,
  type ResearchToolsPort,
  researchGraphStartSchema,
  researchOperations,
  researchRequestSchema,
} from '@scholoom/protocol/research';
import { type ResourceInputs, resourceOperations } from '@scholoom/protocol/resources';
import { z } from 'zod';
import { createFileChangeTools } from './file-change-tools.js';
import type { ManualApplication } from './manual.js';
import { programTools } from './program-tools.js';
import { createTaskTools } from './task-tools.js';
import { zoteroTools } from './zotero-tools.js';

export const researchSystemPrompt =
  '你是 Scholoom 科研助手。使用中文与用户工作。用户通过自然语言表达研究目标，不需要理解内部图、版本、JSON或调用身份。科研工作先用discover_research_workflows和load_research_workflow发现适用的预设流程，结合当前对话、项目材料及已有成果组织输入；缺少研究范围等业务条件时用自然语言询问。适用流程用start_research_workflow交接，交接成功后简短说明已安排并结束本轮，宿主将执行预设流程；不得让用户填写内部配置，也不绕过必要复核或替代流程另写完整结果。项目正文以实际文件为准，附加材料只是引用，先读取。形成可承接的分析、理由、成果及下一步时保存为普通 Markdown 文件；在没有项目文件权限时只对话。仅使用授权工具。修改已有文件先读取，遇到冲突重读再修改。write_file 仅用于新建，edit_file 修改已有内容。不得声称未保存成果已交付。不要依赖旧 transcript 才能续做，可发现并读取项目已有成果。用户取消后不继续。';

type ResearchToolPorts = Pick<
  ManualApplication,
  | 'libraryTools'
  | 'zoteroTools'
  | 'projectTasks'
  | 'projectTargetRead'
  | 'harnessProject'
  | 'executionResources'
> & {
  researchTools(context: CallContext): ResearchToolsPort;
  harnessProgramTools(context: CallContext): ProgramToolsPort;
};

export function researchSessionTools(
  app: ResearchToolPorts,
  scope: HarnessToolScope,
): HarnessTool[] {
  const { context: fileContext, queueGraph } = scope;
  const { projectId, sessionId, signal } = fileContext;
  const research = app.researchTools(fileContext);
  const library = app.libraryTools(fileContext);
  const fail = (error: unknown) => {
    const info = failure(error);
    scope.fail(info);
    return JSON.stringify({ error: info });
  };
  return [
    ...(queueGraph
      ? [
          {
            name: 'discover_research_workflows',
            description:
              '发现当前已预设的科研流程及用途、输入和交付要求。流程由应用维护；你根据用户研究目标选择，不要求用户选择内部图或版本。',
            schema: researchOperations['research.graphs'].params,
            func: async (input: Record<string, unknown>) =>
              JSON.stringify(await research['research.graphs'](input)),
          },
          {
            name: 'load_research_workflow',
            description:
              '读取预设科研流程的输入、产物与检查约定。内部配置由你根据对话和项目材料组织，缺少业务决定时询问用户。',
            schema: researchOperations['research.graph'].params,
            func: async (input: { graphId: string; version: string }) =>
              JSON.stringify(await research['research.graph'](input)),
          },
          {
            name: 'read_research_workflow_calls',
            description:
              '核查当前会话已经安排的科研工作、执行与实际成果。结果未知时先读取原记录；查询不自动重放。',
            schema: z.object({
              invocationId: z.string().optional(),
              offset: z.number().int().min(0).default(0),
            }),
            func: async (input: { invocationId?: string; offset: number }) =>
              JSON.stringify(
                await research['research.graphCalls']({
                  projectId,
                  sessionId,
                  ...input,
                }),
              ),
          },
          {
            name: 'accept_library_analysis',
            description:
              '仅在用户明确要求保存到文献库时，核验已完成的原分析并接纳。当前会话可采用同项目另一会话的原图；libraryId只是目标，缺少原库或成果证明会拒绝。复用稳定requestId和analysisId；结果未知时按原选择再次查询，不更换身份或重跑模型。purpose是采用用途，不表示原分析已围绕该问题执行。',
            schema: {
              ...researchOperations['research.acceptAnalysis'].params,
              properties: Object.fromEntries(
                Object.entries(
                  researchOperations['research.acceptAnalysis'].params.properties,
                ).filter(([key]) => key !== 'projectId' && key !== 'sessionId'),
              ),
              required: researchOperations['research.acceptAnalysis'].params.required.filter(
                (key) => key !== 'projectId' && key !== 'sessionId',
              ),
            },
            func: async (
              input: Omit<
                import('@scholoom/protocol/research').ResearchInputs['research.acceptAnalysis'],
                'projectId' | 'sessionId'
              >,
            ) => {
              scope.check();
              return JSON.stringify(
                await research['research.acceptAnalysis']({
                  ...input,
                  projectId,
                  sessionId,
                }),
              );
            },
          },
          {
            name: 'start_research_workflow',
            description:
              '将用户要求的科研工作交给已发现的预设流程。先读取实际材料取得Evidence，按schema组织配置。交接返回queued后结束本轮，宿主确认当前执行退出后开始流程；queued不表示成果完成。结果未知先查询原调用，不能改身份重放。',
            schema: {
              type: 'object',
              properties: {
                graphId: researchGraphStartSchema.properties.graphId,
                version: researchGraphStartSchema.properties.version,
                config: researchGraphStartSchema.properties.config,
                materials: researchGraphStartSchema.properties.materials,
                text: researchGraphStartSchema.properties.text,
              },
              required: ['graphId', 'version', 'config', 'materials', 'text'],
              additionalProperties: false,
            } as const,
            func: async (
              request: Pick<
                ResearchGraphStart,
                'graphId' | 'version' | 'config' | 'materials' | 'text'
              >,
            ) => {
              try {
                return JSON.stringify(await queueGraph(request));
              } catch (error) {
                return fail(error);
              }
            },
          },
        ]
      : []),
    ...createFileChangeTools({
      port: app.harnessProject(fileContext),
      projectId,
      check: scope.checkFileHistory,
      onError: scope.fail,
    }),
    ...createTaskTools({
      port: app.projectTasks(fileContext),
      resources: {
        creation: (input) => app.executionResources(fileContext).creation(input),
      },
      projectId,
      check: () => scope.check(),
      onError: scope.fail,
    }),
    ...programTools(app.harnessProgramTools(fileContext)),
    ...zoteroTools(app.zoteroTools(fileContext), scope.rememberCatalog),
    {
      name: 'describe_program_material',
      description: '取得当前项目程序或输入文件的稳定资源引用及basis；材料发生变化后重新核查。',
      schema: resourceOperations['resources.describe'].params,
      func: async (input: ResourceInputs['resources.describe']) => {
        scope.check();
        const resources = app.executionResources(fileContext);
        if (!resources) throw new OperationError('unavailable', '资源读取端口不可用。');
        return JSON.stringify(await resources.describe(input.locator));
      },
    },
    {
      name: 'read_context_resource',
      description:
        '按明确资源引用及原 basis 重新读取项目、库或只读排版产物；每片有界，PDF及图片用base64取得实际字节。附加摘录不代表已读取。材料已变化时核查当前版本并询问用户，不猜测或替换引用。',
      schema: resourceOperations['resources.read'].params,
      func: async (input: ResourceInputs['resources.read']) => {
        try {
          scope.check();
          const resources = scope.contextResources();
          if (!resources?.port.read)
            throw new OperationError('unavailable', '执行资源读取端口不可用。');
          resources.check([{ ref: input.ref, basis: input.basis }]);
          const result = await resources.port.read(input);
          resources.check([{ ref: input.ref, basis: input.basis }]);
          scope.rememberContext([{ ref: input.ref, basis: input.basis }]);
          return JSON.stringify(result);
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'read_context_document',
      description:
        '按实际ref和basis解析PDF或文档。先用pdfInfo确认页，再readPdfPage读取指定页文字；产物引用不能换成源码。只读、有界，实际取用重新核对权限。',
      schema: resourceOperations['resources.document'].params,
      func: async (input: ResourceInputs['resources.document']) => {
        try {
          scope.check();
          const resources = scope.contextResources();
          if (!resources?.port.document)
            throw new OperationError('unavailable', '执行文档读取端口不可用。');
          const evidence = [{ ref: input.ref, basis: input.basis }];
          resources.check(evidence);
          const result = await resources.port.document(
            input,
            input.request.method,
            input.request.input,
          );
          resources.check(evidence);
          scope.rememberContext(evidence);
          return JSON.stringify(result);
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'read_workbench_context',
      description:
        '调用时查询本次推进的工作台当前选择。多来源返回 ambiguous 与当前 instructionIds；需明确选择其中的 instructionId，不能选择最近窗口。选择只是线索，材料需实际读取。',
      schema: workbenchContextInternalOperations['workbench.context.read'].params,
      func: async ({ instructionId }: { instructionId?: string }) => {
        try {
          scope.check();
          await scope.projectPort()['project.check']({
            projectId,
            access: 'send',
          });
          return JSON.stringify(await scope.readWorkbenchContext(instructionId));
        } catch (error) {
          return fail(error);
        }
      },
    },
    {
      name: 'read_work_domain',
      description:
        '读取宿主绑定的当前工作域。全局会话临时文件使用 /large_tool_results/，仅本会话可见；长期成果由所属项目或文献库保存。',
      schema: z.object({}),
      func: async () => {
        scope.check();
        return JSON.stringify(fileContext.workDomain);
      },
    },
    {
      name: 'read_target_project',
      description:
        '只读其他已登记且可信项目。先以 list 分页取得 fileId、basis，再 describe/readText/readBytes；每片必须带原 basis。不能创建身份、修改目标或访问私有资料；临时内容保存到本会话 /large_tool_results/。',
      schema: projectTargetReadOperations['project.readTarget'].params,
      func: async (input: ProjectTargetReadInputs['project.readTarget']) => {
        try {
          const result = await app.projectTargetRead(fileContext)['project.readTarget'](input);
          scope.rememberTarget(input.targetProjectId);
          return JSON.stringify(result);
        } catch (error) {
          return fail(error);
        }
      },
    },
    ...libraryToolMethods.map((method) => ({
      name: method.replace('.', '_'),
      description: `共同文献库 ${method}。saveCollection只创建集合；更正先collection读取revision，editCollection按原库和expectedRevision更名或移父，parentId:null回根、省略保持；结果未知只查collectionEditResult，notFound不能当作未提交或另起保存。searchFulltext在已准备的笔记／附件正文中按字面片段查询，definition为version:1/text/kinds及可选sourceIds，groups含可读引用、原文片段和coverage；覆盖只指已核版本，不表示本次全库原文件均可读。prepareFulltext以稳定requestId明确准备或重建，返回任务，未知只查fulltextJob，查询及重启不自动重放；fulltextStatus分页诊断，cancelFulltext只取消原任务且须等实际停止。ingest的json承载原格式文本，format可选csljson/bibtex/ris，显式格式中的id只作为正式键候选，按原batchId查询逐项结果，不重放未知批次。format按明确libraryId及selection的sourceId/revision输出已保存CSL；citation/bibliography必须提供用户所选本地CSL文本style及language，不联网取样式，warnings报告字段损失；RIS与BibTeX导出需要已有正式键，损失按warnings核对。search只查询题录字段及登记状态；definition支持有界all/any条件，后续页带原libraryRevision。保存搜索只保存定义，不保存命中集合；saveSearch/deleteSavedSearch复用原requestId，结果未知只查searchResult，不重新生成身份或重放。importProjectFiles只接受当前授权项目内相对路径，返回批次引用，用batch核查逐项结果。附件登记不等于可读；readAttachment按引用返回有界原字节base64，不表示已解析正文。EPUB/HTML用documentInfo分页章节、readDocumentSection分段正文（textOnly省略渲染节点）、searchDocument按nextCursor继续，complete才表示覆盖结束；文本位置沿normalizationVersion/sectionId/start/end，摘录须与该UTF-16区间一致。阅读记录绑定材料版本；quote是摘录，body是你的解释；更正/移除先读修订号，未知创建按原recordId核查。库读取/写入/外发均需授权；未知批次先按原batchId核查。objectDeleted时先用trashHistory核查删除事实，暂停并等待用户选择恢复或调整引用，不寻找替代材料。回收变更结果未知只查询原trashResult，pending清理须按其原request明确接续，不自动重放。`,
      schema:
        method === 'library.importProjectFiles'
          ? {
              ...libraryOperations[method].params,
              properties: {
                ...libraryOperations[method].params.properties,
                projectId: { const: projectId },
              },
              required: libraryOperations[method].params.required.filter(
                (key) => key !== 'projectId',
              ),
            }
          : libraryOperations[method].params,
      func: async (input: Record<string, unknown>) => {
        try {
          signal.throwIfAborted();
          await scope.projectPort()['project.check']({
            projectId,
            access: 'send',
          });
          await library.call('library.check', { access: 'send' });
          const args: readonly [string, unknown] = [
            method,
            method === 'library.importProjectFiles' ? { ...input, projectId } : input,
          ];
          if (!isLibraryToolCall(args))
            throw new OperationError('invalidRequest', '文献工具参数不符合契约。');
          const result = await library.call(...args);
          signal.throwIfAborted();
          await scope.projectPort()['project.check']({
            projectId,
            access: 'send',
          });
          await library.call('library.check', { access: 'read' });
          await library.call('library.check', { access: 'send' });
          if (
            method === 'library.searchFulltext' ||
            method === 'library.fulltextStatus' ||
            method === 'library.prepareFulltext' ||
            method === 'library.fulltextJob' ||
            method === 'library.cancelFulltext' ||
            method === 'library.search' ||
            method === 'library.savedSearches' ||
            method === 'library.savedSearch' ||
            method === 'library.saveSearch' ||
            method === 'library.deleteSavedSearch' ||
            method === 'library.searchResult' ||
            method === 'library.editAttachment' ||
            method === 'library.attachmentEditResult' ||
            method === 'library.collection' ||
            method === 'library.editCollection' ||
            method === 'library.collectionEditResult'
          ) {
            const request = input as { libraryId: string };
            scope.rememberCatalog(request.libraryId);
          }
          scope.rememberLibrary();
          return JSON.stringify(result);
        } catch (error) {
          return fail(error);
        }
      },
    })),
    {
      name: 'discover_research_methods',
      description: '发现可用科研方法摘要，不启动执行。',
      schema: z.object({}),
      func: async () => JSON.stringify(await research['research.methods']({})),
    },
    {
      name: 'load_research_method',
      description: '按身份及版本读取科研方法正文与能力声明，不建立任务或调用。',
      schema: z.object({ methodId: z.string(), version: z.string() }),
      func: async ({ methodId, version }: { methodId: string; version: string }) =>
        JSON.stringify(await research['research.method']({ methodId, version })),
    },
    {
      name: 'read_research_attempts',
      description: '分页核查本会话的科研能力调用、实际成果与缺项。重试前先核查；查询不执行模型。',
      schema: z.object({
        invocationId: z.string().optional(),
        offset: z.number().int().min(0).default(0),
      }),
      func: async (input: { invocationId?: string; offset: number }) =>
        JSON.stringify(
          await research['research.attempts']({
            projectId,
            sessionId,
            ...input,
          }),
        ),
    },
    {
      name: 'invoke_research_capability',
      description:
        '明确调用已发现的科研能力，输入及交付由运行时核对并自动保存调用/尝试。普通方法可直接加载使用。重试同一次科研使用前查询原记录并提供invocationId；独立目标不复用身份。',
      schema: researchRequestSchema,
      func: async (input: ResearchRequest) => {
        try {
          const attempt = await scope.runCapability(() => research['research.invoke'](input));
          if (attempt.delivery !== 'usable') {
            scope.fail({
              code: 'unavailable',
              message: '科研能力未完整交付，请核查尝试记录。',
            });
          }
          return JSON.stringify(attempt);
        } catch (error) {
          return fail(error);
        }
      },
    },
    ...(['mkdir', 'rename', 'trash', 'restore'] as const).map((kind) => ({
      name: `${kind}_project_path`,
      description: `对项目普通文件或目录执行${kind}。写授权包含回收／恢复；operationId须为唯一UUID，结果未知时先查询原操作。rename仅更改名称。`,
      schema: z.object({
        operationId: z.string(),
        path: z.string().optional(),
        name: z.string().optional(),
        trashId: z.string().optional(),
        destination: z.string().optional(),
      }),
      func: async (input: {
        operationId: string;
        path?: string;
        name?: string;
        trashId?: string;
        destination?: string;
      }) => {
        try {
          signal.throwIfAborted();
          await scope.projectPort()['project.check']({
            projectId,
            access: 'send',
          });
          const { operationId, ...parameters } = input;
          let result: import('@scholoom/protocol/projects').FileOperation;
          if (kind === 'mkdir' || kind === 'trash') {
            if (!parameters.path) throw new OperationError('invalidRequest', '缺少目标路径。');
            result = await scope.projectPort()[kind === 'mkdir' ? 'files.mkdir' : 'files.trash']({
              projectId,
              operationId,
              path: parameters.path,
            });
          } else if (kind === 'rename') {
            if (!parameters.path || !parameters.name)
              throw new OperationError('invalidRequest', '缺少路径或名称。');
            result = await scope.projectPort()['files.rename']({
              projectId,
              operationId,
              path: parameters.path,
              name: parameters.name,
            });
          } else {
            if (!parameters.trashId) throw new OperationError('invalidRequest', '缺少回收身份。');
            result = await scope.projectPort()['files.restore']({
              projectId,
              operationId,
              trashId: parameters.trashId,
              ...(parameters.destination ? { destination: parameters.destination } : {}),
            });
          }
          scope.notify();
          return JSON.stringify(result);
        } catch (error) {
          return fail(error);
        }
      },
    })),
    {
      name: 'query_file_operation',
      description: '查询未知的文件结构操作，核查实际位置而不重新执行。',
      schema: z.object({ operationId: z.string() }),
      func: async ({ operationId }: { operationId: string }) => {
        signal.throwIfAborted();
        await scope.projectPort()['project.check']({
          projectId,
          access: 'send',
        });
        return JSON.stringify(
          await scope.projectPort()['files.operation']({
            projectId,
            operationId,
          }),
        );
      },
    },
    {
      name: 'list_project_trash',
      description: '分页查看项目回收项。',
      schema: z.object({ offset: z.number().int().min(0).default(0) }),
      func: async ({ offset }: { offset: number }) => {
        signal.throwIfAborted();
        await scope.projectPort()['project.check']({
          projectId,
          access: 'send',
        });
        return JSON.stringify(
          await scope.projectPort()['files.trashList']({
            projectId,
            offset,
            limit: 25,
          }),
        );
      },
    },
  ];
}
