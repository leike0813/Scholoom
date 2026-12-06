import type { KernelClient } from '@scholoom/client';
import type { ProgramEnvironment, ProgramRun } from '@scholoom/protocol/programs';
import { useId } from 'react';
import { draftKey } from '../drafts';
import type { ResourceTarget } from '../resource-controller';
import {
  IconBackground,
  IconChevronLeft,
  IconChevronRight,
  IconExternalLink,
  IconPlay,
  IconRefresh,
  IconStop,
} from '../shell/icons';
import { type ProgramDraft, programStateLabel, useProgramController } from './program-controller';

export interface ProgramRunsTabProps {
  client: KernelClient;
  projectId: string;
  directory: string;
  enabled: boolean;
  canExecute?: boolean;
  onOpenResource?: ((target: ResourceTarget) => void | Promise<void>) | undefined;
}

const availabilityLabel: Record<ProgramEnvironment['availability'], string> = {
  unavailable: '不可用',
  needsAuthorization: '待授权',
  ready: '可用',
  preparing: '准备中',
  cancelling: '取消中',
  cancelled: '已取消',
  failed: '失败',
  interrupted: '已中断',
  unknown: '状态未知',
};
const phaseLabel: Record<ProgramRun['phase'], string> = {
  accepted: '已受理',
  environment: '检查环境',
  admission: '等待执行名额',
  starting: '启动程序',
  executing: '执行程序',
  stopping: '停止程序',
  inspecting: '核查输出',
};
const presenceLabel = {
  present: '存在',
  missing: '缺失',
  changed: '已变化',
  unreadable: '不可读',
  unknown: '未知',
};
const stopLabel = { pending: '待确认', confirmed: '已确认', unknown: '未知' };
const runKindLabel = {
  program: '程序',
  environmentCheck: '环境检查',
  environmentPreparation: '环境准备',
};
const environmentKindLabel: Record<ProgramEnvironment['kind'], string> = {
  node: 'Node.js',
  python: 'Python',
  conda: 'Conda',
  uv: 'uv Python',
};
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const environmentName = (environment: ProgramEnvironment | undefined) =>
  environment
    ? `${environmentKindLabel[environment.kind]}${environment.version ? ` ${environment.version}` : ''}`
    : '环境信息不可用';
const environmentNameOf = (id: string | undefined, environments: ProgramEnvironment[]) =>
  environmentName(environments.find((environment) => environment.environmentId === id));
const readArgs = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every((item) => typeof item === 'string')
      ? (value as string[])
      : undefined;
  } catch {
    return undefined;
  }
};
const displayedArgs = (args: readonly string[]) =>
  args.length ? args.map((arg) => (arg === '' ? '（空字符串）' : arg)).join('\n') : '无';
const runTarget = (run: ProgramRun, environments: ProgramEnvironment[]) =>
  run.kind === 'program'
    ? run.command?.args[0] || '脚本信息不可用'
    : environmentNameOf(run.environmentId, environments);
const runTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : dateFormat.format(date);
};
const exitLabel = (exit: ProgramRun['exit']) => {
  if (!exit) return '尚无退出记录';
  const parts = [];
  if (exit.code !== undefined && exit.code !== null) parts.push(`退出码 ${exit.code}`);
  if (exit.signal) parts.push(`信号 ${exit.signal}`);
  if (exit.reason === 'timeout') parts.push('执行超时');
  return parts.join(' · ') || '结束信息不完整';
};

export function ProgramRunsTab(props: ProgramRunsTabProps) {
  return (
    <ProgramRunsPanel key={draftKey(props.directory, props.projectId, 'programs')} {...props} />
  );
}

