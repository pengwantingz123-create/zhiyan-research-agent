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

agent.tools.tavilyClient = {
  async search(query) {
    console.log('[Mock Tavily] Simulating search failure:', query);
    return {
      success: false,
      query,
      results: [],
      error: 'MOCK_SEARCH_SERVICE_UNAVAILABLE'
    };
  }
};

const taskId = 'execute-task-failure-test';
const task = {
  id: taskId,
  type: 'web_search',
  title: '测试搜索失败处理',
  goal: '调研 RAG Agent 的最新技术进展',
  description: '调研 RAG Agent 的最新技术进展',
  dependencies: [],
  errors: [],
  progress: 0,
  status: 'pending'
};

agent.taskManager.activeTasks.set(taskId, task);

let executionFailed = false;

try {
  await agent.taskManager.executeTask(taskId);
} catch (error) {
  executionFailed = true;
  console.log('[Expected Error]:', error.message);
}

const failedTask = agent.taskManager.completedTasks.get(taskId);
const memoryContext = agent.memory.retrieveContext(task.goal, {
  includeShortTerm: false,
  includeLongTerm: false,
  includeEpisodes: true
});

const failureEpisode = memoryContext.episodes?.find(
  item => item.episode?.taskId === taskId
);

console.log('\n========== FAILURE PATH VERIFICATION ==========');
console.log('EXECUTION FAILED:', executionFailed);
console.log('TASK STATUS:', failedTask?.status);
console.log('ERROR RECORDED:', Boolean(failedTask?.errors?.length));
console.log('ACTIVE TASK REMOVED:', !agent.taskManager.activeTasks.has(taskId));
console.log('FAILED TASK STORED:', agent.taskManager.completedTasks.has(taskId));
console.log('FAILURE EPISODE SAVED:', failureEpisode?.episode?.success === false);

const passed =
  executionFailed &&
  failedTask?.status === 'failed' &&
  Boolean(failedTask?.errors?.length) &&
  !agent.taskManager.activeTasks.has(taskId) &&
  failureEpisode?.episode?.success === false;

console.log('\n' + (passed
  ? 'EXECUTE TASK FAILURE TEST PASSED'
  : 'EXECUTE TASK FAILURE TEST FAILED'));

if (!passed) process.exitCode = 1;
