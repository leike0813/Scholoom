import type { ModelServer, ModelServerOptions } from '../model-server.js';

type ObjectValue = Record<string, unknown>;
type Form = {
  paper_type_choices: Array<{ paper_type: string }>;
  dimension_reviews: Array<{ dimension_key: string }>;
  criterion_reviews: Array<{ criterion_key: string }>;
};
type Packet = {
  stage: string;
  context: { files: { scoring_review_draft_path: Form } };
};

function isObject(value: unknown): value is ObjectValue {
  return typeof value === 'object' && value !== null;
}

function textContent(content: unknown): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) =>
    isObject(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : [],
  );
}

function findPacket(messages: unknown[]): Packet | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!isObject(message) || message.role !== 'user') continue;
    const candidates = textContent(message.content);
    for (let candidate = candidates.length - 1; candidate >= 0; candidate -= 1) {
      const text = candidates[candidate];
      if (text === undefined) continue;
      try {
        const packet: unknown = JSON.parse(text);
        if (isObject(packet) && typeof packet.stage === 'string' && isObject(packet.context))
          return packet as Packet;
      } catch {
        // Only JSON human turns carry literature stage packets.
      }
    }
  }
  return undefined;
}

function contentBlocks(messages: unknown[]): ObjectValue[] {
  return messages.flatMap((message) =>
    isObject(message) && Array.isArray(message.content) ? message.content.filter(isObject) : [],
  );
}

function hasSubmittedResult(messages: unknown[]): boolean {
  const blocks = contentBlocks(messages);
  const callIds = new Set(
    blocks.flatMap((block) =>
      block.type === 'tool_use' &&
      block.name === 'submit_literature_analysis' &&
      typeof block.id === 'string'
        ? [block.id]
        : [],
    ),
  );
  return blocks.some(
    (block) =>
      block.type === 'tool_result' &&
      typeof block.tool_use_id === 'string' &&
      callIds.has(block.tool_use_id),
  );
}

/** Synthetic scoring form response; it makes no claim about the analyzed literature. */
export function literatureScoringResponse(
  model: ModelServer,
): NonNullable<ModelServerOptions['respond']> {
  return () => {
    const messages = model.requests.at(-1)?.messages;
    if (!Array.isArray(messages)) return undefined;
    if (hasSubmittedResult(messages)) return { text: '评分结果已提交。' };

    const packet = findPacket(messages);
    if (packet?.stage !== 'persist_literature_score') return undefined;
    const form = packet.context.files.scoring_review_draft_path;
    const selected =
      form.paper_type_choices.find((choice) => choice.paper_type === 'other') ??
      form.paper_type_choices[0];
    if (!selected) throw new Error('Scoring form has no paper type choices');

    const edits = {
      selected_paper_type: selected.paper_type,
      paper_type_reason: 'Synthetic scoring fixture with no empirical evidence.',
      dimension_reviews: form.dimension_reviews.map((dimension) => ({
        dimension_key: dimension.dimension_key,
        confidence: 0.5,
        summary: 'Limited synthetic evidence.',
      })),
      criterion_reviews: form.criterion_reviews.map((criterion) => ({
        criterion_key: criterion.criterion_key,
        applicable: true,
        score: 0,
        reason: 'The synthetic source provides no evidence for this criterion.',
        evidence_quotes: [],
      })),
    };
    return {
      tool: { name: 'submit_literature_analysis', input: { payload: JSON.stringify(edits) } },
    };
  };
}

export const literatureAnalysisSource =
  '# Synthetic paper\n## Introduction\nWe describe a method without empirical evaluation, following prior work [1].\n## References\n[1] Alice Example (2024). A synthetic prior method. Synthetic Journal 1:1-2.\n';

