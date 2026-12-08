import { AutonomousAgent } from './src/core/AutonomousAgent.js';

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

try {
  if (!agent.tools.tavilyClient) {
    throw new Error('Tavily client was not initialized. Check TAVILY_API_KEY.');
  }

  const goal = '调研 RAG Agent 系统架构的核心模块及其作用';

  const taskPlan = await agent.taskManager._createTaskStructure(
    goal,
    [{
      title: 'Research RAG Agent architecture',
      type: 'web_search',
      description: goal,
      dependencies: [],
      priority: 'high'
    }],
    {}
  );

  const task = taskPlan.subtasks[0];

  console.log('\n========== REAL QWEN + REAL TAVILY TEST ==========');
  console.log('TASK ID:', task.id);
  console.log('LLM: qwen/qwen3-8b');
  console.log('SEARCH: Real Tavily API');

  const result = await agent.taskManager.executeTask(task.id, {
    goal,
    maxResults: 3
  });

  console.log('\n========== VERIFICATION ==========');
  console.log('TASK STATUS:', task.status);
  console.log('TASK PROGRESS:', task.progress);
  console.log('SEARCH SUCCEEDED:', result.searchSucceeded);
  console.log('SEARCH ROUNDS:', result.searchRounds);
  console.log('SEARCH QUERIES:', JSON.stringify(result.queries, null, 2));
  console.log('EVIDENCE EVALUATION:', JSON.stringify(result.evaluation, null, 2));
  console.log('DECISION ACTION:', result.decision?.action);
  console.log('GENERATED QUERY:', result.query);
  console.log('REAL RESULT COUNT:', result.data?.results?.length ?? 0);
  console.log('RESULT SAVED:', Boolean(task.results));

  console.log('\n========== REAL SEARCH SOURCES ==========');
  for (const item of result.data?.results || []) {
    console.log('-', item.title);
    console.log(' ', item.url);
  }

  console.log('\n========== QWEN FINAL ANSWER ==========');
  console.log(result.answer);

  if (
    task.status !== 'completed' ||
    result.searchSucceeded !== true ||
    !Array.isArray(result.data?.results) ||
    result.data.results.length === 0 ||
    !result.answer
  ) {
    throw new Error('Real Qwen + Tavily end-to-end verification failed.');
  }

  console.log('\nREAL QWEN + REAL TAVILY TEST PASSED');
} catch (error) {
  console.error('\nTEST FAILED:', error.message);
  process.exitCode = 1;
}
