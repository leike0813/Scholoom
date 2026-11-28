import type {
  EditorOutputs,
  FileTransfer,
  RenderFormat,
  RenderJob,
  ResourceDescriptor,
} from '@scholoom/protocol';
import { sameResourceRef } from '@scholoom/protocol/resources';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from './Dialog.js';
import { useEditorActions } from './EditorActions.js';
import { HtmlRenderView, type PreparedHtml, prepareHtmlRender } from './HtmlRenderView.js';
import { type PreparedPdf, preparePdfResource, RenderedPdf } from './PdfViewport.js';
import type { EditorClient, EditorFileTarget, EditorResourcePort } from './ports.js';
import { outputBytes } from './render-output.js';
import { useFileWatch } from './useFileWatch.js';

const terminal = (job: RenderJob) => !['queued', 'running', 'cancelling'].includes(job.state);
const stateLabels: Record<RenderJob['state'], string> = {
  queued: '等待编译',
  running: '正在编译',
  completed: '编译完成',
  failed: '编译失败',
  cancelling: '正在取消',
  cancelled: '已取消',
  interrupted: '编译已中断',
  unknown: '编译结果待核查',
};
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

type PdfEngine = NonNullable<RenderJob['pdfEngine']>;
type MissingPackage = NonNullable<RenderJob['missingPackages']>[number];
type RenderScope = {
  path: string;
  format: RenderFormat;
  pdfEngine?: PdfEngine | undefined;
};
type ActiveRender = { id?: string; generation: number; scope: string };

const engineOf = (value: { format: RenderFormat; pdfEngine?: PdfEngine }) =>
  value.format === 'pdf' ? (value.pdfEngine ?? 'latex') : undefined;
const renderScopeKey = (scope: RenderScope) =>
  `${scope.path}:${scope.format}:${scope.pdfEngine ?? ''}`;
const belongsToScope = (
  value: Pick<RenderJob, 'path' | 'format' | 'pdfEngine'>,
  scope: RenderScope,
) =>
  value.path === scope.path && value.format === scope.format && engineOf(value) === scope.pdfEngine;
const outputBelongsToScope = (value: NonNullable<RenderJob['output']>, scope: RenderScope) =>
  value.format === scope.format && engineOf(value) === scope.pdfEngine;
const selectedEngine = (path: string, format: RenderFormat, qmdEngine: PdfEngine) => {
  if (format !== 'pdf') return undefined;
  return /\.typ$/i.test(path) ? 'typst' : /\.qmd$/i.test(path) ? qmdEngine : 'latex';
};
const requestEngine = (scope: RenderScope) =>
  /\.typ$/i.test(scope.path) ? undefined : scope.pdfEngine;

