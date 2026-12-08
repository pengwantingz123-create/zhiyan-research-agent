import assert from 'node:assert/strict';
import { TaskManager } from './src/core/TaskManager.js';

const unsupportedAnswer = 'The system achieves 99% accuracy.';
const firstRevision = 'The system is highly accurate, according to the source.';
const revisedAnswer = 'The supplied source describes retrieving relevant documents and generating an answer; it does not report an accuracy value.';
const prompts = [];
const responses = [
  { content: JSON.stringify({ action: 'web_search', query: 'RAG architecture', reason: 'Need current evidence' }) },
  { content: JSON.stringify({ action: 'sufficient', reason: 'The source covers the architecture' }) },
  { content: unsupportedAnswer },
  { content: JSON.stringify({ claims: [{
    claim: 'The system achieves 99% accuracy',
    sourceIds: [],
    status: 'unsupported',
    reason: 'The retrieved source does not report an accuracy value.'
  }] }) },
  { content: firstRevision },
  { content: JSON.stringify({ claims: [{
    claim: 'The system is highly accurate',
    sourceIds: [],
    status: 'unsupported',
    reason: 'The source provides no accuracy evidence.'
  }] }) },
  { content: revisedAnswer },
  { content: JSON.stringify({ claims: [{
    claim: 'The source describes retrieving documents and generating answers',
    sourceIds: ['S1'],
    status: 'supported',
    reason: 'The cited source directly describes both steps.'
  }] }) }
];

const manager = new TaskManager({}, {
  async generate(prompt) {
    prompts.push(prompt);
    return responses.shift();
  }
}, {
  tavilyClient: {},
  async executeTool() {
    return {
      success: true,
      results: [{
        title: 'RAG Architecture',
        url: 'https://example.com/rag',
        content: 'The system retrieves relevant documents and uses a language model to generate an answer.'
      }]
    };
  }
});

const task = {
  id: 'citation-revision-test',
  title: 'Research RAG architecture',
  description: 'Research RAG architecture',
  progress: 0
};

const result = await manager._executeWebSearchTask(task, { goal: task.description, maxResults: 1 });

assert.equal(result.answer, revisedAnswer);
assert.equal(result.citationReview.overallStatus, 'all_supported');
assert.match(prompts[4], /99% accuracy/);
assert.match(prompts[4], /unsupported/i);
assert.match(prompts[6], /highly accurate/i);
assert.match(prompts[7], /retrieving relevant documents and generating an answer/i);
assert.equal(responses.length, 0);

console.log('CITATION-DRIVEN ANSWER REVISION TEST PASSED');
