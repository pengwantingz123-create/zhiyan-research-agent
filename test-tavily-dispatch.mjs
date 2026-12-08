import { ToolSystem } from './src/tools/ToolSystem.js';

const tools = new ToolSystem({ tavilyApiKey: '' });

// 测试一：没有 API Key 时正确失败
const failure = await tools.executeTool('tavily_search', {
  query: 'RAG agent architecture',
  maxResults: 5
});

console.log('========== FAILURE TEST ==========');
console.log('SUCCESS:', failure.success);
console.log('ERROR CODE:', failure.code);

// 测试二：模拟 Tavily 成功响应
tools.tavilyClient = {
  search: async (query, options) => ({
    success: true,
    type: 'search',
    query,
    results: [
      {
        title: 'RAG Architecture',
        url: 'https://example.com/rag',
        content: 'A mock search result for testing.'
      }
    ],
    metadata: {
      resultCount: 1
    }
  })
};

const success = await tools.executeTool('tavily_search', {
  query: 'RAG agent architecture',
  maxResults: 5
});

console.log('========== SUCCESS TEST ==========');
console.log('SUCCESS:', success.success);
console.log('RESULTS IS ARRAY:', Array.isArray(success.results));
console.log('RESULT COUNT:', success.results.length);
console.log('FIRST TITLE:', success.results[0]?.title);

if (
  failure.success !== false ||
  failure.code !== 'TAVILY_NOT_INITIALIZED' ||
  success.success !== true ||
  !Array.isArray(success.results) ||
  success.results.length !== 1
) {
  throw new Error('Tavily adapter test failed.');
}

console.log('ALL TESTS PASSED');
