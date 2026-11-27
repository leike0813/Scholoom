import type { Message } from '@scholoom/protocol';
import { useState } from 'react';
import { instructionDraft } from '../workbench/drafts';
import { Workbench } from '../workbench/Workbench';

const MATERIALS = ['研究计划.md', '示例论文.pdf'] as const;
const INITIAL_STATE: {
  selectedMaterials: readonly string[];
  messages: readonly Message[];
} = {
  selectedMaterials: [MATERIALS[0]],
  messages: [],
};

export default function UiFoundationScenario() {
  const [state, setState] = useState(INITIAL_STATE);
  const [key] = useState(() => `sample:${crypto.randomUUID()}`);
  const [draft] = useState(() => instructionDraft(key));

  const send = async (text: string) => {
    const instruction = text.trim();
    if (!instruction) return;
    const common = {
      sessionId: key,
      state: 'complete' as const,
      createdAt: new Date().toISOString(),
      materials: [],
    };
    setState((current) => ({
      ...current,
      messages: [
        { ...common, id: crypto.randomUUID(), role: 'user', text: instruction },
        {
          ...common,
          id: crypto.randomUUID(),
          role: 'assistant',
          text: `示例响应\n材料：${current.selectedMaterials.join('、') || '未附加材料'}\n目标：把指令拆成可检验的子问题。\n证据：标出材料中的对应章节或页码。\n待确认：列出需要补充说明的部分。`,
        },
      ],
    }));
  };

  return (
    <Workbench
      session={{
        status: 'sample',
        initialTabs: [
          { id: 'library', title: '文献库', kind: 'library' },
          { id: 'reader', title: '阅读器', kind: 'reader' },
          { id: 'editor', title: '编辑器', kind: 'editor' },
        ],
        materials: MATERIALS,
        selectedMaterials: state.selectedMaterials,
        toggleMaterial: (name) => {
          setState((current) => ({
            ...current,
            selectedMaterials: current.selectedMaterials.includes(name)
              ? current.selectedMaterials.filter((item) => item !== name)
              : [...current.selectedMaterials, name],
          }));
        },
        agent: {
          key,
          sessionId: key,
          draft,
          messages: state.messages,
          send,
        },
        reset: () => setState(INITIAL_STATE),
      }}
    />
  );
}
