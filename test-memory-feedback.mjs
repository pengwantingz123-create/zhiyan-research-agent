import { MemorySystem } from './src/memory/MemorySystem.js';
import { TaskManager } from './src/core/TaskManager.js';

const memory = new MemorySystem({ llmClient: null });

memory.addEpisode({
  type: 'task_failure',
  taskId: 'previous-failure',
  goal: '调研 RAG 最新发展',
  errors: [{ message: 'Mock previous search failure' }],
  results: { error: 'Search service unavailable' },
  startTime: Date.now() - 2000,
  endTime: Date.now() - 1000,
  success: false
});

const prompts = [];

const mockLLM = {
  async generate(prompt) {
    prompts.push(prompt);

    if (prompts.length === 1) {
      return {
        content: JSON.stringify({
          action: 'web_search',
          query: 'RAG latest developments',
          reason: 'The task requires current research.'
        })
      };
    }

    return {
      content: 'Mock research synthesis completed.'
    };
  }
};

const mockTools = {
  async executeTool(name, params) {
    return {
      success: true,
      results: [{
        title: 'Mock RAG Research',
        snippet: 'Mock search result',
        url: 'https://example.com'
      }]
    };
  }
};

const manager = new TaskManager(memory, mockLLM, mockTools);

const task = {
  id: 'new-task',
  goal: '调研 RAG 最新发展',
  description: '调研 RAG 最新发展',
  type: 'web_search',
  status: 'planned',
  dependencies: [],
  errors: []
};

manager.activeTasks.set(task.id, task);

await manager.executeTask(task.id);

console.log('\n========== MEMORY FEEDBACK TEST ==========');
console.log('LLM CALLS:', prompts.length);
console.log(
  'PROMPT HAS FAILURE EXPERIENCE:',
  prompts[0]?.includes('Mock previous search failure')
);
console.log(
  'PROMPT HAS FAILURE FIELD:',
  prompts[0]?.includes('relevantFailureExperiences')
);
console.log(
  'PROMPT HAS PREVIOUS TASK:',
  prompts[0]?.includes('调研 RAG 最新发展')
);
console.log('TASK STATUS:', task.status);
