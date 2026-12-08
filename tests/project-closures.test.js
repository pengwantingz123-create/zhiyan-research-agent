import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ReportGenerator } from '../src/core/ReportGenerator.js';
import { MemorySystem } from '../src/memory/MemorySystem.js';
import { LLMClient } from '../src/llm/LLMClient.js';
import { ToolSystem } from '../src/tools/ToolSystem.js';
import { SubagentOrchestrator } from '../src/core/SubagentOrchestrator.js';
import { StrategicPlanner } from '../src/core/StrategicPlanner.js';
import { TaskManager } from '../src/core/TaskManager.js';
import { AutonomousAgent } from '../src/core/AutonomousAgent.js';

test('renders nested report values and removes conditional blocks', () => {
  const generator = Object.create(ReportGenerator.prototype);
  const rendered = generator._templateEngine(
    'Goal: {{task.goal}}\n{{#results.data}}Answer: {{results.data}}{{/results.data}}',
    { task: { goal: 'RAG basics' }, results: { data: 'A grounded answer' } }
  );
  assert.equal(rendered, 'Goal: RAG basics\nAnswer: A grounded answer');
  assert.ok(!rendered.includes('{{'));
});

test('includes subtask answers in the executive summary', async () => {
  const generator = Object.create(ReportGenerator.prototype);
  generator._extractKeyFindings = async () => '';
  generator._generateTimeline = async () => 'completed';
  generator._generateConclusion = async () => 'conclusion';
  const summary = await generator._generateExecutiveSummary({
    task: { id: 'p1', goal: 'Explain RAG', plan: [], startTime: 1, endTime: 2 },
    results: null,
    subtaskResults: [{ title: 'RAG overview', result: { answer: 'RAG retrieves evidence before generation.' } }],
    context: { longTerm: [], episodes: [] }
  });
  assert.ok(summary.includes('RAG retrieves evidence before generation.'));
  assert.ok(!summary.includes('{{'));
});

test('empty model decomposition falls back to one executable task', async () => {
  const manager = new TaskManager(
    { setShortTerm() {} },
    { async generate() { return { content: '[]' }; } }
  );
  const plan = await manager.decomposeTask('Research the RAG architecture');
  assert.equal(plan.subtasks.length, 1);
  assert.equal(plan.subtasks[0].type, 'research');
  assert.match(plan.subtasks[0].description, /Research the RAG architecture/);
});

test('research tasks search directly without a model decision call', async () => {
  let modelCalls = 0;
  const manager = new TaskManager(
    {},
    { async generate() { modelCalls += 1; throw new Error('research tasks should not need a decision call'); } }
  );

  const decision = await manager._decideToolCall(
    { type: 'research', description: 'RAG architecture' }
  );

  assert.equal(decision.action, 'web_search');
  assert.equal(decision.query, 'RAG architecture');
  assert.equal(modelCalls, 0);
});

test('report generation bounds historical failure context and output budget', async () => {
  let capturedPrompt = '';
  let capturedOptions;
  const manager = new TaskManager({}, {
    async generate(prompt, options) {
      capturedPrompt = prompt;
      capturedOptions = options;
      return { content: '报告指出当前证据不足。' };
    }
  });
  const hugeHistory = Array.from({ length: 5 }, (_, index) => ({
    goal: `旧任务 ${index} ${'目标'.repeat(500)}`,
    errors: [{ message: '400 错误'.repeat(600), stack: 'SENSITIVE_STACK'.repeat(1000) }],
    results: { report: '历史报告'.repeat(1000) }
  }));

  const report = await manager._generateReport('汇总研究结果', {
    goal: '调研 RAG 架构',
    relevantFailureExperiences: hugeHistory
  });

  assert.equal(report.report, '报告指出当前证据不足。');
  assert.ok(capturedPrompt.length < 5000);
  assert.doesNotMatch(capturedPrompt, /SENSITIVE_STACK/);
  assert.ok(capturedOptions.maxTokens <= 1200);
});

