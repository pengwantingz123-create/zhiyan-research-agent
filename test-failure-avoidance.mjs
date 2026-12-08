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
          query: 'RAG alternative search strategy',
          reason: 'Try an alternative search query.'
        })
      };
    }

    return { content: 'Mock research synthesis completed.' };
  }
};

const mockTools = {
  async executeTool() {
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

const prompt = prompts[0] || '';

console.log('\n========== FAILURE AVOIDANCE TEST ==========');
console.log('HAS FAILURE EXPERIENCE:', prompt.includes('Mock previous search failure'));
console.log('HAS REVIEW INSTRUCTION:', prompt.includes('Review relevantFailureExperiences'));
console.log('HAS AVOID INSTRUCTION:', prompt.includes('Avoid repeating a search strategy'));
console.log('HAS ENVIRONMENT INSTRUCTION:', prompt.includes('search services'));
console.log('HAS IRRELEVANCE GUARD:', prompt.includes('irrelevant to the current task'));
console.log('LLM CALLS:', prompts.length);
console.log('TASK STATUS:', task.status);
console.log('DECISION QUERY:', JSON.parse(prompt.match(/\{[^{}]*\}/)?.[0] || '{}').query || 'See mock response');