function MissingPackageActions({
  packages,
  acquiring,
  error,
  onAcquire,
}: {
  packages: readonly MissingPackage[];
  acquiring?: string | undefined;
  error?: string | undefined;
  onAcquire: (value: MissingPackage) => void;
}) {
  const unique = [
    ...new Map(packages.map((item) => [`${item.name}@${item.version}`, item])).values(),
  ];
  if (!unique.length && !error) return null;
  return (
    <div className="render-pane__packages">
      {unique.length ? <p>缺少 Typst 包</p> : null}
      {unique.map((item) => {
        const identity = `${item.name}@${item.version}`;
        return (
          <p key={identity}>
            {item.name} {item.version}{' '}
            <button
              type="button"
              className="btn"
              disabled={!!acquiring}
              onClick={() => onAcquire(item)}
            >
              {acquiring === identity ? '正在获取' : `获取 ${item.name} ${item.version}`}
            </button>
          </p>
        );
      })}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

type PreparedOutput = {
  scope: string;
  output: NonNullable<RenderJob['output']>;
  resource?: ResourceDescriptor;
  html?: PreparedHtml;
  pdf?: PreparedPdf;
  release(): void;
};

export type RenderPdf = (props: {
  resource: ResourceDescriptor;
  port: EditorResourcePort;
  enabled: boolean;
  prepared: PreparedPdf;
  viewId?: string | undefined;
  ariaLabel: string;
  onUnavailable: () => void;
}) => ReactNode;

export function RenderPane({
  client,
  port,
  target,
  savedContent,
  dirty,
  enabled,
  viewId,
  renderPdf,
}: {
  client: EditorClient;
  port: EditorResourcePort;
  target: EditorFileTarget;
  savedContent: string;
  dirty: boolean;
  enabled: boolean;
  viewId?: string | undefined;
  renderPdf?: RenderPdf | undefined;
}) {
  const nativeTypst = /\.typ$/i.test(target.path);
  const latex = /\.tex$/i.test(target.path);
  const qmd = /\.qmd$/i.test(target.path);
  const [format, setFormat] = useState<RenderFormat>(latex || nativeTypst ? 'pdf' : 'html');
  const [qmdEngine, setQmdEngine] = useState<PdfEngine>('latex');
  const currentFormat = latex || nativeTypst ? 'pdf' : format;
  const currentScope = useMemo<RenderScope>(
    () => ({
      path: target.path,
      format: currentFormat,
      pdfEngine: selectedEngine(target.path, currentFormat, qmdEngine),
    }),
    [target.path, currentFormat, qmdEngine],
  );
  const scopeKey = renderScopeKey(currentScope);
  const [job, setJob] = useState<RenderJob>();
  const [tick, refresh] = useState(0);
  const [previewError, setPreviewError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<RenderFormat>(
    latex || nativeTypst ? 'pdf' : 'docx',
  );
  const [destination, setDestination] = useState(
    target.path.replace(/\.[^.]+$/, latex || nativeTypst ? '.pdf' : '.docx'),
  );
  const [exportOpen, setExportOpen] = useState(false);
  const [transfer, setTransfer] = useState<FileTransfer>();
  const [transferOwner, setTransferOwner] = useState<ActiveRender>();
  const [exportError, setExportError] = useState('');
  const [packageError, setPackageError] = useState('');
  const [acquiring, setAcquiring] = useState<string>();
  const [tools, setTools] = useState<EditorOutputs['editor.tools']>();
  const [toolsError, setToolsError] = useState('');
  const [toolsAttempt, setToolsAttempt] = useState(0);
  const previewGeneration = useRef(0);
  const exportGeneration = useRef(0);
  const activeJob = useRef<ActiveRender | undefined>(undefined);
  const activeExport = useRef<ActiveRender | undefined>(undefined);
  const queued = useRef(false);
  const run = useRef<() => Promise<void>>(async () => {});
  const live = useRef(true);
  const scopeRef = useRef(currentScope);
  const scopeKeyRef = useRef(scopeKey);
  const observedScope = useRef(scopeKey);
  scopeRef.current = currentScope;
  scopeKeyRef.current = scopeKey;
  const visibleJob = job && belongsToScope(job, currentScope) ? job : undefined;
  const latestOutput =
    visibleJob?.output && outputBelongsToScope(visibleJob.output, currentScope)
      ? visibleJob.output
      : visibleJob?.lastSuccess && outputBelongsToScope(visibleJob.lastSuccess, currentScope)
        ? visibleJob.lastSuccess
        : undefined;
  const [display, setDisplay] = useState<PreparedOutput>();
  const [pending, setPending] = useState<PreparedOutput>();
  const shown = useRef<PreparedOutput | undefined>(undefined);
  const candidate = useRef<PreparedOutput | undefined>(undefined);
  const latest = useRef(latestOutput);
  latest.current = enabled ? latestOutput : undefined;
  const [resourceAttempt, retryResource] = useState(0);
  const retryNeeded = useRef(false);
  const visibleDisplay = display?.scope === scopeKey ? display : undefined;
  const visiblePending = pending?.scope === scopeKey ? pending : undefined;
  const output = visibleDisplay?.output;
  const replace = useCallback((next: PreparedOutput | undefined) => {
    if (candidate.current && candidate.current !== next) candidate.current.release();
    candidate.current = undefined;
    setPending(undefined);
    if (shown.current !== next) shown.current?.release();
    shown.current = next;
    setDisplay(next);
  }, []);
  useEffect(
    () => () => {
      shown.current?.release();
      candidate.current?.release();
      shown.current = undefined;
      candidate.current = undefined;
      latest.current = undefined;
    },
    [],
  );
  const invalidate = (value: PreparedOutput) => {
    if (shown.current !== value) return;
    replace(undefined);
    retryNeeded.current = true;
    setPreviewError('排版产物版本或权限已变化，请重新打开。');
  };
  const context = useEditorActions();
  const hasAnnotations = context.items.some(
    (item) =>
      item.ref.source === 'render' &&
      item.ref.projectId === target.projectId &&
      item.ref.outputId === output?.id,
  );
  const guards = useRef({ dirty, hasAnnotations });
  guards.current = { dirty, hasAnnotations };
  useEffect(
    () =>
      port.subscribe(() => {
        if (retryNeeded.current) retryResource((value) => value + 1);
      }),
    [port],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Only a new output or an explicit permission retry starts physical preparation.
  useEffect(() => {
    const controller = new AbortController();
    if (!enabled || !latestOutput) {
      replace(undefined);
      return;
    }
    if (latestOutput.id === shown.current?.output.id && shown.current.scope === scopeKey) return;
    candidate.current?.release();
    candidate.current = undefined;
    setPending(undefined);
    retryNeeded.current = false;
    setPreviewError('');
    const preparedScope = scopeKey;
    void (async () => {
      let next: PreparedOutput | undefined;
      try {
        const output = latestOutput;
        if (output.format === 'pdf' && (!output.basis || !output.input)) {
          const blob = await outputBytes(
            client,
            target.projectId,
            output.id,
            undefined,
            controller.signal,
          );
          controller.signal.throwIfAborted();
          const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
          const pdf = { url, release: () => URL.revokeObjectURL(url) };
          next = { scope: preparedScope, output, pdf, release: pdf.release };
        } else {
          const locator = {
            source: 'render' as const,
            projectId: target.projectId,
            outputId: output.id,
          };
          const resource = await port.describe(locator);
          controller.signal.throwIfAborted();
          if (
            !sameResourceRef(resource.ref, locator) ||
            resource.format !== output.format ||
            resource.basis !== output.basis ||
            !resource.capabilities.read
          )
            throw new Error('排版产物身份、格式或权限不匹配。');
          if (resource.format === 'html') {
            const html = await prepareHtmlRender(client, resource, port, controller.signal);
            next = { scope: preparedScope, output, resource, html, release: html.release };
          } else if (resource.format === 'pdf') {
            const pdf = await preparePdfResource(resource, port, controller.signal, !!renderPdf);
            next = { scope: preparedScope, output, resource, pdf, release: pdf.release };
          } else throw new Error('排版格式无法预览。');
        }
        controller.signal.throwIfAborted();
        if (latest.current?.id !== output.id || scopeKeyRef.current !== preparedScope) {
          next.release();
          return;
        }
        if (shown.current && (guards.current.dirty || guards.current.hasAnnotations)) {
          candidate.current = next;
          setPending(next);
        } else replace(next);
      } catch (reason) {
        if (next && shown.current !== next && candidate.current !== next) next.release();
        if (!controller.signal.aborted) {
          retryNeeded.current = true;
          setPreviewError(message(reason));
        }
      }
    })();
    return () => controller.abort();
  }, [
    client,
    port,
    target.projectId,
    renderPdf,
    latestOutput?.id,
    enabled,
    resourceAttempt,
    replace,
    scopeKey,
  ]);
  const reject = useCallback((next: PreparedOutput, reason: unknown) => {
    if (candidate.current !== next) return;
    candidate.current = undefined;
    setPending(undefined);
    next.release();
    setPreviewError(message(reason));
  }, []);
  const verify = useCallback(
    async (next: PreparedOutput) => {
      if (!next.resource) return;
      const fresh = await port.describe(next.resource.ref);
      if (
        !sameResourceRef(fresh.ref, next.resource.ref) ||
        fresh.basis !== next.resource.basis ||
        !fresh.capabilities.read
      )
        throw new Error('排版产物版本或权限已变化。');
    },
    [port],
  );
  useEffect(() => {
    if (!pending) return;
    let active = true,
      checking = false,
      queued = false;
    const check = async () => {
      if (checking) {
        queued = true;
        return;
      }
      checking = true;
      do {
        queued = false;
        try {
          await verify(pending);
        } catch (reason) {
          if (active) reject(pending, reason);
        }
      } while (active && queued);
      checking = false;
    };
    const unsubscribe = port.subscribe(() => void check());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [pending, port, verify, reject]);
  const adopt = useCallback(
    async (next: PreparedOutput, automatic = false) => {
      try {
        await verify(next);
        if (automatic && (guards.current.dirty || guards.current.hasAnnotations)) return;
        if (
          candidate.current === next &&
          next.scope === scopeKeyRef.current &&
          latest.current?.id === next.output.id
        )
          replace(next);
      } catch (reason) {
        reject(next, reason);
      }
    },
    [verify, replace, reject],
  );
  useEffect(() => {
    if (pending && !dirty && !hasAnnotations) void adopt(pending, true);
  }, [pending, dirty, hasAnnotations, adopt]);
  const hasNewOutput =
    enabled && visiblePending && latestOutput && visiblePending.output.id === latestOutput.id;
  const exportScope = useMemo<RenderScope>(
    () => ({
      path: target.path,
      format: exportFormat,
      pdfEngine: selectedEngine(target.path, exportFormat, qmdEngine),
    }),
    [target.path, exportFormat, qmdEngine],
  );
  const exportScopeKey = renderScopeKey(exportScope);
  const exportScopeRef = useRef(exportScope);
  const exportScopeKeyRef = useRef(exportScopeKey);
  const observedExportScope = useRef(exportScopeKey);
  exportScopeRef.current = exportScope;
  exportScopeKeyRef.current = exportScopeKey;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      previewGeneration.current++;
      exportGeneration.current++;
      if (activeJob.current?.id)
        void client
          .call('editor.cancel', { projectId: target.projectId, jobId: activeJob.current.id })
          .catch(() => {});
      if (activeExport.current?.id)
        void client
          .call('editor.cancel', { projectId: target.projectId, jobId: activeExport.current.id })
          .catch(() => {});
    };
  }, [client, target.projectId]);
  useEffect(() => {
    if (observedScope.current === scopeKey) return;
    observedScope.current = scopeKey;
    previewGeneration.current++;
    setJob(undefined);
    setPreviewError('');
    setPackageError('');
    setAcquiring(undefined);
    retryNeeded.current = false;
    replace(undefined);
    const preview = activeJob.current;
    queued.current = !!preview;
    if (preview?.id)
      void client
        .call('editor.cancel', { projectId: target.projectId, jobId: preview.id })
        .catch(() => {});
  }, [client, replace, scopeKey, target.projectId]);
  useEffect(() => {
    if (observedExportScope.current === exportScopeKey) return;
    observedExportScope.current = exportScopeKey;
    exportGeneration.current++;
    const exported = activeExport.current;
    activeExport.current = undefined;
    if (exported?.id)
      void client
        .call('editor.cancel', { projectId: target.projectId, jobId: exported.id })
        .catch(() => {});
    setExporting(false);
    setExportError('');
    setTransfer(undefined);
    setTransferOwner(undefined);
  }, [client, exportScopeKey, target.projectId]);
  const waitJob = async (
    value: RenderJob,
    expected: RenderScope,
    isCurrent: () => boolean,
    callback?: (value: RenderJob) => void,
  ) => {
    let next = value;
    while (!terminal(next)) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!isCurrent()) throw new Error('排版请求已过期。');
      const polled = await client.call('editor.job', {
        projectId: target.projectId,
        jobId: next.id,
      });
      if (!isCurrent()) throw new Error('排版请求已过期。');
      if (!belongsToScope(polled, expected)) {
        void client
          .call('editor.cancel', { projectId: target.projectId, jobId: polled.id })
          .catch(() => {});
        throw new Error('排版任务返回了不匹配的稿件、格式或引擎。');
      }
      next = polled;
      callback?.(next);
    }
    return next;
  };
  run.current = async () => {
    if (!enabled) return;
    if (activeJob.current) {
      queued.current = true;
      return;
    }
    const scope = { ...scopeRef.current };
    const requestGeneration = previewGeneration.current;
    const requestScope = renderScopeKey(scope);
    const request: ActiveRender = {
      generation: requestGeneration,
      scope: requestScope,
    };
    activeJob.current = request;
    setPreviewError('');
    const isCurrent = () =>
      live.current &&
      previewGeneration.current === requestGeneration &&
      scopeKeyRef.current === requestScope;
    try {
      const pdfEngine = requestEngine(scope);
      const created = await client.call('editor.render', {
        projectId: target.projectId,
        path: target.path,
        ...(target.fileId ? { fileId: target.fileId } : {}),
        format: scope.format,
        ...(pdfEngine ? { pdfEngine } : {}),
        automatic: true,
        operationId: crypto.randomUUID(),
      });
      request.id = created.id;
      if (!isCurrent()) {
        await client
          .call('editor.cancel', { projectId: target.projectId, jobId: created.id })
          .catch(() => {});
        return;
      }
      if (!belongsToScope(created, scope))
        throw new Error('排版任务返回了不匹配的稿件、格式或引擎。');
      setJob(created);
      const finished = await waitJob(created, scope, isCurrent, (value) => {
        if (isCurrent()) setJob(value);
      });
      if (isCurrent()) setJob(finished);
    } catch (reason) {
      if (isCurrent()) setPreviewError(message(reason));
    } finally {
      if (activeJob.current === request) activeJob.current = undefined;
      if (queued.current && live.current) {
        queued.current = false;
        void run.current();
      }
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: 已保存版本、输出格式和显式刷新共同触发最新请求；run ref 避免旧闭包排队。
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => void run.current(), 350);
    return () => clearTimeout(timer);
  }, [savedContent, scopeKey, tick, enabled]);
  const typstRender = currentScope.format === 'pdf' && currentScope.pdfEngine === 'typst';
  const dependencies = [
    ...new Set([
      target.path,
      ...(visibleJob?.dependencies.map((item) => item.path).filter(Boolean) ?? []),
    ]),
  ];
  const typstWatchPaths = dependencies.slice(0, 100);
  const folders = target.path.split('/').slice(0, -1);
  const configDirectories =
    latex || nativeTypst
      ? []
      : Array.from({ length: Math.min(folders.length + 1, 33) }, (_, depth) =>
          folders.slice(0, depth).join('/'),
        );
  const watchPaths = nativeTypst ? typstWatchPaths : [...dependencies, ...configDirectories];
  const watchedInputs = nativeTypst
    ? typstWatchPaths
    : [
        ...dependencies,
        ...configDirectories.map((directory) => `${directory ? `${directory}/` : ''}_quarto.yml`),
      ];
  const watchError = useFileWatch(
    client,
    target.projectId,
    watchPaths,
    (paths) => {
      if (
        paths.some((path) =>
          watchedInputs.some((input) => !path || input === path || input.startsWith(`${path}/`)),
        )
      )
        refresh((value) => value + 1);
    },
    () => refresh((value) => value + 1),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: The explicit tool retry button starts a new probe.
  useEffect(() => {
    if (!enabled || !typstRender) return;
    let active = true;
    void client.call('editor.tools', {}).then(
      (result) => {
        if (!active) return;
        setTools(result);
        setToolsError('');
      },
      (reason) => {
        if (active) setToolsError(message(reason));
      },
    );
    return () => {
      active = false;
    };
  }, [client, enabled, typstRender, toolsAttempt]);
  const typstToolError = typstRender
    ? toolsError ||
      (tools?.typst && !tools.typst.available ? tools.typst.error || 'Typst 排版工具不可用。' : '')
    : '';
  const acquirePackage = async (item: MissingPackage) => {
    const scope = { ...scopeRef.current };
    if (scope.format !== 'pdf' || scope.pdfEngine !== 'typst') return;
    const requestGeneration = previewGeneration.current;
    const requestScope = renderScopeKey(scope);
    const identity = `${item.name}@${item.version}`;
    setAcquiring(identity);
    setPackageError('');
    try {
      const result = await client.call('editor.acquireTypstPackage', {
        projectId: target.projectId,
        name: item.name,
        version: item.version,
      });
      const current = () =>
        live.current &&
        requestGeneration === previewGeneration.current &&
        scopeKeyRef.current === requestScope;
      if (!current()) return;
      if (result.name !== item.name || result.version !== item.version)
        throw new Error('获取结果与缺少的 Typst 包不一致。');
      setJob((value) => {
        if (!value || !belongsToScope(value, scope)) return value;
        const { missingPackages: _missing, ...rest } = value;
        return rest;
      });
      void run.current();
    } catch (reason) {
      if (
        live.current &&
        requestGeneration === previewGeneration.current &&
        scopeKeyRef.current === requestScope
      )
        setPackageError(message(reason));
    } finally {
      if (
        live.current &&
        requestGeneration === previewGeneration.current &&
        scopeKeyRef.current === requestScope
      )
        setAcquiring(undefined);
    }
  };
  const pollTransfer = async (id: string, owner: ActiveRender) => {
    const current = () =>
      live.current &&
      exportGeneration.current === owner.generation &&
      exportScopeKeyRef.current === owner.scope;
    let value = await client.call('files.transferStatus', {
      projectId: target.projectId,
      operationId: id,
      limit: 100,
    });
    while (value.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!current()) return;
      value = await client.call('files.transferStatus', {
        projectId: target.projectId,
        operationId: id,
        limit: 100,
      });
    }
    if (current()) {
      setTransfer(value);
      setTransferOwner({ generation: owner.generation, scope: owner.scope });
    }
  };
  const exportFile = async (existing?: NonNullable<RenderJob['output']>) => {
    if (exporting) return;
    const scope = { ...exportScopeRef.current };
    const requestGeneration = exportGeneration.current;
    const requestScope = renderScopeKey(scope);
    const request: ActiveRender = {
      generation: requestGeneration,
      scope: requestScope,
    };
    const isCurrent = () =>
      live.current &&
      exportGeneration.current === requestGeneration &&
      exportScopeKeyRef.current === requestScope;
    activeExport.current = request;
    setExporting(true);
    setExportError('');
    setTransfer(undefined);
    setTransferOwner(undefined);
    try {
      let artifact = existing;
      if (!artifact) {
        const pdfEngine = requestEngine(scope);
        const created = await client.call('editor.render', {
          projectId: target.projectId,
          path: target.path,
          ...(target.fileId ? { fileId: target.fileId } : {}),
          format: scope.format,
          ...(pdfEngine ? { pdfEngine } : {}),
          operationId: crypto.randomUUID(),
        });
        request.id = created.id;
        if (!isCurrent()) {
          await client
            .call('editor.cancel', { projectId: target.projectId, jobId: created.id })
            .catch(() => {});
          return;
        }
        if (!belongsToScope(created, scope))
          throw new Error('排版任务返回了不匹配的稿件、格式或引擎。');
        const result = await waitJob(created, scope, isCurrent);
        if (!isCurrent()) return;
        if (result.state !== 'completed' || !result.output)
          throw new Error(
            result.diagnostics.map((item) => item.message).join('\n') || '导出编译未完成。',
          );
        artifact = result.output;
      }
      if (!outputBelongsToScope(artifact, scope))
        throw new Error('导出产物与当前稿件、格式或引擎不匹配。');
      const exported = await client.call('editor.export', {
        projectId: target.projectId,
        outputId: artifact.id,
        operationId: crypto.randomUUID(),
        path: destination,
      });
      await pollTransfer(exported.transferId, request);
    } catch (reason) {
      if (isCurrent()) setExportError(message(reason));
    } finally {
      if (activeExport.current === request) activeExport.current = undefined;
      if (isCurrent()) setExporting(false);
    }
  };
  const visibleTransfer =
    transfer && transferOwner && transferOwner.scope === exportScopeKey ? transfer : undefined;
  return (
    <section className="render-pane" aria-label="完整排版预览">
      <div className="file-toolbar">
        <label>
          预览格式{' '}
          <select
            aria-label="预览格式"
            value={currentFormat}
            disabled={latex || nativeTypst}
            onChange={(event) => setFormat(event.target.value as RenderFormat)}
          >
            {latex || nativeTypst ? null : <option value="html">HTML</option>}
            <option value="pdf">PDF</option>
          </select>
        </label>
        {qmd && currentFormat === 'pdf' ? (
          <label>
            PDF 引擎{' '}
            <select
              aria-label="PDF 引擎"
              value={qmdEngine}
              onChange={(event) => setQmdEngine(event.target.value as PdfEngine)}
            >
              <option value="latex">LaTeX</option>
              <option value="typst">Typst</option>
            </select>
          </label>
        ) : null}
        <button type="button" className="btn" onClick={() => refresh((value) => value + 1)}>
          重新编译
        </button>
        <button
          type="button"
          className="btn"
          disabled={!visibleJob || terminal(visibleJob)}
          onClick={() => {
            if (!visibleJob) return;
            const cancelled = visibleJob;
            void client
              .call('editor.cancel', { projectId: target.projectId, jobId: cancelled.id })
              .then(
                (value) => {
                  if (belongsToScope(value, currentScope)) setJob(value);
                },
                (reason) => setPreviewError(message(reason)),
              );
          }}
        >
          取消编译
        </button>
        <button type="button" className="btn" onClick={() => setExportOpen(true)}>
          导出文件
        </button>
      </div>
      <p role="status" aria-label="排版状态">
        {visibleJob ? stateLabels[visibleJob.state] : '等待已保存稿件'}
        {dirty ? ' · 有未保存草稿' : ''}
        {output?.format === 'pdf' && !output.pdfEngine ? ' · 既有 PDF' : ''}
        {output ? ` · 产物时间 ${new Date(output.createdAt).toLocaleTimeString()}` : ''}
        {visibleJob && visibleJob.state !== 'completed' && output ? ' · 显示上次成功结果' : ''}
      </p>
      {previewError ? <p role="alert">{previewError}</p> : null}
      {typstToolError ? (
        <p role="alert">
          {typstToolError}{' '}
          <button
            type="button"
            className="btn"
            onClick={() => setToolsAttempt((value) => value + 1)}
          >
            重新检查工具
          </button>
        </p>
      ) : null}
      {typstRender ? (
        <MissingPackageActions
          packages={visibleJob?.missingPackages ?? []}
          acquiring={acquiring}
          error={packageError}
          onAcquire={(value) => void acquirePackage(value)}
        />
      ) : null}
      {hasNewOutput ? (
        <p role="status">
          新版排版已就绪，当前预览和批注已保留。{' '}
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (visiblePending) void adopt(visiblePending);
            }}
          >
            查看新版
          </button>
        </p>
      ) : null}
      {watchError ? <p role="status">{watchError}</p> : null}
      {visibleJob?.diagnostics.map((item) => (
        <p
          key={`${item.path}:${item.code}:${item.message}`}
          role={visibleJob.state === 'failed' ? 'alert' : 'status'}
        >
          {item.message}
        </p>
      ))}
      {visibleJob?.log ? (
        <details>
          <summary>编译日志</summary>
          <pre>{visibleJob.log}</pre>
        </details>
      ) : null}
      {!output && latestOutput && !previewError ? <p role="status">正在核对排版产物…</p> : null}
      {visibleDisplay?.html && visibleDisplay.resource ? (
        <HtmlRenderView
          client={client}
          resource={visibleDisplay.resource}
          port={port}
          enabled={enabled}
          prepared={visibleDisplay.html}
          viewId={viewId}
          onUnavailable={() => invalidate(visibleDisplay)}
        />
      ) : visibleDisplay?.pdf && visibleDisplay.resource ? (
        (renderPdf?.({
          resource: visibleDisplay.resource,
          port,
          enabled,
          prepared: visibleDisplay.pdf,
          viewId,
          ariaLabel: '排版 PDF',
          onUnavailable: () => invalidate(visibleDisplay),
        }) ?? (enabled ? <RenderedPdf url={visibleDisplay.pdf.url} /> : null))
      ) : visibleDisplay?.pdf && enabled ? (
        <>
          <p role="status">历史产物缺少附加依据，仅可预览或导出。</p>
          <RenderedPdf url={visibleDisplay.pdf.url} />
        </>
      ) : null}
      {exportOpen ? (
        <Dialog title="导出稿件" onClose={() => setExportOpen(false)}>
          <label>
            导出格式{' '}
            <select
              aria-label="导出格式"
              value={exportFormat}
              disabled={latex || nativeTypst || exporting}
              onChange={(event) => {
                const next = event.target.value as RenderFormat;
                setExportFormat(next);
                setDestination(target.path.replace(/\.[^.]+$/, `.${next}`));
              }}
            >
              {latex || nativeTypst ? null : <option value="html">HTML</option>}
              <option value="pdf">PDF</option>
              {latex || nativeTypst ? null : <option value="docx">DOCX</option>}
            </select>
          </label>
          {qmd && exportFormat === 'pdf' ? (
            <label>
              导出 PDF 引擎{' '}
              <select
                aria-label="导出 PDF 引擎"
                value={qmdEngine}
                disabled={exporting}
                onChange={(event) => setQmdEngine(event.target.value as PdfEngine)}
              >
                <option value="latex">LaTeX</option>
                <option value="typst">Typst</option>
              </select>
            </label>
          ) : null}
          <label>
            项目内路径{' '}
            <input
              aria-label="导出项目内路径"
              value={destination}
              disabled={exporting}
              onChange={(event) => setDestination(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn"
            disabled={exporting || !destination}
            onClick={() => void exportFile()}
          >
            {exporting ? '正在生成并导出' : '生成并导出'}
          </button>
          {exportError ? <p role="alert">{exportError}</p> : null}
          {output && outputBelongsToScope(output, exportScopeRef.current) ? (
            <button
              type="button"
              className="btn"
              disabled={exporting || !destination}
              onClick={() => void exportFile(output)}
            >
              导出当前预览
            </button>
          ) : null}
          {visibleTransfer ? (
            <p role="status">
              {visibleTransfer.state === 'complete'
                ? '导出完成'
                : (visibleTransfer.error ?? `导出状态：${visibleTransfer.state}`)}
            </p>
          ) : null}
          {visibleTransfer?.conflict ? (
            <div>
              <p>目标已存在：{visibleTransfer.conflict.destination}</p>
              {(['skip', 'keepBoth', 'replace'] as const).map((decision) => (
                <button
                  type="button"
                  className="btn"
                  key={decision}
                  onClick={() => {
                    const conflict = visibleTransfer.conflict;
                    const owner = transferOwner;
                    if (!conflict?.basis || !owner) return;
                    void client
                      .call('files.transferDecide', {
                        projectId: target.projectId,
                        operationId: visibleTransfer.id,
                        entryId: conflict.id,
                        basis: conflict.basis,
                        decision,
                      })
                      .then(
                        () => pollTransfer(visibleTransfer.id, owner),
                        (reason) => setExportError(message(reason)),
                      );
                  }}
                >
                  {decision === 'skip'
                    ? '跳过'
                    : decision === 'keepBoth'
                      ? '保留两份'
                      : '替换，原文件进入回收站'}
                </button>
              ))}
            </div>
          ) : null}
        </Dialog>
      ) : null}
    </section>
  );
}