function ProgramRunsPanel(props: ProgramRunsTabProps) {
  const formId = useId();
  const controller = useProgramController(props);
  const { draft, edit, busy, readable, error, environments, runs, run, logs, plan, selectedId } =
    controller;
  const disabled = !readable || !!busy;
  const selectedRun = run?.value;
  const currentPlan = plan?.value;
  const draftArgs = readArgs(draft.args);
  const planMatchesEnvironment = currentPlan?.environmentId === draft.environmentId;
  const environmentList = environments?.value?.environments ?? [];
  const field = (name: keyof ProgramDraft, label: string, multiline = false) => (
    <label htmlFor={`${formId}-${name}`}>
      <span>{label}</span>
      {multiline ? (
        <textarea
          id={`${formId}-${name}`}
          value={draft[name]}
          onChange={(event) => edit(name, event.target.value)}
          rows={3}
        />
      ) : (
        <input
          id={`${formId}-${name}`}
          value={draft[name]}
          onChange={(event) => edit(name, event.target.value)}
        />
      )}
    </label>
  );
  const errors = [
    ['操作', error],
    ['运行列表', runs?.error],
    ['环境列表', environments?.error],
    ['运行详情', run?.error],
    ['运行日志', logs?.error],
    ['准备计划', plan?.error],
  ].filter((entry) => entry[1]);

  if (props.projectId === 'application')
    return <p className="empty-hint">请先选择一个项目，再运行项目代码。</p>;

  return (
    <section className="program-runs-tab" aria-label="项目程序运行">
      <div className="runner-container">
        <header className="runner-page-head">
          <div className="program-runs-toolbar">
            <h2>程序运行</h2>
            <button
              type="button"
              className="icon-btn icon-btn--sm icon-btn--bordered"
              title="刷新运行状态"
              aria-label="刷新运行状态"
              disabled={!readable}
              onClick={controller.refresh}
            >
              <IconRefresh />
            </button>
            {busy ? (
              <span className="badge badge--accent" role="status">
                {busy}…
              </span>
            ) : null}
            {!readable ? (
              <span className="badge badge--warn" role="status">
                内核未连接，配置草稿已保留。
              </span>
            ) : null}
          </div>
        </header>
        {errors.map(([source, message]) => (
          <p key={source} className="business-error" role="alert">
            {source}：{message}
          </p>
        ))}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void controller.start();
          }}
        >
          <fieldset className="section-card program-runs-form">
            <legend className="section-card__title">运行配置</legend>
            <div className="runner-form-grid">
              {field('entry', '项目代码路径')}
              <div className="runner-env-field">
                <label>
                  <span>运行环境</span>
                  <select
                    value={draft.environmentId}
                    onChange={(event) => edit('environmentId', event.target.value)}
                  >
                    <option value="">选择环境</option>
                    {draft.environmentId &&
                    !environmentList.some((item) => item.environmentId === draft.environmentId) ? (
                      <option value={draft.environmentId} disabled>
                        所选环境信息不可用
                      </option>
                    ) : null}
                    {environmentList.map((environment) => (
                      <option key={environment.environmentId} value={environment.environmentId}>
                        {environmentName(environment)} ·{' '}
                        {availabilityLabel[environment.availability]}
                      </option>
                    ))}
                  </select>
                </label>
                <nav className="program-runs-toolbar runner-inline-pager" aria-label="环境分页">
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm icon-btn--bordered"
                    title="上一页环境"
                    aria-label="上一页环境"
                    disabled={disabled || controller.environmentPage === 1}
                    onClick={controller.previousEnvironments}
                  >
                    <IconChevronLeft />
                  </button>
                  <span className="settings-card__meta">第 {controller.environmentPage} 页</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn--sm icon-btn--bordered"
                    title="下一页环境"
                    aria-label="下一页环境"
                    disabled={disabled || !environments?.value?.before}
                    onClick={controller.nextEnvironments}
                  >
                    <IconChevronRight />
                  </button>
                </nav>
              </div>
              {field('cwd', '工作目录（项目相对路径）')}
              {field('outputs', '声明输出（每行一条项目路径；留空表示无声明输出）', true)}
            </div>
            <fieldset className="runner-subbox">
              <legend className="form-label">程序参数</legend>
              {draftArgs?.map((arg, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 参数位置就是编辑身份，值可重复或为空。
                <div key={index} className="runner-arg-row">
                  <label htmlFor={`${formId}-arg-${index}`}>
                    <span>参数 {index + 1}</span>
                    <textarea
                      id={`${formId}-arg-${index}`}
                      value={arg}
                      onChange={(event) => {
                        const next = [...draftArgs];
                        next[index] = event.target.value;
                        edit('args', JSON.stringify(next));
                      }}
                      rows={1}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      edit(
                        'args',
                        JSON.stringify(draftArgs.filter((_, position) => position !== index)),
                      )
                    }
                  >
                    移除参数 {index + 1}
                  </button>
                </div>
              ))}
              {draftArgs?.length === 0 ? <p className="empty-hint">无附加参数。</p> : null}
              {draftArgs === undefined ? <p role="alert">已保存的参数无法读取。</p> : null}
              <div className="ui-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => edit('args', JSON.stringify([...(draftArgs ?? []), '']))}
                >
                  添加参数
                </button>
              </div>
            </fieldset>
            <details className="settings-subcard">
              <summary className="settings-subcard__summary">
                <span>覆盖与期限</span>
                <span className="settings-card__meta">输出覆盖策略、超时与后台归属</span>
              </summary>
              <div className="settings-subcard__body runner-form-grid">
                {field('overwrite', '明确允许覆盖的输出路径（每行一条）', true)}
                {field('timeout', '程序期限（毫秒；留空表示无总期限）')}
                <label>
                  <span>执行归属</span>
                  <select
                    value={draft.lifetime}
                    onChange={(event) => edit('lifetime', event.target.value)}
                  >
                    <option value="background">后台运行（关闭界面后继续）</option>
                    <option value="execution">随发起执行结束（需有关联执行）</option>
                  </select>
                </label>
              </div>
            </details>
            <div className="runner-form-foot">
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={disabled || props.canExecute === false || !!controller.pending}
                aria-busy={busy === '启动程序'}
              >
                <IconPlay />
                <span>运行项目代码</span>
              </button>
              <p className="settings-card__meta">
                只运行你信任的项目代码。执行完成仍需核对实际输出。
              </p>
            </div>
          </fieldset>
        </form>

        {controller.pending ? (
          <div className="section-card program-runs-pending" role="status">
            <p>有待核对的启动请求，原运行配置已保留。请先确认受理结果。</p>
            <div className="program-runs-toolbar">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={disabled}
                onClick={() => void controller.queryStart()}
              >
                查询受理结果
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={disabled}
                onClick={() => void controller.retryStart()}
              >
                按原请求补交
              </button>
            </div>
          </div>
        ) : null}

        <details className="section-card settings-card program-runs-environments">
          <summary className="settings-card__summary">
            <div className="settings-card__heading">
              <span className="settings-card__title">环境登记与准备</span>
              <span className="settings-card__desc">
                管理本机 Python / Conda / uv 解释器并核查依赖准备计划
              </span>
            </div>
            <span className="badge">{environmentList.length} 个环境</span>
          </summary>
          <div className="settings-card__body">
            {environmentList.length === 0 ? (
              <p className="empty-hint">当前页没有已登记环境。</p>
            ) : null}
            <ul className="program-runs-list settings-item-list" aria-label="已登记环境">
              {environmentList.map((environment) => (
                <li key={environment.environmentId} className="settings-item-row">
                  <div>
                    <strong>{environmentName(environment)}</strong>
                    <span className="badge" style={{ marginLeft: 6 }}>
                      {availabilityLabel[environment.availability]}
                    </span>
                    {environment.diagnostic ? (
                      <p className="settings-card__meta" role="status">
                        {environment.diagnostic.message}
                      </p>
                    ) : null}
                  </div>
                  {environment.programRunId ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => controller.selectRun(environment.programRunId ?? '')}
                    >
                      查看环境运行
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void controller.registerEnvironment();
              }}
            >
              <fieldset className="runner-subbox program-runs-form">
                <legend className="form-label">登记已有环境</legend>
                <div className="runner-form-grid">
                  <label>
                    <span>环境种类</span>
                    <select
                      value={draft.registrationKind}
                      onChange={(event) => edit('registrationKind', event.target.value)}
                    >
                      <option value="python">已有 Python</option>
                      <option value="conda">已有 Conda 解释器</option>
                      <option value="uv">uv 受管 Python</option>
                    </select>
                  </label>
                  {field('interpreterPath', '本机 Python 解释器位置')}
                  {draft.registrationKind === 'uv' ? field('uvPath', '本机 uv 位置') : null}
                </div>
                <div className="ui-actions">
                  <button
                    type="submit"
                    className="btn btn-sm btn-primary"
                    disabled={disabled || props.canExecute === false}
                  >
                    登记并核查环境
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={disabled || props.canExecute === false || !draft.environmentId}
                    onClick={() => void controller.checkPlan()}
                  >
                    检查所选环境准备计划
                  </button>
                </div>
              </fieldset>
            </form>
            {currentPlan ? (
              <section className="program-runs-plan" aria-label="环境准备计划">
                <div className="section-card__head">
                  <h3>
                    准备计划 · {environmentNameOf(currentPlan.environmentId, environmentList)}
                  </h3>
                  <span className="badge badge--accent" role="status">
                    {
                      {
                        pending: '检查中',
                        ready: '计划已就绪',
                        failed: '检查失败',
                        unknown: '检查结果未知',
                      }[currentPlan.state]
                    }
                  </span>
                </div>
                {!planMatchesEnvironment ? (
                  <p role="status">此计划属于其他环境，请选择对应环境或重新检查所选环境。</p>
                ) : null}
                <dl className="runner-meta-grid">
                  <dt>环境</dt>
                  <dd>{environmentNameOf(currentPlan.environmentId, environmentList)}</dd>
                  <dt>解释器</dt>
                  <dd>{currentPlan.interpreter?.version ?? '版本尚未确认'}</dd>
                  <dt>联网范围</dt>
                  <dd>
                    {currentPlan.network?.length
                      ? currentPlan.network.join('、')
                      : currentPlan.network
                        ? '无'
                        : '尚未确认'}
                  </dd>
                  <dt>安装依赖</dt>
                  <dd>
                    {currentPlan.installation === undefined
                      ? '尚未确认'
                      : currentPlan.installation
                        ? '需要'
                        : '不需要'}
                  </dd>
                  <dt>执行构建</dt>
                  <dd>
                    {currentPlan.build === undefined
                      ? '尚未确认'
                      : currentPlan.build
                        ? '需要'
                        : '不需要'}
                  </dd>
                  <dt>计划授权</dt>
                  <dd>{currentPlan.authorizationId ? '已授权' : '尚未授权'}</dd>
                </dl>
                <details className="settings-subcard">
                  <summary className="settings-subcard__summary">准备依据、依赖与实际动作</summary>
                  <div className="settings-subcard__body">
                    <p>声明依据：{currentPlan.declarations?.length ?? 0} 项</p>
                    <div className="tool-call__label">依赖</div>
                    {currentPlan.dependencies?.length ? (
                      <ul>
                        {currentPlan.dependencies.map((dependency) => (
                          <li
                            key={`${dependency.name}:${dependency.version ?? ''}:${dependency.source ?? ''}`}
                          >
                            {dependency.name}
                            {dependency.version ? ` ${dependency.version}` : ''}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>尚未确认额外依赖。</p>
                    )}
                    <div className="tool-call__label">实际动作</div>
                    {currentPlan.actions?.length ? (
                      <ul>
                        {currentPlan.actions.map((action) => (
                          <li key={JSON.stringify(action)}>
                            <p>工作目录：{action.cwd}</p>
                            {action.version ? <p>环境版本：{action.version}</p> : null}
                            <pre>{displayedArgs(action.args)}</pre>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>尚未确认实际动作。</p>
                    )}
                  </div>
                </details>
                {currentPlan.error ? (
                  <p className="business-error" role="alert">
                    {currentPlan.error.message}
                  </p>
                ) : null}
                <div className="program-runs-toolbar">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => controller.selectRun(currentPlan.programRunId)}
                  >
                    查看计划检查运行
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={
                      disabled ||
                      !planMatchesEnvironment ||
                      currentPlan.state !== 'ready' ||
                      !!currentPlan.authorizationId
                    }
                    onClick={() => void controller.authorizePlan()}
                  >
                    授权此计划
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={
                      disabled ||
                      !planMatchesEnvironment ||
                      currentPlan.state !== 'ready' ||
                      !currentPlan.authorizationId ||
                      props.canExecute === false
                    }
                    onClick={() =>
                      void controller.prepareEnvironment(controller.canRetryPreparation)
                    }
                  >
                    {controller.canRetryPreparation ? '重新准备环境' : '准备环境'}
                  </button>
                </div>
              </section>
            ) : null}
          </div>
        </details>

        <div className="runner-columns">
          <section className="section-card" aria-label="项目运行列表">
            <div className="section-card__head">
              <h3 className="section-card__title">项目运行</h3>
              <div className="program-runs-toolbar">
                <button
                  type="button"
                  className="icon-btn icon-btn--sm icon-btn--bordered"
                  title="上一页运行"
                  aria-label="上一页运行"
                  disabled={disabled || controller.runPage === 1}
                  onClick={controller.previousRuns}
                >
                  <IconChevronLeft />
                </button>
                <span className="settings-card__meta">第 {controller.runPage} 页</span>
                <button
                  type="button"
                  className="icon-btn icon-btn--sm icon-btn--bordered"
                  title="下一页运行"
                  aria-label="下一页运行"
                  disabled={disabled || !runs?.value?.before}
                  onClick={controller.nextRuns}
                >
                  <IconChevronRight />
                </button>
              </div>
            </div>
            {!runs?.value && readable && !runs?.error ? (
              <p className="empty-hint" role="status">
                正在读取运行列表…
              </p>
            ) : null}
            {runs?.value?.runs.length === 0 ? (
              <p className="empty-hint">此页没有运行记录。</p>
            ) : null}
            <ul className="program-runs-list runner-run-list">
              {(runs?.value?.runs ?? []).map((item) => (
                <li key={item.programRunId}>
                  <button
                    type="button"
                    className="run-item program-runs-row"
                    aria-pressed={selectedId === item.programRunId}
                    onClick={() => controller.selectRun(item.programRunId)}
                  >
                    <span className="run-item__target mono">
                      {runKindLabel[item.kind]} · {runTarget(item, environmentList)}
                    </span>
                    <span className="run-item__meta">
                      <span className="badge">{programStateLabel[item.state]}</span>
                      <span>{runTime(item.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {selectedId ? (
            <section className="section-card" aria-label="所选运行详情">
              <div className="section-card__head">
                <h3 className="section-card__title mono">
                  {selectedRun
                    ? `${runKindLabel[selectedRun.kind]} · ${runTarget(selectedRun, environmentList)}`
                    : '运行详情'}
                </h3>
                {selectedRun ? (
                  <div className="program-runs-toolbar">
                    {controller.canHandoff ? (
                      <button
                        type="button"
                        className="icon-btn icon-btn--sm icon-btn--bordered"
                        title="移交后台"
                        aria-label="移交后台"
                        disabled={disabled}
                        onClick={() => void controller.handoff()}
                      >
                        <IconBackground />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm icon-btn--danger"
                      title="取消运行"
                      aria-label="取消运行"
                      disabled={
                        disabled || !['queued', 'running', 'cancelling'].includes(selectedRun.state)
                      }
                      onClick={() => void controller.cancel()}
                    >
                      <IconStop />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm icon-btn--bordered"
                      title="核查运行和输出"
                      aria-label="核查运行和输出"
                      disabled={disabled}
                      onClick={() => void controller.reconcile()}
                    >
                      <IconRefresh />
                    </button>
                  </div>
                ) : null}
              </div>
              {!selectedRun && readable && !run?.error ? (
                <p className="empty-hint" role="status">
                  正在读取运行详情…
                </p>
              ) : null}
              {selectedRun ? (
                <>
                  <dl className="runner-meta-grid">
                    <dt>运行状态</dt>
                    <dd>{programStateLabel[selectedRun.state]}</dd>
                    <dt>当前阶段</dt>
                    <dd>{phaseLabel[selectedRun.phase]}</dd>
                    <dt>运行环境</dt>
                    <dd>{environmentNameOf(selectedRun.environmentId, environmentList)}</dd>
                    <dt>停止确认</dt>
                    <dd>{stopLabel[selectedRun.stop]}</dd>
                    {selectedRun.backgroundOwner ? (
                      <>
                        <dt>后台移交</dt>
                        <dd>
                          {
                            {
                              authorized: '授权已保存，接管待核查',
                              active: '已移交',
                              failed: '接管失败，仍随原执行',
                            }[selectedRun.backgroundOwner.state]
                          }{' '}
                          · {selectedRun.backgroundOwner.at}
                          {selectedRun.backgroundOwner.error ? (
                            <span role="status">
                              {' '}
                              · {selectedRun.backgroundOwner.error.message}
                            </span>
                          ) : null}
                        </dd>
                      </>
                    ) : null}
                    <dt>解释器版本</dt>
                    <dd>{selectedRun.command?.version ?? '未确认'}</dd>
                    <dt>程序退出</dt>
                    <dd>{exitLabel(selectedRun.exit)}</dd>
                    <dt>输出核查</dt>
                    <dd>
                      {selectedRun.outputAssessment
                        ? {
                            unassessed: '未核查',
                            partial: '部分核查',
                            observed: '已观察，完整性未验证',
                          }[selectedRun.outputAssessment]
                        : '未核查'}
                    </dd>
                  </dl>
                  {selectedRun.error ? (
                    <p className="business-error" role="alert">
                      {selectedRun.error.message}
                    </p>
                  ) : null}
                  <details className="settings-subcard">
                    <summary className="settings-subcard__summary">实际命令</summary>
                    <div className="settings-subcard__body">
                      {selectedRun.command ? (
                        <dl className="runner-meta-grid">
                          <dt>{selectedRun.kind === 'program' ? '脚本' : '命令'}</dt>
                          <dd>{runTarget(selectedRun, environmentList)}</dd>
                          <dt>工作目录</dt>
                          <dd>{selectedRun.command.cwd}</dd>
                          {selectedRun.command.version ? (
                            <>
                              <dt>环境版本</dt>
                              <dd>{selectedRun.command.version}</dd>
                            </>
                          ) : null}
                          <dt>参数</dt>
                          <dd>
                            <pre>
                              {displayedArgs(
                                selectedRun.kind === 'program'
                                  ? selectedRun.command.args.slice(1)
                                  : selectedRun.command.args,
                              )}
                            </pre>
                          </dd>
                        </dl>
                      ) : (
                        <p className="empty-hint">尚未取得实际命令。</p>
                      )}
                    </div>
                  </details>
                  <p className="settings-card__meta">
                    取消不会撤回已写入的文件。状态未知时须等待可信的停止核查。
                  </p>
                  <div className="runner-subsection">
                    <h4>实际输出</h4>
                    <ul className="program-runs-list settings-item-list" aria-label="实际输出">
                      {(selectedRun.outputs ?? []).map((output) => (
                        <li key={output.declaredPath} className="settings-item-row">
                          <div className="runner-output-info">
                            <span className="mono">{output.declaredPath}</span>
                            <span className="settings-card__meta">
                              {presenceLabel[output.presence]} ·{' '}
                              {output.completeness === 'incomplete' ? '不完整' : '完整性未验证'}
                              {output.association
                                ? ` · 关联${
                                    { confirmed: '已确认', pending: '待确认', unknown: '未知' }[
                                      output.association.state
                                    ]
                                  }`
                                : ''}
                            </span>
                            {output.error ? (
                              <p className="business-error" role="status">
                                {output.error.message}
                              </p>
                            ) : null}
                          </div>
                          {output.resource && props.onOpenResource ? (
                            <button
                              type="button"
                              className="icon-btn icon-btn--sm icon-btn--bordered"
                              title={`打开输出 ${output.declaredPath}`}
                              aria-label={`打开输出 ${output.declaredPath}`}
                              disabled={disabled}
                              onClick={() => {
                                if (output.resource && props.onOpenResource)
                                  void controller.openOutput(
                                    output.resource,
                                    output.declaredPath,
                                    props.onOpenResource,
                                  );
                              }}
                            >
                              <IconExternalLink />
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              ) : null}
              <div className="runner-subsection">
                <div className="section-card__head">
                  <h4>日志</h4>
                  <div className="program-runs-toolbar">
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm icon-btn--bordered"
                      title="上一页日志"
                      aria-label="上一页日志"
                      disabled={disabled || controller.logPage === 1}
                      onClick={controller.previousLogs}
                    >
                      <IconChevronLeft />
                    </button>
                    <span className="settings-card__meta">第 {controller.logPage} 页</span>
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm icon-btn--bordered"
                      title="下一页日志"
                      aria-label="下一页日志"
                      disabled={disabled || !controller.hasNextLogs}
                      onClick={controller.nextLogs}
                    >
                      <IconChevronRight />
                    </button>
                  </div>
                </div>
                {logs?.value ? (
                  <>
                    {logs.value.truncatedBefore > 0 ? (
                      <p className="settings-card__meta" role="status">
                        较早的日志片段可能已截断。
                      </p>
                    ) : null}
                    {logs.value.error ? (
                      <p className="business-error" role="alert">
                        {logs.value.error.message}
                      </p>
                    ) : null}
                    {logs.value.lastLogAt ? (
                      <p className="settings-card__meta">最后日志：{logs.value.lastLogAt}</p>
                    ) : null}
                    <section aria-label="运行日志">
                      <pre className="program-runs-logs">
                        {logs.value.entries.length
                          ? logs.value.entries.map((entry) => (
                              <span
                                key={entry.seq}
                                data-stream={entry.stream}
                              >{`[${entry.stream === 'stderr' ? '错误输出' : '输出'}] ${entry.text}\n`}</span>
                            ))
                          : '当前页暂无日志。'}
                      </pre>
                    </section>
                  </>
                ) : readable && !logs?.error ? (
                  <p className="empty-hint" role="status">
                    正在读取日志…
                  </p>
                ) : null}
              </div>
            </section>
          ) : (
            <section className="section-card runner-empty-detail">
              <p className="empty-hint">选择一条运行查看日志和实际输出。</p>
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
