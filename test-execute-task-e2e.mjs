import { AutonomousAgent } from './src/core/AutonomousAgent.js';
import { mockResearchLLM } from './tests/mockResearchLLM.js';

const agent = new AutonomousAgent({
  workDirectory: './agent_workspace',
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

mockResearchLLM(agent);

let tavilyCallCount = 0;

agent.tools.tavilyClient = {
  async search(query) {
    tavilyCallCount++;
    console.log('\n[Mock Tavily] Search executed:', query);

    return {
      success: true,
      query,
      results: [{
        title: 'RAG Agent Architecture Overview',
        url: 'https://example.com/mock-rag-architecture',
        content: 'A RAG Agent typically contains an LLM reasoning module, retrieval module, tool execution layer, and memory component.'
      }],
      metadata: { resultCount: 1 }
    };
  }
};

const taskId = 'execute-task-e2e-test';

const task = {
  id: taskId,
  type: 'web_search',
  title: 'RAG Agent 架构调研',
  goal: '调研 RAG Agent 的系统架构与核心模块',
  description: '调研 RAG Agent 的系统架构与核心模块',
  dependencies: [],
  errors: [],
  progress: 0,
  status: 'pending'
};

agent.taskManager.activeTasks.set(taskId, task);

try {
  console.log('========== EXECUTE TASK END-TO-END TEST ==========');

  const result = await agent.taskManager.executeTask(taskId);

  const completedTask = agent.taskManager.completedTasks.get(taskId);
  const memoryContext = agent.memory.retrieveContext(task.goal, {
    includeShortTerm: false,
    includeLongTerm: false,
    includeEpisodes: true
  });

  console.log('\n========== VERIFICATION ==========');
  console.log('TAVILY CALL COUNT:', tavilyCallCount);
  console.log('RESULT SEARCH SUCCEEDED:', result.searchSucceeded);
  console.log('TASK STATUS:', completedTask?.status);
  console.log('TASK PROGRESS:', completedTask?.progress);
  console.log('RESULT SAVED:', Boolean(completedTask?.results?.answer));
  console.log('ACTIVE TASK REMOVED:', !agent.taskManager.activeTasks.has(taskId));
  console.log('COMPLETED TASK STORED:', agent.taskManager.completedTasks.has(taskId));
  console.log('MEMORY EPISODE COUNT:', memoryContext.episodes?.length ?? 'unavailable');
  console.log('\nFINAL ANSWER:\n', result.answer);

  const passed =
    tavilyCallCount === 1 &&
    result.searchSucceeded === true &&
    completedTask?.status === 'completed' &&
    completedTask?.progress === 100 &&
    Boolean(completedTask?.results?.answer) &&
    !agent.taskManager.activeTasks.has(taskId) &&
    agent.taskManager.completedTasks.has(taskId);

  console.log('\n' + (passed
    ? 'EXECUTE TASK END-TO-END TEST PASSED'
    : 'EXECUTE TASK END-TO-END TEST FAILED'));

  if (!passed) process.exitCode = 1;
} catch (error) {
  console.error('\nEND-TO-END TEST ERROR:', error);
  process.exitCode = 1;
}
