import { TaskManager } from './src/core/TaskManager.js';

async function test(useTavily) {
  let calledTool = null;

  const mockToolSystem = {
    tavilyClient: useTavily ? {} : null,
    executeTool: async (toolName, params) => {
      calledTool = toolName;
      return {
        success: true,
        results: [{ title: 'Mock result' }],
        query: params.query
      };
    }
  };

  const manager = new TaskManager({}, {}, mockToolSystem);

  const result = await manager._performWebSearch('RAG agent architecture', {
    maxResults: 5
  });

  const expected = useTavily ? 'tavily_search' : 'web_search';

  console.log(`Tavily initialized: ${useTavily}`);
  console.log(`Expected tool: ${expected}`);
  console.log(`Actual tool: ${calledTool}`);

  if (calledTool !== expected || result.success !== true) {
    throw new Error(`Tool selection test failed: ${expected}`);
  }
}

await test(false);
await test(true);

console.log('ALL TASKMANAGER TOOL SELECTION TESTS PASSED');
