import assert from 'node:assert/strict';
import { TaskManager } from './src/core/TaskManager.js';

const longTerm = new Map();
const episodes = [];

const memorySystem = {
  setLongTerm(key, value, options) {
    longTerm.set(key, { value, options });
  },
  addEpisode(episode) {
    episodes.push(episode);
  }
};

const manager = new TaskManager(memorySystem, {}, null);

// Case 1: explicit business failure
const failedTask = {
  id: 'failure-001',
  type: 'research',
  goal: 'Test failed task persistence',
  startTime: Date.now(),
  progress: 50
};

manager.activeTasks.set(failedTask.id, failedTask);

await manager._completeTask(failedTask.id, {
  success: false,
  error: 'Simulated task failure'
});

assert.equal(failedTask.status, 'failed');
assert.equal(longTerm.has('failed_task_failure-001'), true);
assert.equal(longTerm.has('completed_task_failure-001'), false);
assert.equal(
  longTerm.get('failed_task_failure-001').value.error,
  'Simulated task failure'
);
assert.equal(episodes.at(-1).type, 'task_failure');
assert.equal(episodes.at(-1).success, false);
assert.equal(manager.activeTasks.has(failedTask.id), false);

// Case 2: legacy result without success field remains successful
const successfulTask = {
  id: 'success-001',
  type: 'research',
  goal: 'Test legacy success compatibility',
  startTime: Date.now(),
  progress: 50
};

manager.activeTasks.set(successfulTask.id, successfulTask);

await manager._completeTask(successfulTask.id, {
  answer: 'Legacy result'
});

assert.equal(successfulTask.status, 'completed');
assert.equal(longTerm.has('completed_task_success-001'), true);
assert.equal(longTerm.has('failed_task_success-001'), false);
assert.equal(episodes.at(-1).type, 'task_completion');
assert.equal(episodes.at(-1).success, true);

console.log('FAILED TASK STATUS: PASSED');
console.log('FAILED TASK MEMORY: PASSED');
console.log('FAILURE EPISODE: PASSED');
console.log('LEGACY SUCCESS COMPATIBILITY: PASSED');
console.log('TASK MANAGER FAILURE STATE TEST PASSED');