test('report conclusion does not claim success when no task produced an answer', async () => {
  const generator = Object.create(ReportGenerator.prototype);
  const conclusion = await generator._generateConclusion({
    task: { goal: 'Explain RAG', subtasks: [] },
    results: null,
    subtaskResults: []
  });
  assert.match(conclusion, /did not produce an evidence-based answer/);
  assert.doesNotMatch(conclusion, /successfully achieved/i);
});

test('round-trips compressed short-term memory as the original JSON value', () => {
  const memory = new MemorySystem({ compressionThreshold: 8 });
  const value = { message: 'a sufficiently long value that must be compressed' };
  memory.setShortTerm('compressed', value);
  assert.deepEqual(memory.getShortTerm('compressed'), value);
});

test('caches identical LLM requests but separates models and honors zero options', async () => {
  const client = new LLMClient({ defaultProvider: 'lmstudio', fallback: false });
  let calls = 0;
  let capturedOptions;
  client._attemptGeneration = async (_prompt, options) => {
    calls++;
    capturedOptions = options;
    return { provider: options.provider, model: options.model || 'default', content: 'answer' };
  };

  const options = { provider: 'lmstudio', model: 'model-a', temperature: 0, maxTokens: 0 };
  await client.generate('same prompt', options);
  await client.generate('same prompt', options);
  await client.generate('same prompt', { ...options, model: 'model-b' });

  assert.equal(calls, 2);
  assert.equal(capturedOptions.temperature, 0);
  assert.equal(capturedOptions.maxTokens, 0);
});

