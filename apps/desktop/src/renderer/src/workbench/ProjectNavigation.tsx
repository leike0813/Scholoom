import type { KernelClient } from '@scholoom/client';
import type {
  Effort,
  ModelProfilesPage,
  Project,
  ProjectBackup,
  ProviderStatus,
  SaveModelProfile,
  WorkbenchSnapshot,
} from '@scholoom/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';

type Call = KernelClient['call'];

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';

export function NamedModelProfiles({
  call,
  enabled,
  provider,
}: {
  call: Call;
  enabled: boolean;
  provider: ProviderStatus | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<ModelProfilesPage>();
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [draft, setDraft] = useState<SaveModelProfile>();
  const current = useRef({ draft, call, mounted: true });
  current.current.draft = draft;
  current.current.call = call;
  const saving = useRef(false);
  useEffect(() => {
    current.current.mounted = true;
    return () => {
      current.current.mounted = false;
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 显式刷新和保存成功后重新读取本页。
  useEffect(() => {
    if (!open || !enabled) return;
    let active = true;
    setLoading(true);
    setListError('');
    setPage(undefined);
    void call('provider.profiles', { offset, limit: 25 })
      .then(
        (result) => {
          if (active) setPage(result);
        },
        (reason) => {
          if (active) setListError(messageOf(reason));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [call, enabled, open, offset, reload]);
  const model = provider?.models.find((option) => option.id === draft?.config.model);
  const validEffort =
    !draft?.config.effort ||
    (model?.supportsEffort && provider?.efforts.includes(draft.config.effort));
  const edit = (change: Partial<SaveModelProfile>) => {
    setDraft((value) => (value ? { ...value, ...change } : value));
  };
  const mutate = async (remove: boolean) => {
    if (!draft || !enabled || saving.current) return;
    const submitted = draft;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      if (remove) {
        await call('provider.removeProfile', {
          id: submitted.id,
          expectedRevision: submitted.expectedRevision,
        });
        if (
          current.current.mounted &&
          current.current.call === call &&
          current.current.draft === submitted
        )
          setDraft(undefined);
      } else {
        const saved = await call('provider.saveProfile', submitted);
        if (
          current.current.mounted &&
          current.current.call === call &&
          current.current.draft === submitted
        )
          setDraft({
            id: saved.id,
            name: saved.name,
            expectedRevision: saved.revision,
            config: saved.config,
          });
      }
      if (current.current.mounted) setReload((value) => value + 1);
    } catch (reason) {
      if (
        current.current.mounted &&
        current.current.call === call &&
        current.current.draft === submitted
      )
        setError(messageOf(reason));
    } finally {
      saving.current = false;
      if (current.current.mounted) setBusy(false);
    }
  };
  return (
    <details className="settings-subcard" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="settings-subcard__summary">
        <span>命名模型配置</span>
        <span className="settings-card__meta">按场景保存模型与推理强度组合</span>
      </summary>
      <fieldset className="settings-fieldset settings-subcard__body" disabled={!enabled || busy}>
        <div className="ui-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setDraft({
                id: crypto.randomUUID(),
                name: '',
                expectedRevision: 0,
                config: { model: '' },
              });
              setError('');
            }}
          >
            新建命名配置
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => setReload((value) => value + 1)}
          >
            刷新配置列表
          </button>
        </div>
        {loading ? (
          <p className="empty-hint" role="status">
            正在读取配置…
          </p>
        ) : null}
        {listError ? (
          <p className="business-error" role="alert">
            {listError}
          </p>
        ) : null}
        {page?.profiles.length === 0 ? <p className="empty-hint">暂无命名配置。</p> : null}
        {page?.profiles.length ? (
          <div className="settings-chip-list">
            {page.profiles.map((profile) => (
              <button
                type="button"
                className="btn btn-sm"
                key={profile.id}
                aria-label={`编辑命名配置 ${profile.name}`}
                onClick={() => {
                  setDraft({
                    id: profile.id,
                    name: profile.name,
                    expectedRevision: profile.revision,
                    config: { ...profile.config },
                  });
                  setError('');
                }}
              >
                {profile.name}
              </button>
            ))}
          </div>
        ) : null}
        <div className="ui-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading || offset === 0}
            onClick={() => setOffset((value) => Math.max(0, value - 25))}
          >
            上一页配置
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading || page?.nextOffset === undefined}
            onClick={() => {
              if (page?.nextOffset !== undefined) setOffset(page.nextOffset);
            }}
          >
            下一页配置
          </button>
        </div>
        {draft ? (
          <form
            className="settings-inline-panel"
            onSubmit={(event) => {
              event.preventDefault();
              if (model && validEffort && draft.name.trim()) void mutate(false);
            }}
          >
            <div className="settings-form-grid">
              <label className="settings-field">
                <span className="form-label">配置名称</span>
                <input
                  className="ui-control"
                  aria-label="配置名称"
                  maxLength={200}
                  value={draft.name}
                  onChange={(event) => edit({ name: event.target.value })}
                />
              </label>
              <label className="settings-field">
                <span className="form-label">配置模型</span>
                <select
                  className="ui-control"
                  aria-label="配置模型"
                  value={draft.config.model}
                  onChange={(event) =>
                    edit({ config: { ...draft.config, model: event.target.value } })
                  }
                >
                  <option value="">请选择模型</option>
                  {draft.config.model && !model ? (
                    <option value={draft.config.model}>{draft.config.model}（目录未知）</option>
                  ) : null}
                  {(provider?.models ?? []).map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="settings-field">
                <span className="form-label">配置推理强度</span>
                <select
                  className="ui-control"
                  aria-label="配置推理强度"
                  value={draft.config.effort ?? ''}
                  onChange={(event) =>
                    edit({
                      config: {
                        model: draft.config.model,
                        ...(event.target.value ? { effort: event.target.value as Effort } : {}),
                      },
                    })
                  }
                >
                  <option value="">不指定</option>
                  {draft.config.effort && !provider?.efforts.includes(draft.config.effort) ? (
                    <option value={draft.config.effort}>{draft.config.effort}（目录未知）</option>
                  ) : null}
                  {(provider?.efforts ?? []).map((effort) => (
                    <option key={effort} value={effort} disabled={!model?.supportsEffort}>
                      {effort}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!model || !validEffort ? (
              <p className="business-error" role="alert">
                请核对当前模型目录与推理强度；草稿已保留。
              </p>
            ) : null}
            <div className="ui-actions">
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={!model || !validEffort || !draft.name.trim()}
              >
                保存命名配置
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={draft.expectedRevision === 0}
                onClick={() => void mutate(true)}
              >
                删除命名配置
              </button>
            </div>
          </form>
        ) : null}
        {error ? (
          <p className="business-error" role="alert">
            {error}
          </p>
        ) : null}
      </fieldset>
    </details>
  );
}

/** 中间区设置页：模型设置（应用默认与凭据）与当前项目权限、备份。 */
export function ProjectControls({
  snapshot,
  selectedProject,
  call,
  onOpen,
  enabled,
}: {
  snapshot: WorkbenchSnapshot | undefined;
  selectedProject: string;
  call: Call;
  onOpen: (project: Project) => void;
  enabled: boolean;
}) {
  const [key, setKey] = useState('');
  const [defaultModel, setDefaultModel] = useState('');
  const [defaultEffort, setDefaultEffort] = useState<Effort | ''>('');
  const [error, setError] = useState('');
  const [grants, setGrants] = useState({
    trust: 'restricted' as 'trusted' | 'restricted',
    autoBackup: true,
  });
  const [backups, setBackups] = useState<ProjectBackup[]>([]);
  const [destination, setDestination] = useState('');
  const [archivedSessions, setArchivedSessions] = useState<
    Array<{ id: string; title: string; updatedAt: string }>
  >([]);
  const [archivedCursor, setArchivedCursor] = useState<
    { updatedAt: string; id: string } | undefined
  >(undefined);
  const [archivedLoading, setArchivedLoading] = useState(false);
  const [archivedError, setArchivedError] = useState('');
  const provider = snapshot?.provider;
  const project = snapshot?.projects.find((item) => item.id === selectedProject);
  const { id, trust = 'pending', autoBackup = true } = project ?? {};
  useEffect(() => {
    if (!id) return;
    setGrants({ trust: trust === 'trusted' ? 'trusted' : 'restricted', autoBackup });
    setBackups([]);
    setArchivedSessions([]);
    setArchivedCursor(undefined);
    setArchivedError('');
  }, [id, trust, autoBackup]);
  const providerModel = provider?.model;
  const providerDefaultEffort = provider?.defaultEffort;
  useEffect(() => {
    if (providerModel === undefined || providerDefaultEffort === undefined) return;
    setDefaultModel(providerModel);
    setDefaultEffort(providerDefaultEffort);
  }, [providerModel, providerDefaultEffort]);
  const run = (action: () => Promise<unknown>) => {
    setError('');
    void action().catch((reason) => setError(messageOf(reason)));
  };
  const loadArchivedSessions = useCallback(
    (append = false) => {
      if (!id || archivedLoading) return;
      setArchivedLoading(true);
      setArchivedError('');
      void (async () => {
        try {
          const result = await call('session.list', {
            projectId: id,
            archived: true,
            ...(append && archivedCursor ? { cursor: archivedCursor } : {}),
          });
          setArchivedSessions((prev) =>
            append
              ? // 去重：已有 id 则保留原有项
                [...prev, ...result.sessions.filter((s) => !prev.find((p) => p.id === s.id))]
              : result.sessions,
          );
          setArchivedCursor(result.nextCursor);
        } catch (reason) {
          setArchivedError(messageOf(reason));
        } finally {
          setArchivedLoading(false);
        }
      })();
    },
    [id, call, archivedLoading, archivedCursor],
  );
  const restoreSession = (sessionId: string) => {
    if (!id) return;
    setArchivedError('');
    void (async () => {
      try {
        await call('session.archive', { projectId: id, sessionId, archived: false });
        // 恢复成功后，从归档列表移除
        setArchivedSessions((prev) => prev.filter((s) => s.id !== sessionId));
        // 重新加载左侧列表中的活动会话
        // 这里通过刷新 snapshot 来完成，依赖父组件处理
      } catch (reason) {
        setArchivedError(messageOf(reason));
      }
    })();
  };
  const model = (
    <details className="section-card settings-card">
      <summary className="settings-card__summary">
        <div className="settings-card__heading">
          <span className="settings-card__title">模型设置</span>
          <span className="settings-card__desc">
            MiniMax M Plan 中国区 · {provider?.model ?? '正在读取模型配置'}
          </span>
        </div>
        <span className={`badge${provider?.configured ? ' badge--success' : ' badge--warn'}`}>
          {provider?.configured ? '已配置' : '待配置'}
        </span>
      </summary>
      <div className="settings-card__body">
        <div className="settings-status-strip">
          <span>MiniMax M Plan 中国区 · {provider?.model ?? '正在读取模型配置'}</span>
          <p className="settings-status-strip__state" role="status">
            {provider?.configured
              ? `已配置 · ${provider.source === 'saved' ? '本机凭据' : '环境变量'}`
              : '请填写订阅 API Key'}
          </p>
        </div>
        <form
          className="settings-section-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!defaultModel || !defaultEffort) return;
            run(async () => {
              await call('provider.setDefaults', { model: defaultModel, effort: defaultEffort });
            });
          }}
        >
          <div className="settings-form-grid">
            <label className="settings-field">
              <span className="form-label">应用默认模型</span>
              <select
                className="ui-control"
                aria-label="应用默认模型"
                value={defaultModel}
                disabled={!enabled || !provider}
                onChange={(event) => setDefaultModel(event.target.value)}
              >
                {(provider?.models ?? []).map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.id}
                  </option>
                ))}
              </select>
            </label>
            <label className="settings-field">
              <span className="form-label">默认推理强度</span>
              <select
                className="ui-control"
                aria-label="默认推理强度"
                value={defaultEffort}
                disabled={!enabled || !provider}
                onChange={(event) => setDefaultEffort(event.target.value as Effort)}
              >
                {(provider?.efforts ?? []).map((effort) => (
                  <option key={effort} value={effort}>
                    {effort}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ui-actions">
            <button
              type="submit"
              className="btn btn-sm btn-primary"
              disabled={!enabled || !provider || !defaultModel || !defaultEffort}
            >
              保存默认设置
            </button>
          </div>
        </form>
        <form
          className="settings-inline-row"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              await call('provider.configure', { apiKey: key });
              setKey('');
            });
          }}
        >
          <label className="settings-field settings-field--grow">
            <span className="form-label">API Key</span>
            <input
              className="ui-control"
              type="password"
              aria-label="MiniMax API Key"
              autoComplete="off"
              placeholder="输入订阅 API Key"
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-sm btn-primary" disabled={!key.trim()}>
            保存凭据
          </button>
        </form>
        <NamedModelProfiles call={call} enabled={enabled} provider={provider} />
      </div>
    </details>
  );
  const archivedSection = project ? (
    <details className="section-card settings-card">
      <summary className="settings-card__summary">
        <div className="settings-card__heading">
          <span className="settings-card__title">归档会话</span>
          <span className="settings-card__desc">查看并恢复当前项目中已归档的历史研究会话</span>
        </div>
        <span className="badge">
          {archivedSessions.length ? `${archivedSessions.length} 条` : '历史记录'}
        </span>
      </summary>
      <div className="settings-card__body">
        <div className="ui-actions">
          <button
            type="button"
            className="btn btn-sm"
            disabled={!enabled}
            onClick={() => loadArchivedSessions(false)}
          >
            加载归档会话
          </button>
        </div>
        {archivedSessions.length > 0 ? (
          <ul className="archived-sessions-list settings-item-list">
            {archivedSessions.map((session) => (
              <li key={session.id} className="archived-session-row settings-item-row">
                <span className="archived-session-info">
                  <strong>{session.title}</strong>
                  <span className="settings-card__meta">{session.updatedAt}</span>
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!enabled}
                  onClick={() => restoreSession(session.id)}
                >
                  恢复
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {archivedCursor !== undefined ? (
          <div className="ui-actions">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!enabled || archivedLoading}
              aria-busy={archivedLoading || undefined}
              onClick={() => loadArchivedSessions(true)}
            >
              加载更多
            </button>
          </div>
        ) : null}
        {archivedError ? (
          <p className="business-error" role="alert">
            {archivedError}
          </p>
        ) : null}
      </div>
    </details>
  ) : null;
  const permission =
    project && project.id !== 'application' ? (
      <details className="section-card settings-card">
        <summary className="settings-card__summary">
          <div className="settings-card__heading">
            <span className="settings-card__title">项目权限与备份</span>
            <span className="settings-card__desc mono">{project.path}</span>
          </div>
          <span className={`badge${trust === 'trusted' ? ' badge--success' : ' badge--warn'}`}>
            {trust === 'trusted' ? '已信任' : '受限'}
          </span>
        </summary>
        <div className="settings-card__body">
          <p className="settings-hint-box">
            授权对象：{project.path}；外部接收方：MiniMax M Plan 中国区。
          </p>
          <div className="settings-toggle-group">
            <label className="setting-row setting-row--check">
              <input
                type="checkbox"
                checked={grants.trust === 'trusted'}
                onChange={(event) =>
                  setGrants((value) => ({
                    ...value,
                    trust: event.target.checked ? 'trusted' : 'restricted',
                  }))
                }
              />
              <span>信任项目（允许 Agent 读取、修改及外发项目材料）</span>
            </label>
            <label className="setting-row setting-row--check">
              <input
                type="checkbox"
                checked={grants.autoBackup}
                onChange={(event) =>
                  setGrants((value) => ({ ...value, autoBackup: event.target.checked }))
                }
              />
              <span>自动备份</span>
            </label>
          </div>
          <div className="ui-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                run(async () => {
                  await call('project.grant', { projectId: project.id, ...grants });
                })
              }
            >
              保存项目授权
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                run(async () => {
                  await call('project.backup', { projectId: project.id });
                  setBackups(await call('project.backups', { projectId: project.id }));
                })
              }
            >
              立即备份
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                run(async () => {
                  setBackups(await call('project.backups', { projectId: project.id }));
                })
              }
            >
              查看备份
            </button>
          </div>
          <label className="settings-field">
            <span className="form-label">独立恢复目录</span>
            <input
              className="ui-control"
              aria-label="独立恢复目录"
              placeholder="输入用于恢复副本的本地目录路径"
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
            />
          </label>
          {backups.length ? (
            <div className="settings-item-list">
              {backups.map((backup) => (
                <div key={backup.id} className="settings-item-row settings-backup-row">
                  <div className="settings-backup-row__top">
                    <span className="mono">{backup.createdAt}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!destination.trim()}
                      onClick={() =>
                        run(async () => {
                          onOpen(
                            await call('project.restore', {
                              projectId: project.id,
                              backupId: backup.id,
                              destination,
                            }),
                          );
                        })
                      }
                    >
                      恢复此副本
                    </button>
                  </div>
                  <details className="settings-inline-details">
                    <summary>备份范围</summary>
                    {backup.omitted.map((item) => (
                      <p key={item}>{item}</p>
                    ))}
                  </details>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </details>
    ) : null;
  return (
    <div className="settings-wrap">
      <div className="settings-container">
        <header className="settings-page-head">
          <div>
            <h2>工作台与项目配置</h2>
            <p className="settings-card__desc">
              管理默认模型与凭据、项目信任授权、自动备份及历史归档会话。
            </p>
          </div>
          <div className="settings-page-badges">
            <span className={`badge${provider?.configured ? ' badge--success' : ' badge--warn'}`}>
              {provider?.model ?? '未读取模型'}
            </span>
            {project && project.id !== 'application' ? (
              <span className={`badge${trust === 'trusted' ? ' badge--accent' : ' badge--warn'}`}>
                {project.name} · {trust === 'trusted' ? '已信任' : '受限'}
              </span>
            ) : null}
          </div>
        </header>
        {model}
        <fieldset className="settings-fieldset" disabled={!enabled}>
          {permission}
          {archivedSection}
          {error ? (
            <p className="business-error" role="alert">
              {error}
            </p>
          ) : null}
        </fieldset>
      </div>
    </div>
  );
}
