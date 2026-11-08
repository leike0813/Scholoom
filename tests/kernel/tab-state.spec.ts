import { expect, test } from '@playwright/test';
import {
  projectTarget,
  type ResourceTarget,
  resourceKey,
  sameResourceRef,
} from '../../apps/desktop/src/renderer/src/workbench/resource-controller.js';
import {
  normalizeLegacyTab,
  openResourceTab,
  type WorkbenchTabState,
} from '../../apps/desktop/src/renderer/src/workbench/tab-state.js';
import type { ResourceRef } from '../../packages/protocol/dist/index.js';

const project = (
  path: string,
  options: { fileId?: string; openMode?: 'preview' | 'permanent' } = {},
): ResourceTarget => ({
  locator: {
    source: 'project',
    projectId: 'project',
    ...(options.fileId ? { fileId: options.fileId } : {}),
    path,
  },
  name: path.split('/').at(-1) ?? path,
  ...(options.openMode ? { openMode: options.openMode } : {}),
});

const library = (
  attachmentId: string,
  materialVersionId: string,
  name: string,
): ResourceTarget => ({
  locator: { source: 'library', attachmentId, materialVersionId },
  name,
  originalName: name,
});

const empty: WorkbenchTabState = { groups: [], activeGroupId: null };

test('attachment tabs keep original, restored and unresolved library identities separate', () => {
  const legacy = {
    source: 'library' as const,
    attachmentId: 'same-attachment',
    materialVersionId: 'same-version',
  };
  const original = { ...legacy, libraryId: 'original' };
  const restored = { ...legacy, libraryId: 'restored' };
  const refs = [legacy, original, restored];
  let state = empty;
  const keys = new Set<string>();
  for (const ref of refs) {
    const target: ResourceTarget = { locator: ref, name: 'paper.pdf', openMode: 'permanent' };
    keys.add(resourceKey(target));
    state = openResourceTab(state, target);
  }
  expect(keys.size).toBe(3);
  expect(state.groups.flatMap((group) => group.tabs)).toHaveLength(3);
  expect(sameResourceRef(original, restored)).toBe(false);
});

const analysisRef: Extract<ResourceRef, { source: 'analysis' }> = {
  source: 'analysis',
  libraryId: 'library',
  analysisId: 'analysis',
  revision: 1,
  role: 'digest',
};

test('analysis resource identity and tab keys distinguish library, result, revision and role', () => {
  const original: ResourceTarget = { locator: analysisRef, name: 'digest.md' };
  expect(sameResourceRef(analysisRef, { ...analysisRef })).toBe(true);
  expect(projectTarget(original)).toBeUndefined();
  for (const change of [
    { libraryId: 'other-library' },
    { analysisId: 'other-analysis' },
    { revision: 2 },
    { role: 'score' as const },
  ]) {
    const ref = { ...analysisRef, ...change };
    expect(sameResourceRef(analysisRef, ref)).toBe(false);
    expect(sameResourceRef(ref, analysisRef)).toBe(false);
    expect(resourceKey({ ...original, locator: ref })).not.toBe(resourceKey(original));
    const opened = openResourceTab(openResourceTab(empty, original), {
      ...original,
      locator: ref,
    });
    expect(opened.groups[0]?.tabs).toHaveLength(2);
  }
  for (const ref of [
    { source: 'note', libraryId: analysisRef.libraryId, noteId: analysisRef.analysisId },
    { source: 'library', attachmentId: analysisRef.analysisId, materialVersionId: '1' },
    { source: 'render', projectId: analysisRef.libraryId, outputId: analysisRef.analysisId },
    { source: 'project', projectId: analysisRef.libraryId, fileId: analysisRef.analysisId },
  ] satisfies ResourceRef[]) {
    expect(sameResourceRef(analysisRef, ref)).toBe(false);
    expect(sameResourceRef(ref, analysisRef)).toBe(false);
  }
});

test('restored analysis tabs reopen the exact Markdown or JSON resource in their original group', () => {
  for (const [role, name] of [
    ['digest', 'digest.md'],
    ['score', 'score.json'],
  ] as const) {
    const target: ResourceTarget = {
      locator: { ...analysisRef, revision: 2, role },
      name,
      openMode: 'preview',
    };
    const opened = openResourceTab(empty, target);
    const tab = normalizeLegacyTab(JSON.parse(JSON.stringify(opened.groups[0]?.tabs[0])));
    expect(tab?.resource).toEqual(target);
    const restored: WorkbenchTabState = {
      activeGroupId: 'b',
      groups: [
        { id: 'a', tabs: tab ? [tab] : [], activeId: tab?.id ?? null },
        { id: 'b', tabs: [], activeId: null },
      ],
    };
    const reopened = openResourceTab(restored, { ...target, openMode: 'permanent' });
    expect(reopened.activeGroupId).toBe('a');
    expect(reopened.groups[0]?.tabs).toHaveLength(1);
    expect(reopened.groups[1]?.tabs).toHaveLength(0);
    expect(reopened.groups[0]?.tabs[0]).toMatchObject({
      kind: 'editor',
      editorMode: 'source',
      transient: false,
      resource: { locator: target.locator },
    });
    const closed = { ...restored, groups: [] };
    const openedAgain = openResourceTab(closed, target);
    expect(openedAgain.groups[0]?.tabs[0]?.resource?.locator).toEqual(target.locator);
  }
});

