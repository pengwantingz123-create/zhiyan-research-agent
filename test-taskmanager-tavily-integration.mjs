import { TaskManager } from './src/core/TaskManager.js';
import { ToolSystem } from './src/tools/ToolSystem.js';

const tools = new ToolSystem({ tavilyApiKey: '' });

let tavilyCallCount = 0;

tools.tavilyClient = {
  search: async (query, options) => {
    tavilyCallCount++;

    return {
      success: true,
      type: 'search',
      query,
      results: [
        {
          title: 'RAG Architecture',
          url: 'https://example.com/rag',
          content: 'Mock evidence for integration testing.'
        }
      ],
      metadata: {
        resultCount: 1
      }
    };
  }
};

const manager = new TaskManager({}, {}, tools);

const result = await manager._performWebSearch(
  'RAG agent architecture',
  { maxResults: 5 }
);

console.log('========== REAL OBJECT INTEGRATION TEST ==========');
console.log('TAVILY CALL COUNT:', tavilyCallCount);
console.log('SUCCESS:', result.success);
console.log('RESULTS IS ARRAY:', Array.isArray(result.results));
console.log('RESULT COUNT:', result.results.length);
console.log('FIRST TITLE:', result.results[0]?.title);

if (
  tavilyCallCount !== 1 ||
  result.success !== true ||
  !Array.isArray(result.results) ||
  result.results.length !== 1
) {
  throw new Error('Real object integration test failed.');
}

console.log('INTEGRATION TEST PASSED');