/** Predetermined semantic answers for the explicitly synthetic source above. */
export function literatureAnalysisResponse(
  model: ModelServer,
): NonNullable<ModelServerOptions['respond']> {
  return (input) => {
    const messages = model.requests.at(-1)?.messages;
    if (!Array.isArray(messages)) throw new Error('Missing literature model messages');
    if (hasSubmittedResult(messages)) return { text: 'Synthetic stage submitted.' };
    const packet = findPacket(messages);
    if (!packet) throw new Error('Missing literature stage packet');
    const context = packet.context as unknown as ObjectValue;
    let payload: ObjectValue;
    if (packet.stage === 'persist_literature_score') return literatureScoringResponse(model)(input);
    if (packet.stage === 'persist_analysis_plan')
      payload = {
        outline_nodes: [
          {
            node_id: 'n1',
            heading_level: 1,
            title: 'Synthetic paper',
            line_start: 1,
            line_end: 3,
            parent_node_id: null,
            metadata: {},
          },
        ],
        references_scope: { section_title: 'References', line_start: 4, line_end: 5, metadata: {} },
        citation_scope: {
          section_title: 'Introduction',
          line_start: 2,
          line_end: 3,
          metadata: {
            selection_reason: 'The explicit synthetic introduction cites prior work.',
            covered_sections: ['Introduction'],
          },
        },
        source_identity: null,
        literature_matching_metadata: {
          schema: 'literature_matching_metadata.v1',
          key_terms: ['synthetic method'],
          methods: ['method'],
          problems: ['empirical evaluation'],
          datasets: [],
          exclude_terms: [],
        },
      };
    else if (packet.stage === 'persist_digest')
      payload = {
        digest_slots: {
          tldr: {
            paragraphs: [
              'Synthetic paper describes a method without empirical evaluation and cites one prior work.',
            ],
          },
          research_question_and_contributions: {
            research_question: 'The synthetic source states no research question.',
            contributions: ['It describes a method without empirical evaluation.'],
          },
          method_highlights: {
            items: ['The method follows the cited prior work; no details are provided.'],
          },
          key_results: { items: ['No empirical results are reported.'] },
          limitations_and_reproducibility: {
            items: ['The method has no empirical evaluation or reproducibility details.'],
          },
        },
        section_summaries: [
          {
            source_heading: 'Synthetic paper',
            items: ['The synthetic source cites prior work and describes no evaluation.'],
          },
        ],
        representative_image: { status: 'none' },
      };
    else if (packet.stage === 'persist_references:reference_reviews') {
      const batch = context.batch as ObjectValue;
      const packages = batch.reference_review_packages as ObjectValue[];
      payload = {
        reference_reviews: packages.map((item) => {
          const candidate = (item.parse_candidates as ObjectValue[])[0];
          if (!candidate) throw new Error('Synthetic reference requires a source parse candidate');
          return {
            reference_key: item.reference_key,
            selected_parse_pattern: candidate.selected_parse_pattern,
            reuse_prepared_authors: true,
            title: 'A synthetic prior method',
            publication_year: 2024,
            review_notes: 'The explicit synthetic reference identifies Alice Example (2024).',
          };
        }),
      };
    } else if (packet.stage === 'persist_references:metadata_evidence_reviews') {
      const batch = context.batch as ObjectValue;
      payload = {
        metadata_evidence_reviews: (batch.metadata_evidence_packages as ObjectValue[]).map(
          (item) => ({
            reference_key: item.reference_key,
            status: 'fields_extracted',
            metadata: { publicationTitle: 'Synthetic Journal', volume: '1', pages: '1-2' },
            evidence_note: 'The synthetic reference explicitly states Synthetic Journal 1:1-2.',
          }),
        ),
      };
    } else if (packet.stage === 'persist_citation_analysis:citation_semantic_reviews') {
      const batch = context.batch as ObjectValue;
      payload = {
        citation_semantic_reviews: (batch.citation_work_packages as ObjectValue[]).map((item) => ({
          citation_work_key: item.citation_work_key,
          topic: 'Synthetic prior method',
          usage: 'The synthetic source states that its method follows this prior work.',
          role_in_context: 'Prior method',
          keywords: ['synthetic method'],
          summary: 'Only the explicit source citation context is assessed.',
        })),
      };
    } else if (packet.stage === 'persist_citation_analysis:global')
      payload = {
        summary: 'The synthetic introduction cites one prior method without evaluation.',
        timeline_summaries: {
          early: '',
          middle: '',
          recent: 'A single synthetic prior method is cited.',
        },
      };
    else throw new Error(`Unexpected synthetic stage: ${packet.stage}`);
    return {
      tool: { name: 'submit_literature_analysis', input: { payload: JSON.stringify(payload) } },
    };
  };
}