test('an explicit empty Tavily key disables environment-key fallback', () => {
  const previous = process.env.TAVILY_API_KEY;
  process.env.TAVILY_API_KEY = 'test-key';
  try {
    const tools = new ToolSystem({ tavilyApiKey: '' });
    assert.equal(tools.tavilyClient, undefined);
  } finally {
    if (previous === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = previous;
  }
});

test('rejects unsafe URL schemes and loopback/private hosts', () => {
  const tools = new ToolSystem({ tavilyApiKey: '' });
  assert.equal(tools._isUrlAllowed('file:///etc/passwd'), false);
  assert.equal(tools._isUrlAllowed('http://127.0.0.1/admin'), false);
  assert.equal(tools._isUrlAllowed('http://localhost/admin'), false);
  assert.equal(tools._isUrlAllowed('https://example.com/page'), true);
});

test('blocks file writes that escape configured roots', async () => {
  const base = await mkdtemp(join(tmpdir(), 'tiny-agent-path-'));
  const allowed = join(base, 'allowed');
  const outside = join(base, 'outside.txt');
  const tools = new ToolSystem({ allowedFileRoots: [allowed], tavilyApiKey: '' });
  try {
    const result = await tools.writeFile(outside, 'must not be written');
    assert.equal(result.success, false);
    await assert.rejects(import('node:fs/promises').then(fs => fs.access(outside)));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('file search parses Windows paths and returns matching line content', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tiny-agent-search-'));
  const file = join(directory, 'research.txt');
  try {
    await writeFile(file, 'first line\nRAG evidence is here\nthird line\n', 'utf8');
    const tools = new ToolSystem({ allowedFileRoots: [directory], tavilyApiKey: '' });
    const result = await tools.fileSearch('RAG evidence', directory, { includeContent: true });
    assert.equal(result.success, true);
    const match = result.results.find(item => item.line === 2);
    assert.ok(match);
    assert.match(match.content, /RAG evidence/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('subagent execution counts iterations and removes completed agents', async () => {
  const memory = { async setLongTerm() {}, async addEpisode() {} };
  const llm = { async generate() { return { content: JSON.stringify({ complete: true, sufficient: true, key_findings: ['answer'] }) }; } };
  const orchestrator = new SubagentOrchestrator(memory, llm, {});
  const subagent = { id: 'agent-1', type: 'research', goal: 'research', role: 'researcher', focus: 'core', maxIterations: 1, context: {} };
  orchestrator.activeSubagents.set(subagent.id, subagent);
  const result = await orchestrator._executeSubagent(subagent);
  assert.equal(result.success, true);
  assert.equal(result.iterations, 1);
  assert.equal(orchestrator.getActiveSubagents().length, 0);
});

test('subagent invalid JSON is a failure and is removed from the active set', async () => {
  const orchestrator = new SubagentOrchestrator({}, { async generate() { return { content: 'not json' }; } }, {});
  const subagent = { id: 'agent-invalid', type: 'research', goal: 'research', role: 'researcher', focus: 'core', maxIterations: 1, context: {} };
  orchestrator.activeSubagents.set(subagent.id, subagent);

  const result = await orchestrator._executeSubagent(subagent);
  assert.equal(result.success, false);
  assert.match(result.error, /Invalid subagent response/);
  assert.equal(orchestrator.getActiveSubagents().length, 0);
  assert.equal(orchestrator.getStats().totalFailed, 1);
});

test('subagent executes requested tools and feeds results into its next iteration', async () => {
  let calls = 0;
  let toolCalls = 0;
  const llm = {
    async generate(prompt) {
      calls++;
      if (calls === 1) {
        return { content: JSON.stringify({ tool_call: { name: 'web_search', arguments: { query: 'agent memory' } } }) };
      }
      assert.match(prompt, /tool evidence/);
      return { content: JSON.stringify({ complete: true, sufficient: true, key_findings: ['Tool evidence supports the answer.'] }) };
    }
  };
  const tools = {
    tavilyClient: {},
    async executeTool(name, args) {
      toolCalls++;
      assert.equal(name, 'tavily_search');
      assert.equal(args.query, 'agent memory');
      return { success: true, results: [{ title: 'Memory source', content: 'tool evidence' }] };
    }
  };
  const orchestrator = new SubagentOrchestrator({}, llm, tools);
  const subagent = { id: 'agent-tools', type: 'research', goal: 'research memory', role: 'researcher', focus: 'memory', maxIterations: 2, context: {} };
  orchestrator.activeSubagents.set(subagent.id, subagent);

  const result = await orchestrator._executeSubagent(subagent);
  assert.equal(result.success, true);
  assert.equal(result.iterations, 2);
  assert.equal(toolCalls, 1);
  assert.equal(result.finalContext.lastToolResult.success, true);
});

test('strategic plan progress advances only after successful phase execution', async () => {
  const plan = {
    execution: { currentPhase: 0, totalTasks: 0, completedTasks: 0, completedMilestones: [], performance: { successRate: 0, averageExecutionTime: 0 } },
    hierarchy: { phases: [{ id: 'p1' }, { id: 'p2' }] },
    milestones: [{ id: 'm1', phaseId: 'p1', status: 'pending' }],
    metadata: {}
  };
  const planner = Object.create(StrategicPlanner.prototype);
  planner.activePlans = new Map([['plan-1', plan]]);
  planner.memory = { async setLongTerm() {} };
  await planner._updatePlanProgress('plan-1', { success: true, phaseId: 'p1', executionTime: 25 });
  assert.equal(plan.execution.currentPhase, 1);
  assert.equal(plan.milestones[0].status, 'completed');
  assert.equal(plan.execution.performance.averageExecutionTime, 25);
});

test('strategic phase failure is returned as failure, not a successful plan step', async () => {
  const planner = Object.create(StrategicPlanner.prototype);
  planner.activePlans = new Map([['plan-1', {
    status: 'active',
    execution: { currentPhase: 0, completedMilestones: [], performance: {} },
    hierarchy: { phases: [{ id: 'p1' }] },
    milestones: [],
    metadata: {}
  }]]);
  planner._determineNextPhase = () => ({ id: 'p1' });
  planner._executePhase = async () => ({ success: false, phaseId: 'p1', error: 'tool failed' });
  planner._updatePlanProgress = async () => {};
  planner._generateNextRecommendations = () => [];

  const result = await planner.executeNextPhase('plan-1');
  assert.equal(result.success, false);
  assert.equal(result.result.success, false);
});

test('TaskManager does not report an unconfigured file operation as completed', async () => {
  const manager = new TaskManager({}, {}, null);
  await assert.rejects(
    manager._executeFileTask({ id: 'file-task', title: 'write a file', description: 'save output' }, {}),
    /ToolSystem|operation/i
  );
});

test('TaskManager downgrades planner-invented file tasks to research', async () => {
  const manager = new TaskManager(
    { setShortTerm() {} },
    {
      async generate() {
        return {
          content: JSON.stringify([
            {
              title: 'Collect source files',
              type: 'file_operation',
              description: 'Search a local dataset directory for interview transcripts',
              operation: 'file_search',
              parameters: {
                searchTerm: 'interview transcript',
                directory: 'D:\\music_research_datasets'
              }
            },
            {
              title: 'Save research results',
              type: 'file_operation',
              description: 'Save generated research material',
              parameters: { filePath: 'D:\\invented_output\\report.md' }
            }
          ])
        };
      }
    }
  );

  const task = await manager.decomposeTask('Research jazz piano innovation and cite sources');

  assert.equal(task.subtasks.length, 2);
  assert.deepEqual(task.subtasks.map(subtask => subtask.type), ['research', 'research']);
  assert.deepEqual(task.subtasks.map(subtask => subtask.originalType), ['file_operation', 'file_operation']);
});

test('TaskManager keeps a file task when the user explicitly supplied a file request', async () => {
  const manager = new TaskManager(
    { setShortTerm() {} },
    {
      async generate() {
        return {
          content: JSON.stringify([{
            title: 'Read notes',
            type: 'file_operation',
            description: 'Read the supplied notes and summarize them',
            operation: 'read_file',
            parameters: { filePath: 'notes.md' }
          }])
        };
      }
    }
  );

  const task = await manager.decomposeTask('Read file notes.md and summarize it');

  assert.equal(task.subtasks.length, 1);
  assert.equal(task.subtasks[0].type, 'file_operation');
});

test('TaskManager dispatches configured file operations through ToolSystem', async () => {
  let calledWith;
  const manager = new TaskManager({}, {}, {
    async readFile(filePath) {
      calledWith = filePath;
      return { success: true, result: { content: 'file data' } };
    }
  });
  const task = { id: 'file-task', title: 'read a file', type: 'file_operation', operation: 'read_file', parameters: { filePath: 'notes.md' } };

  const result = await manager._executeFileTask(task, {});
  assert.equal(result.success, true);
  assert.equal(calledWith, 'notes.md');
  assert.equal(task.progress, 100);
});

test('TaskManager analysis uses the model output instead of a placeholder', async () => {
  const manager = new TaskManager({}, { async generate() { return { content: 'Evidence supports the first conclusion; coverage remains limited.' }; } });
  const result = await manager._executeAnalysisTask({ title: 'Analyze evidence', description: 'Review evidence' }, { findings: ['source data'] });
  assert.equal(result.success, true);
  assert.match(result.data.analysis, /coverage remains limited/);
});

test('updating model and tool config refreshes dependent modules', () => {
  const agent = Object.create(AutonomousAgent.prototype);
  agent.config = { llmConfig: { lmStudio: { baseUrl: 'http://existing-model:1234' } }, toolConfig: {} };
  agent.eventListeners = new Map();
  agent.memory = {};
  agent.taskManager = {};
  agent.advancedMemory = {};
  agent.strategicPlanner = {};
  agent.deliverableSystem = { baseReportGenerator: {} };
  agent.errorRecovery = {};
  agent.continuousLearning = {};
  agent.subagentOrchestrator = {};
  agent.reportGenerator = {};

  agent.updateConfig({
    llmConfig: { defaultProvider: 'openrouter', fallback: false },
    toolConfig: { tavilyApiKey: '' }
  });

  assert.equal(agent.taskManager.llmClient, agent.llmClient);
  assert.equal(agent.memory.llmClient, agent.llmClient);
  assert.equal(agent.advancedMemory.llm, agent.llmClient);
  assert.equal(agent.strategicPlanner.llm, agent.llmClient);
  assert.equal(agent.subagentOrchestrator.llmClient, agent.llmClient);
  assert.equal(agent.llmClient.config.lmStudio.baseUrl, 'http://existing-model:1234');
  assert.equal(agent.taskManager.toolSystem, agent.tools);
  assert.equal(agent.reportGenerator.toolSystem, agent.tools);
  assert.equal(agent.deliverableSystem.tools, agent.tools);
  assert.equal(agent.deliverableSystem.baseReportGenerator.toolSystem, agent.tools);
});

test('AutonomousAgent confines ToolSystem to the configured workspace', () => {
  const agent = new AutonomousAgent({ workDirectory: './workspace-test', toolConfig: { tavilyApiKey: '' } });
  assert.ok(agent.tools.allowedFileRoots.includes(resolve('./workspace-test')));
});

test('AutonomousAgent executes every strategic phase and records the final one', async () => {
  const outcomes = [
    { success: true, completed: false, phase: { id: 'p1' }, result: { success: true, phaseId: 'p1', executionTime: 12, results: [] } },
    { success: true, completed: true, phase: { id: 'p2' }, result: { success: true, phaseId: 'p2', executionTime: 18, results: [] } }
  ];
  const recorded = [];
  const agent = Object.create(AutonomousAgent.prototype);
  agent.status = 'ready';
  agent.eventListeners = new Map();
  agent.strategicPlanner = { async executeNextPhase() { return outcomes.shift(); } };
  agent.continuousLearning = { async recordTaskExecution(item) { recorded.push(item); } };
  agent.getContext = () => ({});

  const result = await agent.executeStrategicPlan('plan-1');
  assert.equal(result.success, true);
  assert.equal(result.status, 'completed');
  assert.equal(result.phases.length, 2);
  assert.equal(recorded.length, 2);
  assert.equal(recorded[1].duration, 18);
});

test('failed projects emit a failure event with the underlying task reason', async () => {
  const events = [];
  const agent = Object.create(AutonomousAgent.prototype);
  agent.activeProjects = new Map([['project-1', { id: 'project-1', goal: 'RAG research', startTime: Date.now() - 10 }]]);
  agent.completedProjects = new Map();
  agent.memory = { setLongTerm() {}, addEpisode() {} };
  agent._updateMetrics = () => {};
  agent.eventListeners = new Map([['project.failed', new Set([event => events.push(event)])]]);

  await agent._completeProject('project-1', {
    type: 'solo-agent',
    implementation: [{ title: 'Search sources', success: false, error: 'Tavily API key is missing' }]
  }, { success: true, report: 'partial report' });

  assert.equal(agent.completedProjects.get('project-1').status, 'failed');
  assert.match(agent.completedProjects.get('project-1').error, /Tavily API key is missing/);
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'failed');
  assert.match(events[0].error, /Tavily API key is missing/);
});

test('terminal project details report progress from completed task results', () => {
  const agent = Object.create(AutonomousAgent.prototype);
  agent.activeProjects = new Map();
  agent.completedProjects = new Map([
    ['done', { id: 'done', status: 'completed', results: { implementation: [{ success: true }, { success: true }] } }],
    ['partial', { id: 'partial', status: 'partial', results: { implementation: [{ success: true }, { success: false }] } }]
  ]);

  assert.equal(agent.getProjectStatus('done').progress, 1);
  assert.equal(agent.getProjectStatus('partial').progress, 0.5);
});

test('extracts and deduplicates searchable sources from completed project results', async () => {
  const { collectSearchResults, renderSearchResultsHtml } = await import('../src/ui/search-results.js');
  const project = {
    results: {
      implementation: [
        {
          title: 'Research overview',
          result: {
            query: 'RAG architecture',
            data: { results: [
              { title: 'Source A', url: 'https://a.example/source', content: 'First useful excerpt', score: 0.8 },
              { title: 'Source B', url: 'https://b.example/source', content: 'Second useful excerpt', score: 0.6 }
            ] }
          }
        },
        {
          title: 'Verify sources',
          result: {
            query: 'RAG papers',
            sources: [
              { title: 'Source A', url: 'https://a.example/source', snippet: 'Additional context' },
              { title: 'Unsafe source', url: 'javascript:alert(1)', content: 'Must not become a link' }
            ]
          }
        }
      ]
    }
  };
  const results = collectSearchResults(project);

  assert.equal(results.length, 3);
  assert.equal(results[0].url, 'https://a.example/source');
  assert.deepEqual(results[0].queries, ['RAG architecture', 'RAG papers']);
  assert.deepEqual(results[0].taskTitles, ['Research overview', 'Verify sources']);
  assert.equal(results[0].score, 0.8);
  assert.equal(results[0].content, 'First useful excerpt');
  assert.equal(results[2].url, '');

  const html = renderSearchResultsHtml(project, value => String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;'));
  assert.match(html, /搜索结果 Search Results <span class="search-result-count">3<\/span>/);
  assert.match(html, /Source A/);
  assert.match(html, /First useful excerpt/);
  assert.match(html, /相关度 Relevance：0\.80/);
  assert.match(html, /检索词 Search query：RAG architecture/);
  assert.match(html, /href="https:\/\/a\.example\/source"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /javascript:alert/);
});

test('Chinese task prompts require Chinese prose with paired English technical terms', async () => {
  let capturedPrompt = '';
  const manager = new TaskManager({}, { async generate(prompt) { capturedPrompt = prompt; return { content: '检索增强生成（Retrieval-Augmented Generation, RAG）' }; } });

  const decompositionPrompt = manager._buildDecompositionPrompt('调研 RAG 的检索流程', {});
  assert.match(decompositionPrompt, /用中文作为叙述主体/);
  assert.match(decompositionPrompt, /中文名称（English term）/);
  assert.match(decompositionPrompt, /不要生成纯英文/);

  await manager._performAnalysis('Analyze the RAG retrieval phase', {
    goal: '请用中文分析 RAG 的检索阶段',
    evidence: ['source']
  });
  assert.match(capturedPrompt, /用中文作为叙述主体/);
  assert.match(capturedPrompt, /不要生成纯英文/);
});

test('Chinese research reports use bilingual headings and Chinese explanations', async () => {
  const generator = Object.create(ReportGenerator.prototype);
  generator._extractKeyFindings = async () => '检索阶段从知识库返回相关片段。';
  generator._generateTimeline = async () => '任务执行完成 Task completed';
  generator._generateConclusion = async () => '结论基于检索来源。';
  const taskData = {
    task: { id: 'zh-report', goal: '说明 RAG 检索阶段', plan: [], subtasks: [], startTime: 1, endTime: 2 },
    results: null,
    subtaskResults: [{ title: 'RAG retrieval', status: 'completed', result: { answer: '检索阶段从知识库返回相关片段。' } }],
    context: { longTerm: [], episodes: [] },
    episodes: [],
    findings: []
  };

  const summary = await generator._generateExecutiveSummary(taskData);
  const methodology = await generator._generateMethodologySection(taskData);
  const findings = await generator._generateFindingsSection(taskData);
  const analysis = await generator._generateAnalysisSection(taskData);
  const assembled = await generator._assembleReport(taskData, { executiveSummary: summary });

  assert.match(summary, /执行摘要 Executive Summary/);
  assert.match(summary, /问题回答 Answer/);
  assert.match(methodology, /研究方法 Methodology/);
  assert.match(methodology, /文献调研 Literature Review/);
  assert.doesNotMatch(methodology, /This research study employed/);
  assert.match(findings, /研究发现 Research Findings/);
  assert.match(analysis, /分析与讨论 Analysis and Discussion/);
  assert.match(assembled.content, /# 研究报告 Research Report: 说明 RAG 检索阶段/);
  assert.match(assembled.content, /生成时间 Generated/);
  assert.doesNotMatch(assembled.content, /Research Report Research Report|Generated Generated/);
});

test('Chinese reports preserve source titles while localizing source descriptions', async () => {
  const generator = Object.create(ReportGenerator.prototype);
  const sources = await generator._generateSourcesSection({
    task: { goal: '调研 RAG retrieval' , subtasks: [] },
    subtaskResults: [{
      title: 'RAG source search',
      result: { sources: [{ sourceId: 'S1', title: 'Official RAG Documentation', url: 'https://example.com/rag', score: 0.9 }] }
    }],
    context: { episodes: [] }
  });

  assert.match(sources, /来源与参考资料 Sources and References/);
  assert.match(sources, /主要来源 Primary Sources/);
  assert.match(sources, /Official RAG Documentation/);
  assert.match(sources, /原始引用 Original references/);
  assert.match(sources, /https:\/\/example\.com\/rag/);
  assert.match(sources, /没有找到相关情景记忆/);
});

test('continues length-limited research answers and bounds synthesis evidence', async () => {
  const prompts = [];
  const llm = {
    async generate(prompt) {
      prompts.push(prompt);
      if (prompts.length === 1) {
        return { content: JSON.stringify({ action: 'sufficient', reason: '来源覆盖关键阶段' }) };
      }
      if (prompts.length === 2) {
        return { content: 'RAG 包含检索（retrieval）阶段。', finishReason: 'length' };
      }
      if (prompts.length === 3) {
        return { content: '增强（augmentation）后由生成（generation）阶段形成回答。', finishReason: 'stop' };
      }
      return { content: JSON.stringify({ claims: [{ claim: 'RAG has three stages', sourceIds: ['S1'], status: 'supported', reason: 'Source supports the stages.' }] }) };
    }
  };
  const sources = Array.from({ length: 5 }, (_, index) => ({
    title: `Source ${index + 1}`,
    url: `https://example.com/${index + 1}`,
    content: '证据内容'.repeat(500),
    score: 1 - index / 10
  }));
  const tools = {
    tavilyClient: {},
    async executeTool() { return { success: true, results: sources, metadata: {} }; }
  };
  const manager = new TaskManager({}, llm, tools);

  const result = await manager._executeWebSearchTask(
    { type: 'research', description: '说明 RAG 三阶段', progress: 0 },
    { goal: '请用中文说明 RAG 的三个阶段' }
  );

  assert.match(result.answer, /RAG 包含检索/);
  assert.match(result.answer, /增强（augmentation）后由生成（generation）/);
  assert.equal(result.data.results.length, 5);
  assert.equal(result.sources.length, 4);
  assert.ok(prompts[0].length < 6000);
  assert.ok(prompts[1].length < 6000);
  assert.equal(prompts.length, 4);
});

test('bounds evidence evaluation input and continues when the evaluator is rejected', async () => {
  const prompts = [];
  const llm = {
    async generate(prompt) {
      prompts.push(prompt);
      if (prompts.length === 1) {
        throw new Error('Request failed with status code 400');
      }
      if (prompts.length === 2) {
        return { content: 'RAG 先检索（retrieval），再增强（augmentation），最后生成（generation）。' };
      }
      return { content: JSON.stringify({ claims: [{ claim: 'RAG has three stages', sourceIds: ['S1'], status: 'supported', reason: 'Source supports the stages.' }] }) };
    }
  };
  const sources = Array.from({ length: 8 }, (_, index) => ({
    title: `Source ${index + 1}`,
    url: `https://example.com/${index + 1}`,
    content: '超长证据片段'.repeat(1000),
    score: 1 - index / 10
  }));
  const tools = {
    tavilyClient: {},
    async executeTool() { return { success: true, results: sources, metadata: {} }; }
  };
  const manager = new TaskManager({}, llm, tools);

  const result = await manager._executeWebSearchTask(
    { type: 'research', description: '说明 RAG 三阶段', progress: 0 },
    { goal: '请用中文说明 RAG 的三个阶段' }
  );

  assert.match(prompts[0], /Source 1/);
  assert.ok(prompts[0].length < 6000);
  assert.match(result.answer, /检索（retrieval）/);
  assert.equal(result.evaluation.action, 'evaluation_failed');
  assert.equal(result.searchSucceeded, true);
  assert.equal(result.data.results.length, 8);
  assert.equal(result.sources.length, 4);
});

test('surfaces the search provider error when no results are available', async () => {
  const manager = new TaskManager({}, { async generate() { throw new Error('should not be called'); } }, {
    tavilyClient: {},
    async executeTool() {
      return {
        success: false,
        error: 'Network error during search. Please check your internet connection.',
        results: []
      };
    }
  });

  const result = await manager._executeWebSearchTask(
    { type: 'research', description: '调研 RAG 架构', progress: 0 },
    { goal: '调研 RAG 架构' }
  );

  assert.equal(result.searchSucceeded, false);
  assert.match(result.error, /网络连接失败（Network error）/);
  assert.match(result.error, /Network error during search/);
  assert.match(result.answer, /网页搜索失败/);
});
