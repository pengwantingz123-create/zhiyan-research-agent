import assert from 'node:assert/strict';
import { AutonomousAgent } from './src/core/AutonomousAgent.js';

const agent = Object.create(AutonomousAgent.prototype);

const events = [];
const executedTasks = [];

agent.eventListeners = new Map();

agent._emit = (eventName, payload) => {
  events.push({ eventName, payload });
};

agent.taskManager = {
  async executeTask(taskId) {
    executedTasks.push(taskId);

    if (taskId === 'failed-001') {
      return {
        success: false,
        error: 'Simulated business failure'
      };
    }

    if (taskId === 'success-001') {
      return {
        success: true,
        answer: 'Research completed'
      };
    }

    if (taskId === 'exception-001') {
      throw new Error('Simulated execution exception');
    }

    return {
      success: true,
      answer: 'Later task completed'
    };
  }
};

const taskPlan = {
  goal: 'Test subtask outcome propagation',
  subtasks: [
    { id: 'failed-001', title: 'Business failure' },
    { id: 'success-001', title: 'Normal success' },
    { id: 'exception-001', title: 'Execution exception' },
    { id: 'later-001', title: 'Continue after failure' }
  ]
};

const results = await agent._executeResearchPlan(taskPlan, 'project-test');

assert.equal(results.length, 4);
assert.equal(results[0].success, false);
assert.equal(results[0].result.error, 'Simulated business failure');

assert.equal(results[1].success, true);
assert.equal(results[1].result.answer, 'Research completed');

assert.equal(results[2].success, false);
assert.equal(results[2].error, 'Simulated execution exception');

assert.equal(results[3].success, true);
assert.deepEqual(executedTasks, [
  'failed-001',
  'success-001',
  'exception-001',
  'later-001'
]);

const failedEvents = events.filter(
  item => item.eventName === 'subtask.failed'
);
const completedEvents = events.filter(
  item => item.eventName === 'subtask.completed'
);

assert.equal(failedEvents.length, 2);
assert.equal(completedEvents.length, 2);
assert.equal(
  failedEvents[0].payload.subtask.id,
  'failed-001'
);
assert.equal(
  completedEvents[0].payload.subtask.id,
  'success-001'
);

console.log('BUSINESS FAILURE EVENT: PASSED');
console.log('SUCCESS EVENT: PASSED');
console.log('EXCEPTION EVENT: PASSED');
console.log('CONTINUE AFTER FAILURE: PASSED');
console.log('RESULT STATUS PROPAGATION: PASSED');
console.log('AUTONOMOUS AGENT FAILURE PROPAGATION TEST PASSED');
