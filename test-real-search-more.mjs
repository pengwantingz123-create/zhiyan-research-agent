
import { AutonomousAgent } from './src/core/AutonomousAgent.js';

const agent = new AutonomousAgent({
  llmConfig: {
    defaultProvider: 'lmstudio',
    fallback: false,
    lmStudio: {
      baseUrl: 'http://localhost:1234',
      model: 'qwen/qwen3-8b',
      timeout: 120000
    }
  }
});

let searchCallCount = 0;
const realSearch = agent.taskManager._performWebSearch.bind(agent.taskManager);

agent.taskManager._performWebSearch = async (query, input = {}) => {
  searchCallCount++;

  if (searchCallCount === 1) {
    return {
      tool: 'tavily_search',
      success: true,
      query,
      results: [{
        title: 'Basic RAG Introduction',
        url: 'https://example.com/basic-rag',
        content: 'RAG combines information retrieval with language model generation.'
      }]
    };
  }

  return await realSearch(query, input);
};

const task = {
  id: 'real-search-more-test',
  title: 'RAG Agent technical research',
  description: '?? RAG Agent ??????????? query rewriting?hybrid retrieval?reranking?retrieval evaluation ? multi-hop retrieval ????????????????',
  progress: 0
};

const result = await agent.taskManager._executeWebSearchTask(task, {
  maxResults: 3
});

console.log('\n========== REAL SEARCH_MORE TEST ==========');
console.log('SEARCH CALL COUNT:', searchCallCount);
console.log('EVALUATION:', JSON.stringify(result.evaluation, null, 2));
console.log('SEARCH ROUNDS:', JSON.stringify(result.searchRounds, null, 2));
console.log('FINAL ANSWER:\n', result.answer);
console.log('SOURCES:', JSON.stringify(result.sources, null, 2));
console.log('CITATION REVIEW:', JSON.stringify(result.citationReview, null, 2));

if (result.citationReview?.status !== 'completed') {
  throw new Error('Citation review did not complete successfully.');
}

if (!Array.isArray(result.citationReview.claims) ||
    result.citationReview.claims.length === 0) {
  throw new Error('Citation review returned no claims.');
}

const reviewSourceIds = new Set(result.sources.map(item => item.sourceId));

for (const claim of result.citationReview.claims) {
  if (!Array.isArray(claim.sourceIds)) {
    throw new Error('A reviewed claim has invalid sourceIds.');
  }

  const invalidIds = claim.sourceIds.filter(id => !reviewSourceIds.has(id));

  if (invalidIds.length > 0 || claim.invalidSourceIds?.length > 0) {
    throw new Error('Citation review contains invalid source references.');
  }

  if (!['supported', 'partially_supported', 'unsupported'].includes(claim.status)) {
    throw new Error('Citation review contains an unknown claim status.');
  }
}

console.log('CITATION REVIEW STRUCTURE VALIDATION: PASSED');

if (!Array.isArray(result.sources) || result.sources.length === 0) {
  throw new Error('Source list is missing or empty.');
}

if (result.sources.some((item, index) =>
  item.sourceId !== `S${index + 1}` ||
  !item.title ||
  !item.url
)) {
  throw new Error('Source list contains invalid IDs, titles, or URLs.');
}

console.log('SOURCE LIST VALIDATION: PASSED');
const citedIds = [...new Set(
  [...result.answer.matchAll(/\[(S\d+)\]/g)].map(match => match[1])
)];

const availableIds = new Set(result.sources.map(item => item.sourceId));
const invalidIds = citedIds.filter(id => !availableIds.has(id));

console.log('CITED SOURCE IDS:', JSON.stringify(citedIds));
console.log('INVALID CITATION IDS:', JSON.stringify(invalidIds));

if (citedIds.length === 0 || invalidIds.length > 0) {
  throw new Error('Answer contains missing or invalid source citations.');
}

console.log('CITATION ID VALIDATION: PASSED');



if (result.evaluation?.action !== 'search_more' || searchCallCount !== 2) {
  throw new Error('???????????????');
}

if (
  !result.answer.includes('additional search') &&
  !result.answer.includes('follow-up search') &&
  !result.answer.includes('?????') &&
  !result.answer.includes('????') &&
  !result.answer.includes('?????')
) {
  console.warn('WARNING: ?????????????????');
}

console.log('\nREAL SEARCH_MORE SYNTHESIS TEST COMPLETED');