test('transient resources replace within the active group and dirty resources become permanent', () => {
  const first = openResourceTab(empty, project('first.md', { openMode: 'preview' }));
  const second = openResourceTab(first, project('second.md', { openMode: 'preview' }));
  expect(second.groups[0]?.tabs.map((tab) => tab.resource?.name)).toEqual(['second.md']);
  const third = openResourceTab(
    second,
    project('third.md', { openMode: 'preview' }),
    (target) => target.name === 'second.md',
  );
  expect(third.groups[0]?.tabs.map((tab) => [tab.resource?.name, tab.transient])).toEqual([
    ['second.md', false],
    ['third.md', true],
  ]);
});

test('stable project identity rebinds a path tab and activates its group', () => {
  const target = project('note.md');
  const state: WorkbenchTabState = {
    activeGroupId: 'b',
    groups: [
      { id: 'a', tabs: [], activeId: null },
      {
        id: 'b',
        activeId: 'old',
        tabs: [
          {
            id: 'old',
            title: 'note.md',
            kind: 'editor',
            resource: {
              ...target,
              locator: {
                source: 'project',
                projectId: 'project',
                path: 'note.md',
                fileId: 'stable-id',
              },
            },
          },
        ],
      },
    ],
  };
  const opened = openResourceTab(state, project('renamed.md', { fileId: 'stable-id' }));
  expect(opened.activeGroupId).toBe('b');
  expect(opened.groups[1]?.activeId).toBe('project:stable-id');
  expect(opened.groups[1]?.tabs).toMatchObject([
    {
      id: 'project:stable-id',
      title: 'renamed.md',
      resource: { locator: { fileId: 'stable-id', path: 'renamed.md' } },
    },
  ]);
});

test('library identity includes material version and format chooses reader or text editor', () => {
  const first = openResourceTab(empty, library('attachment', 'v1', 'paper.pdf'));
  const reopened = openResourceTab(first, library('attachment', 'v1', 'paper.pdf'));
  const nextVersion = openResourceTab(reopened, library('attachment', 'v2', 'paper.pdf'));
  const text = openResourceTab(nextVersion, library('notes', 'v1', 'notes.md'));
  expect(text.groups[0]?.tabs.map(({ resource, kind }) => [resource?.locator, kind])).toEqual([
    [library('attachment', 'v1', 'paper.pdf').locator, 'reader'],
    [library('attachment', 'v2', 'paper.pdf').locator, 'reader'],
    [library('notes', 'v1', 'notes.md').locator, 'editor'],
  ]);
  const renamed = openResourceTab(empty, {
    ...library('attachment', 'v1', 'Renamed.pdf'),
    originalName: 'paper.epub',
  });
  expect(renamed.groups[0]?.tabs[0]).toMatchObject({ kind: 'reader', title: 'Renamed.pdf' });
});

test('project document formats use readers while project text uses editor tabs', () => {
  const pdf = openResourceTab(empty, project('paper.pdf'));
  const epub = openResourceTab(pdf, project('book.epub'));
  const html = openResourceTab(epub, project('page.html'));
  const text = openResourceTab(html, project('draft.qmd'));
  const preview = openResourceTab(text, project('quick.md', { openMode: 'preview' }));
  expect(preview.groups[0]?.tabs.map(({ id, kind }) => [id, kind])).toEqual([
    ['project:paper.pdf', 'reader'],
    ['project:book.epub', 'reader'],
    ['project:page.html', 'reader'],
    ['project:draft.qmd', 'editor'],
    ['project:quick.md', 'editor'],
  ]);
  expect(preview.groups[0]?.tabs.at(-1)).toMatchObject({ editorMode: 'source', transient: true });
});

test('legacy target and material tabs normalize to resource locators', () => {
  expect(
    normalizeLegacyTab({
      id: 'old-file',
      title: 'note.md',
      kind: 'editor',
      target: { projectId: 'project', path: 'note.md', fileId: 'f1' },
    }),
  ).toMatchObject({
    resource: { locator: { source: 'project', projectId: 'project', fileId: 'f1' } },
  });
  expect(
    normalizeLegacyTab({
      id: 'old-reader',
      title: 'paper.pdf',
      kind: 'reader',
      material: { id: 'a1', materialVersionId: 'v1', name: 'paper.pdf' },
    }),
  ).toMatchObject({
    resource: {
      locator: { source: 'library', attachmentId: 'a1', materialVersionId: 'v1' },
    },
  });
});
