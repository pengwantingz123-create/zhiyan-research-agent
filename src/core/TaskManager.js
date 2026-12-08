import { v4 as uuidv4 } from 'uuid';

function languageGuidance(text) {
  if (/\p{Script=Han}/u.test(String(text || ''))) {
    return [
      '语言要求（必须遵守）：用户使用中文提问，请用中文作为叙述主体。',
      '技术表达采用中英混合：重要技术术语首次出现时必须采用“中文名称（English term）”格式；不要把核心术语全部翻译成中文后省略英文原词。',
      '标题、说明、分析、结论和建议都要使用中文，不要生成纯英文或以英文为主的段落。',
      '来源网页标题及引用原文保留原文，并可补充中文释义。'
    ].join('\n');
  }

  return 'Language requirement: Respond in English, keeping established technical terms and proper names in their standard form.';
}

function compactPromptContext(input = {}, maxChars = 4000) {
  const compact = (value, key = '', depth = 0) => {
    if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const limit = key === 'goal' ? 600 : key === 'message' ? 300 : 500;
      return value.length > limit ? `${value.slice(0, limit)}…[truncated]` : value;
    }
    if (depth >= 4) return '[nested context omitted]';
    if (Array.isArray(value)) return value.slice(0, 4).map(item => compact(item, '', depth + 1));
    if (typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(([childKey]) => !['stack', 'rawStack', 'debugTrace'].includes(childKey))
          .slice(0, 8)
          .map(([childKey, childValue]) => [childKey, compact(childValue, childKey, depth + 1)])
      );
    }
    return String(value).slice(0, 200);
  };

  let serialized = JSON.stringify(compact(input), null, 2);
  if (serialized.length <= maxChars) return serialized;

  serialized = JSON.stringify({
    goal: String(input.goal || '').slice(0, 500),
    contextSummary: `${serialized.slice(0, maxChars - 180)}…[context truncated]`
  }, null, 2);
  return serialized;
}

function parseCitationReviewResponse(value) {
  const text = String(value || '').replace(/^\uFEFF/, '');

  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < text.length; index++) {
      const character = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === '{') depth++;
      else if (character === '}' && --depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, index + 1));
          const claims = Array.isArray(parsed) ? parsed : parsed?.claims;
          if (Array.isArray(claims)) return { claims };
        } catch {
          break;
        }
      }
    }
  }

  return null;
}

async function requestCitationReview(llmClient, answer, task, input, numberedEvidence) {
  const newline = String.fromCharCode(10);
  const reviewPrompt = [
    '/no_think',
    'You are an evidence verification reviewer.',
    languageGuidance((task.description || task.goal || task.title || '') + newline + (input.goal || '')),
    'Review the factual claims in the answer against the supplied numbered sources.',
    'A source supports a claim only when its content directly provides relevant evidence. Topic similarity alone is not sufficient.',
    'Do not generalize a single study or source into a universal conclusion.',
    'Classify each important factual claim as supported, partially_supported, or unsupported.',
    'Use only source IDs that exist in the supplied evidence. If no source supports a claim, use an empty sourceIds array and unsupported.',
    'Return strict JSON only in this format: {"claims":[{"claim":"...","sourceIds":["S1"],"status":"supported|partially_supported|unsupported","reason":"..."}]}.',
    'Return at most 12 important factual claims and keep each reason to one short sentence.',
    '',
    'ANSWER:',
    answer,
    '',
    'NUMBERED SOURCES:',
    JSON.stringify(numberedEvidence, null, 2)
  ].join(newline);

  let response = await llmClient.generate(reviewPrompt, { temperature: 0, maxTokens: 1400 });
  let parsed = parseCitationReviewResponse(response?.content);
  if (!parsed) {
    const malformedOutput = String(response?.content || '').slice(0, 5000);
    const repairPrompt = [
      '/no_think',
      'Your previous citation review could not be parsed as JSON.',
      'Repair its JSON format only. Preserve the claims and judgments; do not add facts or sources.',
      'Return one JSON object only with this structure: {"claims":[{"claim":"...","sourceIds":["S1"],"status":"supported","reason":"..."}]}.',
      'Keep at most 12 claims and each reason to one short sentence.',
      'Previous output:',
      malformedOutput || '[empty response]'
    ].join(newline);
    response = await llmClient.generate(repairPrompt, { temperature: 0, maxTokens: 1000 });
    parsed = parseCitationReviewResponse(response?.content);
  }

  if (!parsed) throw new Error('Citation review returned invalid JSON after one repair attempt.');

  const validSourceIds = new Set(numberedEvidence.map(item => item.sourceId));
  return {
    status: 'completed',
    claims: parsed.claims.map(value => {
      const claim = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      const sourceIds = Array.isArray(claim.sourceIds) ? claim.sourceIds : [];
      const invalidSourceIds = sourceIds.filter(id => !validSourceIds.has(id));
      let status = ['supported', 'partially_supported', 'unsupported'].includes(claim.status)
        ? claim.status
        : 'unsupported';
      if (invalidSourceIds.length > 0) status = 'invalid_reference';
      else if (sourceIds.length === 0) status = 'unsupported';
      return {
        claim: String(claim.claim || ''),
        sourceIds,
        status,
        reason: String(claim.reason || ''),
        invalidSourceIds
      };
    })
  };
}

export class TaskManager {
  constructor(memorySystem, llmClient, toolSystem = null) {
    this.memorySystem = memorySystem;
    this.llmClient = llmClient;
    this.toolSystem = toolSystem;
    this.activeTasks = new Map();
    this.taskQueue = [];
    this.taskDependencies = new Map();
    this.completedTasks = new Map();
    this.maxConcurrency = 3;
  }

  // Main task decomposition and planning
  async decomposeTask(goal, context = {}) {
    const decompositionPrompt = this._buildDecompositionPrompt(goal, context);

    try {
      const response = await this.llmClient.generate(decompositionPrompt, {
        temperature: 0.3,
        maxTokens: 2000
      });

      const parsedPlan = this._parseTaskPlan(response?.content);
      const plan = this._normalizePlannedTasks(goal, parsedPlan, context);
      if (!Array.isArray(plan) || plan.length === 0) {
        throw new Error('Task decomposition returned no actionable subtasks');
      }
      return await this._createTaskStructure(goal, plan, context);
    } catch (error) {
      console.error('Task decomposition failed:', error);
      return this._createFallbackTask(goal, context);
    }
  }

  // Task execution orchestration
  async executeTask(taskId, input = {}) {
    const task = this.activeTasks.get(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    // Set task to in_progress
    task.status = 'in_progress';
    task.startTime = Date.now();
    task.progress = 0;

    try {

// Check dependencies
await this._checkDependencies(task);

// Retrieve relevant historical failure experiences
const memoryContext = this.memorySystem.retrieveContext(
  task.goal || task.description || '',
  {
    includeShortTerm: false,
    includeLongTerm: false,
    includeEpisodes: true
  }
);

input = {
  ...input,
  relevantFailureExperiences: memoryContext.episodes
    .filter(item => item.episode?.success === false)
    .slice(0, 3)
    .map(item => ({
      goal: item.episode.goal,
      errors: item.episode.errors,
      results: item.episode.results,
      similarity: item.similarity
    }))
};

// Execute based on task type
let result;

      switch (task.type) {
        case 'research':
          result = await this._executeResearchTask(task, input);
          break;
        case 'file_operation':
          result = await this._executeFileTask(task, input);
          break;
        case 'web_search':
          result = await this._executeWebSearchTask(task, input);
          break;
        case 'report_generation':
          result = await this._executeReportTask(task, input);
          break;
        case 'analysis':
          result = await this._executeAnalysisTask(task, input);
          break;
        default:
          result = await this._executeGenericTask(task, input);
      }

      // Reject explicitly failed tool or task results.
      if (result?.success === false || result?.searchSucceeded === false) {
        throw new Error(
          result.error ||
          result.answer ||
          'Task execution failed: no usable result was produced.'
        );
      }

      // Complete the task
      await this._completeTask(taskId, result);
      return result;

    } catch (error) {
      await this._failTask(taskId, error);
      throw error;
    }
  }

  // Resume task from saved state
  async resumeTask(taskId, savedState) {
    const task = this._restoreTaskFromState(savedState);
    this.activeTasks.set(taskId, task);

    // Restore context from memory
    const context = this.memorySystem.retrieveContext(task.goal);
    task.context = context;

    return task;
  }

  // Task monitoring and status updates
  getTaskStatus(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return null;

    return {
      id: taskId,
      goal: task.goal,
      status: task.status,
      progress: task.progress,
      startTime: task.startTime,
      endTime: task.endTime,
      subtasks: task.subtasks?.map(st => ({
        id: st.id,
        title: st.title,
        status: st.status,
        progress: st.progress
      })),
      results: task.results,
      errors: task.errors
    };
  }

  // Get all active tasks
  getActiveTasks() {
    return Array.from(this.activeTasks.entries()).map(([id, task]) => ({
      id,
      goal: task.goal,
      status: task.status,
      progress: task.progress,
      createdAt: task.createdAt
    }));
  }

  // Cancel task
  async cancelTask(taskId) {
    const task = this.activeTasks.get(taskId);
    if (!task) return false;

    task.status = 'cancelled';
    task.endTime = Date.now();

    // Cancel subtasks
    if (task.subtasks) {
      for (const subtask of task.subtasks) {
        await this.cancelTask(subtask.id);
      }
    }

    // Move to completed with cancelled status
    this.completedTasks.set(taskId, task);
    this.activeTasks.delete(taskId);

    return true;
  }

  // INTERNAL METHODS

  _buildDecompositionPrompt(goal, context) {
    return `${this._createOptimizedPrompt('task_decomposition', {
      goal,
      context
    })}\n\n${languageGuidance(goal)}`;
  }

  // ANTHROPIC INSIGHT: Optimized prompt engineering with proper altitude
  _createOptimizedPrompt(promptType, params) {
    const templates = {
      task_decomposition: `<system_purpose>
You are a strategic task coordinator specializing in intelligent decomposition of high-value objectives.
</system_purpose>

<background_information>
PRIMARY GOAL: {{goal}}
CONTEXT: {{context}}
</background_information>

<instructions>
Your role is to analyze this goal and break it into logical, actionable components that maximize efficiency and success probability.

KEY HEURISTICS:
1. Start broad, then focus details progressively
2. Minimize dependencies between parallel tasks  
3. Prioritize high-impact activities early
4. Account for resource constraints and coordination costs
5. Validate feasibility before committing to detailed planning

DECOMPOSITION STRUCTURE:
For each component, provide:
- title: Brief, action-oriented description
- type: research|web_search|file_operation|analysis|report_generation
- role: Specialist responsible for this component
- description: What success looks like for this task
- dependencies: What must precede this task
- estimated_effort: 1-10 scale (relative effort)
- priority: critical|important|standard
- tools: Specific tools needed
- success_metrics: How to validate completion
- For type=file_operation, include an operation from read_file|write_file|edit_file|list_directory|file_search and a parameters object with the exact path and required input fields.
- Create a file_operation only when the user explicitly asked to read, write, edit, list, or search local files and the required path/inputs are present in the user goal or context.
- Never invent local file paths or directories. For web research, use research/web_search tasks; the report system handles saving the final report.
- Only use file paths supplied by the user/context or paths within the configured workspace. Do not propose guessed paths such as a dataset directory that was never provided.
</instructions>

<constraints>
- Limit to 3-5 primary components for efficiency
- Ensure each component has measurable outcomes
- Avoid over-optimization; maintain flexibility
- Focus on 80/20 principle of high-value activities
</constraints>

<output_format>
Return a JSON array with the structure specified in instructions above.
</output_format>`
    };

    // Substitute template parameters
    let prompt = templates[promptType] || templates.task_decomposition;

    for (const [key, value] of Object.entries(params)) {
      prompt = prompt.replace(new RegExp(`{{${key}}}`, 'g'), value);
    }

    return prompt;
  }

  _normalizePlannedTasks(goal, plan, context = {}) {
    const requestText = [String(goal || ''), JSON.stringify(context || {})].join(' ').toLowerCase();
    const englishWords = requestText.match(/[a-z]+/g) || [];
    const fileNouns = new Set([
      'file', 'files', 'folder', 'folders', 'directory', 'directories',
      'document', 'documents', 'spreadsheet', 'spreadsheets', 'pdf', 'csv'
    ]);
    const fileActions = new Set([
      'read', 'open', 'edit', 'modify', 'write', 'save', 'create', 'search',
      'list', 'process', 'analyze', 'analyse', 'inspect', 'summarize', 'extract'
    ]);
    const hasEnglishFileRequest =
      englishWords.some(word => fileNouns.has(word)) &&
      englishWords.some(word => fileActions.has(word));
    const hasChineseFileRequest =
      ['文件', '文档', '文件夹', '目录', 'PDF', 'CSV', '附件'].some(term => requestText.includes(term)) &&
      ['读取', '打开', '编辑', '修改', '写入', '保存', '创建', '搜索', '列出', '处理', '分析', '检查', '查看', '总结', '提取'].some(term => requestText.includes(term));
    const contextHasFileReference = [
      'filepath', 'file_path', 'attachments', 'uploadedfiles', 'uploaded_files'
    ].some(marker => requestText.includes(marker));

    if (hasEnglishFileRequest || hasChineseFileRequest || contextHasFileReference) return plan;

    return plan.map(subtask => subtask.type === 'file_operation'
      ? {
          ...subtask,
          type: 'research',
          originalType: 'file_operation',
          planningWarning: 'Planner proposed a local file operation for a research request without local file input; treating it as web research.'
        }
      : subtask);
  }


  _parseTaskPlan(response) {
    const content = String(response || '')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = null;
    }

    const candidates = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.subtasks)
        ? parsed.subtasks
        : Array.isArray(parsed?.tasks)
          ? parsed.tasks
          : Array.isArray(parsed?.plan)
            ? parsed.plan
            : null;

    if (candidates) {
      const tasks = candidates
        .filter(task => task && typeof task === 'object' && !Array.isArray(task))
        .filter(task => [task.title, task.description, task.goal]
          .some(value => typeof value === 'string' && value.trim()))
        .map(task => ({
          ...task,
          title: task.title || task.description || task.goal,
          description: task.description || task.goal || task.title
        }));
      if (tasks.length > 0) return tasks;
    }

    const textTasks = this._structureTasksFromText(content.split('\n').filter(line => line.trim()));
    if (textTasks.length > 0) return textTasks;
    throw new Error('Task decomposition returned no actionable subtasks');
  }

  _structureTasksFromText(lines) {
    const tasks = [];
    let currentTask = null;

    for (const line of lines) {
      if (line.match(/^\d+\./) || line.match(/^-/)) {
        if (currentTask) tasks.push(currentTask);

        currentTask = {
          title: line.replace(/^[\d\.\-\s]+/, '').trim(),
          type: 'research',
          description: line.replace(/^[\d\.\-\s]+/, '').trim(),
          dependencies: [],
          estimated_time: 30,
          priority: 'medium',
          tools_needed: []
        };
      }
    }

    if (currentTask) tasks.push(currentTask);
    return tasks;
  }



async _createTaskStructure(goal, plan, context) {
  const taskId = uuidv4();

  const task = {
    id: taskId,
    goal: goal,
    plan: plan,
    context: context,
    status: 'planned',
    createdAt: Date.now(),
    subtasks: [],
    dependencies: [],
    results: {},
    errors: [],
    progress: 0
  };

  // Normalize task titles for reliable dependency matching
  const normalizeTitle = (title) =>
    String(title || '').trim().replace(/\s+/g, ' ').toLowerCase();

  // First pass: create all subtasks and build title-to-ID mapping
  const taskTitleMap = new Map();

  for (const subtaskData of plan) {
    const subtask = {
  ...subtaskData,

  // Validate task type to prevent invalid dispatch.
  type: [
    'research',
    'web_search',
    'file_operation',
    'analysis',
    'report_generation'
  ].includes(subtaskData.type)
    ? subtaskData.type
    : 'research',

  id: uuidv4(),
  parentTaskId: taskId,
      goal: subtaskData.goal || subtaskData.description || subtaskData.title || goal,
      status: 'planned',
      createdAt: Date.now(),
      results: null,
      errors: [],
      dependencies: []
    };

    task.subtasks.push(subtask);

    // Register subtask for execution
    this.activeTasks.set(subtask.id, subtask);

    // Map task title to its ID
    const normalizedTitle = normalizeTitle(subtask.title);

    if (normalizedTitle) {
      taskTitleMap.set(normalizedTitle, subtask.id);
    }

    // Cache subtask in memory
    this.memorySystem.setShortTerm(
      `task_${subtask.id}`,
      subtask,
      86400000
    );
  }

  // Second pass: convert dependency titles into task IDs
  for (let i = 0; i < plan.length; i++) {
    const subtaskData = plan[i];
    const subtask = task.subtasks[i];

    const dependencyNames = Array.isArray(subtaskData.dependencies)
      ? subtaskData.dependencies
      : [];

    const dependencyIds = [];

    for (const dependency of dependencyNames) {
  const normalizedDependency = normalizeTitle(dependency);

  // First, try exact title matching.
  let dependencyId = taskTitleMap.get(normalizedDependency);

  // If exact matching fails, try unique title-prefix matching.
  if (!dependencyId && normalizedDependency) {
    const matches = task.subtasks.filter(candidate =>
      candidate.id !== subtask.id &&
      normalizeTitle(candidate.title).startsWith(normalizedDependency)
    );

    if (matches.length === 1) {
      dependencyId = matches[0].id;

      console.log(
        `[Task Dependency] Prefix matched "${dependency}" -> "${matches[0].title}"`
      );
    } else if (matches.length > 1) {
      console.warn(
        `[Task Dependency Warning] Ambiguous dependency "${dependency}" for task "${subtask.title}"`
      );
      continue;
    }
  }

  if (!dependencyId) {
    console.warn(
      `[Task Dependency Warning] Cannot find dependency "${dependency}" for task "${subtask.title}"`
    );
    continue;
  }

      if (dependencyId === subtask.id) {
        console.warn(
          `[Task Dependency Warning] Task "${subtask.title}" cannot depend on itself`
        );
        continue;
      }

      dependencyIds.push(dependencyId);
    }

    subtask.dependencies = dependencyIds;
    this.taskDependencies.set(subtask.id, dependencyIds);
  }

  // Register parent task
  this.activeTasks.set(taskId, task);

  // Cache parent task in memory
  this.memorySystem.setShortTerm(
    `task_${taskId}`,
    task,
    86400000
  );

  return task;
}


  _createFallbackTask(goal, context) {
    const isChinese = /\p{Script=Han}/u.test(String(goal || ''));
    return this._createTaskStructure(goal, [{
      title: isChinese ? `执行研究任务 Research task：${goal}` : `Complete: ${goal}`,
      type: 'research',
      description: isChinese ? `按用户目标开展研究 Research the user request：${goal}` : `Execute the requested task: ${goal}`,
      dependencies: [],
      estimated_time: 60,
      priority: 'high',
      tools_needed: []
    }], context);
  }

  async _checkDependencies(task) {
  for (const depId of task.dependencies || []) {
    const depTask =
      this.activeTasks.get(depId) ||
      this.completedTasks.get(depId);

    if (!depTask || depTask.status !== 'completed') {
      throw new Error(`Dependency ${depId} not completed`);
    }
  }
}

  async _executeResearchTask(task, input = {}) {
  const searchResult = await this._executeWebSearchTask(task, input);

  return {
    ...searchResult,
    type: 'research',
    data: searchResult.data || null,
    answer: searchResult.answer || searchResult.answer === ''
      ? searchResult.answer
      : searchResult.decision?.reason || '',
    timestamp: searchResult.timestamp || Date.now()
  };
}

  async _executeFileTask(task, input = {}) {
    if (!this.toolSystem) throw new Error('ToolSystem is not available for file operations');

    const parameters = { ...(task.parameters || {}), ...(input.parameters || {}) };
    const operation = String(task.operation || parameters.operation || input.operation || '').toLowerCase();
    const filePath = parameters.filePath || parameters.path || task.filePath || input.filePath;
    let result;

    switch (operation) {
      case 'read':
      case 'read_file':
        result = await this.toolSystem.readFile(filePath, parameters);
        break;
      case 'write':
      case 'write_file':
        result = await this.toolSystem.writeFile(filePath, parameters.content ?? input.content ?? '');
        break;
      case 'edit':
      case 'edit_file':
        result = await this.toolSystem.editFile(filePath, parameters.operations || input.operations || []);
        break;
      case 'list':
      case 'list_directory':
        result = await this.toolSystem.listDirectory(filePath || parameters.directory || input.directory, parameters);
        break;
      case 'search':
      case 'file_search':
        result = await this.toolSystem.fileSearch(
          parameters.searchTerm || input.searchTerm || task.description,
          parameters.directory || input.directory || filePath || this.toolSystem.allowedFileRoots?.[0],
          parameters
        );
        break;
      default:
        throw new Error(`Unsupported or missing file operation: ${operation || '(not specified)'}`);
    }

    if (result?.success !== true) {
      throw new Error(result?.error || `File operation "${operation}" did not complete successfully`);
    }



    task.progress = 100;
    return { success: true, type: 'file_operation', operation, data: result, timestamp: Date.now() };
  }

  async _executeWebSearchTask(task, input = {}) {
    const decision = await this._decideToolCall(task, input);

    if (decision.action === "final_answer") {
      task.progress = 100;
      return {
        type: "final_answer",
        answer: decision.reason || "",
        decision,
        timestamp: Date.now()
      };
    }

    const searchRounds = [];
    const allResults = [];
    const seenResults = new Set();

    const addResults = (results) => {
      for (const item of results || []) {
        const key = item.url || item.title;
        if (!key || !seenResults.has(key)) {
          if (key) seenResults.add(key);
          allResults.push(item);
        }
      }
    };

    let currentQuery = decision.query;
    let toolResult = await this._performWebSearch(currentQuery, input);

    const firstSearchSucceeded =
      toolResult?.success === true &&
      Array.isArray(toolResult.results) &&
      toolResult.results.length > 0;

    searchRounds.push({
      query: currentQuery,
      success: firstSearchSucceeded,
      resultCount: toolResult?.results?.length || 0
    });

    if (!firstSearchSucceeded) {
      task.progress = 100;
      const rawSearchError = toolResult?.error || toolResult?.message;
      const searchError = typeof rawSearchError === 'string' && rawSearchError.trim()
        ? rawSearchError.trim()
        : '搜索服务未返回错误详情';
      const isChineseRequest = /\p{Script=Han}/u.test(String(input.goal || task.description || ''));
      const userFacingSearchError = isChineseRequest && /network|ECONN|ENOTFOUND|EAI_AGAIN|timeout/i.test(searchError)
        ? `网络连接失败（Network error）：${searchError}`
        : searchError;
      return {
        type: "web_search",
        success: false,
        query: currentQuery,
        decision,
        data: toolResult,
        error: userFacingSearchError,
        answer: `外部搜索未能返回可用结果。网页搜索失败（Web search failed）：${userFacingSearchError}。因此本任务无法形成基于外部证据的研究结论，请检查搜索服务或稍后重试。`,
        searchSucceeded: false,
        searchRounds,
        timestamp: Date.now()
      };
    }

    addResults(toolResult.results);
    task.progress = 55;

    const evaluationEvidence = allResults.slice(0, 4).map((item, index) => ({
      sourceId: `S${index + 1}`,
      title: item.title || "Untitled source",
      url: item.url || "",
      content: String(item.content || item.snippet || "").slice(0, 320),
      score: item.score ?? null
    }));

    const evaluationPrompt = `
/no_think
You are a research quality evaluator.

Original task:
${task.description || task.goal || task.title || ""}

First search query:
${currentQuery}

Retrieved results:
${JSON.stringify(evaluationEvidence, null, 2)}

Evaluate whether the retrieved results are sufficient to answer the original task.

Return exactly one JSON object:
{"action":"sufficient","reason":"why the evidence is sufficient"}
or
{"action":"search_more","query":"a more specific search query","reason":"what information is missing"}

Rules:
1. Evaluate relevance, coverage and evidence quality.
2. Request another search only when important information is missing.
3. Do not invent facts or sources.
4. The new query must target the missing information.
5. Do not return Markdown or text outside the JSON object.
`;

    let evaluation = null;
    try {
      const evaluationResponse = await this.llmClient.generate(
        evaluationPrompt,
        { temperature: 0.1, maxTokens: 500 }
      );

      const evaluationContent = String(
        evaluationResponse?.content || ""
      );
      const candidates = evaluationContent.match(/\{[^{}]*\}/g) || [];

      for (const candidate of candidates) {
        try {
          const parsed = JSON.parse(candidate);
          if (["sufficient", "search_more"].includes(parsed.action)) {
            evaluation = parsed;
            break;
          }
        } catch {
          // Ignore invalid JSON fragments.
        }
      }
    } catch (error) {
      console.warn(
        "[TaskManager] Evidence evaluation failed; continuing with available evidence:",
        error.message
      );
      evaluation = {
        action: "evaluation_failed",
        reason: "Evidence sufficiency could not be verified; continuing with retrieved evidence."
      };
    }

    if (!evaluation) {
      evaluation = {
        action: "evaluation_failed",
        reason: "Could not parse the evaluation response; evidence sufficiency was not verified."
      };
      console.warn(
        "[TaskManager] Evidence evaluation failed; continuing with available evidence."
      );
    }

    if (
      evaluation.action === "search_more" &&
      typeof evaluation.query === "string" &&
      evaluation.query.trim()
    ) {
      currentQuery = evaluation.query.trim();
      task.progress = 70;

      const secondResult = await this._performWebSearch(currentQuery, input);

      const secondSearchSucceeded =
        secondResult?.success === true &&
        Array.isArray(secondResult.results) &&
        secondResult.results.length > 0;

      searchRounds.push({
        query: currentQuery,
        success: secondSearchSucceeded,
        resultCount: secondResult?.results?.length || 0
      });

      if (secondSearchSucceeded) {
        addResults(secondResult.results);
        toolResult = secondResult;
      } else {
        console.warn(
          "[TaskManager] Second search failed; continuing with first-round evidence."
        );
      }
    }

    task.progress = 85;

    // Keep the synthesis prompt inside local-model context limits. The UI and report
    // still receive every search result; the answer model gets the strongest sources.
    const numberedEvidence = allResults.slice(0, 4).map((item, index) => ({
      sourceId: `S${index + 1}`,
      title: item.title || "Untitled source",
      url: item.url || "",
      content: String(item.content || item.snippet || "").slice(0, 320),
      score: item.score ?? null
    }));

    const evidence = JSON.stringify(numberedEvidence, null, 2);
    const queries = searchRounds.map(round => round.query);

    const synthesisPrompt = `
/no_think
${languageGuidance(`${task.description || task.goal || task.title || ''}\n${input.goal || ''}`)}
You are an AI research assistant.

Original task:
${task.description || task.goal || task.title || ""}

User's original goal:
${input.goal || task.goal || ""}

Searches performed: ${searchRounds.length}. Queries: ${queries.join("; ")}
Evidence evaluation: ${evaluation.action || "unknown"}. ${evaluation.reason || ""}
Evidence count: ${allResults.length}.

Search output:
${evidence}

Instructions:
1. Answer the original task using the retrieved search results.
2. Summarize relevant findings clearly and organize the answer.
3. Include source titles and URLs when available.
4. Distinguish source information from your own explanations.
5. If evidence is incomplete, explicitly state the limitations.
6. If evidence evaluation failed, explicitly state that evidence sufficiency was not verified.
7. Cite important factual claims using the provided sourceId values, such as [S1] or [S2].
8. Only use sourceId values that actually exist in the provided evidence.
9. Every citation must support the claim it follows. Do not cite a source merely because its topic is similar.
10. Never invent search results, source IDs, URLs, or citations.
11. Do not claim to verify information absent from the search output.
12. Do not make universal recommendations from a single source or limited evidence.
13. If the evidence does not support a claim, explicitly state that the evidence is insufficient.
14. Do not generate a separate source list or write URLs yourself; the program will provide the verified source list.
15. Follow the language requirement above. For Chinese tasks, use Chinese as the main language and include the original English forms of important technical terms, such as 检索（retrieval）. Do not write the answer entirely in English or entirely omit the key English terms.
16. Treat Search execution facts as authoritative program records.
17. If additionalSearchPerformed is true, explicitly acknowledge that a follow-up search was performed.
18. Never claim that no additional search was performed when the program records show multiple search rounds.

Provide a structured, useful answer.
`;

    let response = await this.llmClient.generate(synthesisPrompt, {
      temperature: 0.3,
      maxTokens: 1500
    });

    let answer = String(response?.content || "").trim();

    if (!answer) {
      throw new Error("LLM returned an empty research synthesis.");
    }

    for (let continuation = 0; this._isLengthLimited(response?.finishReason) && continuation < 2; continuation++) {
      response = await this.llmClient.generate(`
/no_think
${languageGuidance(`${task.description || task.goal || task.title || ''}\n${input.goal || ''}`)}
The previous answer was cut off by the output limit. Continue from its final words, finish the explanation and conclusion, and do not repeat earlier paragraphs. Cite only the supplied source IDs. Preserve the Chinese-main, bilingual-technical-term style.

Previous answer:
${answer}

Evidence:
${evidence}
`, { temperature: 0.2, maxTokens: 700 });

      const continuationText = String(response?.content || "").trim();
      if (continuationText) answer = `${answer}\n${continuationText}`;
    }

    if (this._isLengthLimited(response?.finishReason)) {
      throw new Error("Research synthesis remained incomplete after continuation attempts.");
    }

    task.progress = 95;
    let citationReview;
    try {
      citationReview = await requestCitationReview(
        this.llmClient, answer, task, input, numberedEvidence
      );
    } catch (error) {
      console.warn("[TaskManager] Citation review failed:", error.message);
      citationReview = {
        status: "verification_failed",
        claims: [],
        error: error.message
      };
    }

    const maxCitationRevisionAttempts = 2;
    for (let attempt = 1; attempt <= maxCitationRevisionAttempts; attempt += 1) {
      const unsupportedClaims = citationReview.status === "completed"
        ? citationReview.claims.filter(claim =>
            ["partially_supported", "unsupported", "invalid_reference"].includes(claim.status)
          )
        : [];

      if (unsupportedClaims.length === 0) break;

      const newline = String.fromCharCode(10);
      const reviewFindings = unsupportedClaims.map(claim =>
        "- [" + claim.status + "] " + claim.claim + ": " + claim.reason
      ).join(newline);
      const revisionPrompt = [
        "/no_think",
        "You are revising a research answer to match its evidence.",
        languageGuidance((task.description || task.goal || task.title || "") + newline + (input.goal || "")),
        "This is evidence-revision pass " + attempt + " of " + maxCitationRevisionAttempts + ".",
        "Revise the answer using only the numbered sources below.",
        "Remove unsupported claims and unsupported numbers, dates, names, rankings, or causal statements.",
        "Narrow partially supported claims to the exact scope the sources establish.",
        "Keep useful supported findings and continue answering the user's research objective.",
        "When evidence is missing, say so explicitly instead of filling the gap from memory.",
        "Do not repeat or paraphrase any flagged claim unless the supplied sources directly support it.",
        "Keep source references such as [S1] next to the claims they support. Never invent source IDs.",
        "",
        "Current answer:",
        answer,
        "",
        "Claims that still need correction:",
        reviewFindings,
        "",
        "Numbered sources:",
        JSON.stringify(numberedEvidence, null, 2),
        "",
        "Return only the complete revised answer."
      ].join(newline);

      try {
        const revisionResponse = await this.llmClient.generate(revisionPrompt, {
          temperature: 0.2,
          maxTokens: 2000
        });
        const revisedAnswer = String(revisionResponse?.content || "").trim();
        if (!revisedAnswer || revisedAnswer === answer || this._isLengthLimited(revisionResponse?.finishReason)) {
          break;
        }

        answer = revisedAnswer;
        citationReview = await requestCitationReview(
          this.llmClient, answer, task, input, numberedEvidence
        );
      } catch (error) {
        console.warn("[TaskManager] Evidence-grounded answer revision failed:", error.message);
        citationReview.revisionError = error.message;
        break;
      }
    }


    if (citationReview.status === "verification_failed") {
      citationReview.overallStatus = "verification_failed";
    } else if (citationReview.claims.some(claim => claim.status === "invalid_reference")) {
      citationReview.overallStatus = "invalid_references";
    } else if (citationReview.claims.some(claim =>
      ["partially_supported", "unsupported"].includes(claim.status)
    )) {
      citationReview.overallStatus = "needs_review";
    } else if (citationReview.claims.length === 0) {
      citationReview.overallStatus = "needs_review";
    } else {
      citationReview.overallStatus = "all_supported";
    }

    task.progress = 100;

    return {
      type: "web_search",
      query: queries[0],
      queries,
      decision,
      evaluation,
      data: {
        ...toolResult,
        results: allResults,
        metadata: {
          ...(toolResult?.metadata || {}),
          resultCount: allResults.length
        }
      },
      answer,
      citationReview,
      sources: numberedEvidence.map(({ sourceId, title, url, score }) => ({
        sourceId,
        title,
        url: url || null,
        score
      })),
      searchSucceeded: true,
      searchRounds,
      timestamp: Date.now()
    };
  }

  _isLengthLimited(finishReason) {
    return ['length', 'max_tokens'].includes(String(finishReason || '').toLowerCase());
  }

  async _executeReportTask(task, input) {
    const report = await this._generateReport(task.description || task.title, input);
    const result = {
      success: true,
      type: 'report_generation',
      title: task.title,
      data: report,
      timestamp: Date.now()
    };

    task.progress = 100;
    return result;
  }

  async _executeAnalysisTask(task, input) {
    const analysis = await this._performAnalysis(task.description || task.title, input);
    const result = {
      success: true,
      type: 'analysis',
      subject: task.description,
      data: analysis,
      timestamp: Date.now()
    };

    task.progress = 100;
    return result;
  }

  async _executeGenericTask(task, input) {
    const output = await this._executeGenericLogic(task.description || task.title, input);
    const result = {
      success: true,
      type: 'generic',
      title: task.title,
      data: output,
      timestamp: Date.now()
    };

    task.progress = 100;
    return result;
  }

  async _completeTask(taskId, result) {
    const task = this.activeTasks.get(taskId);
    if (!task) return;

    const taskSucceeded = result?.success !== false;

    task.status = taskSucceeded ? 'completed' : 'failed';
    task.endTime = Date.now();
    task.results = result;
    task.progress = 100;

    // Store the actual task outcome in memory
    if (taskSucceeded) {
      this.memorySystem.setLongTerm(`completed_task_${taskId}`, {
        task,
        result
      }, {
        importance: 0.8,
        tags: ['completed_task', task.type]
      });
    } else {
      this.memorySystem.setLongTerm(`failed_task_${taskId}`, {
        task,
        result,
        error: result.error || result.message || 'Task returned success: false'
      }, {
        importance: 0.6,
        tags: ['failed_task', task.type]
      });
    }

    // Add to episodic memory
    this.memorySystem.addEpisode({
      type: taskSucceeded ? 'task_completion' : 'task_failure',
      taskId: taskId,
      goal: task.goal,
      results: result,
      startTime: task.startTime,
      endTime: task.endTime,
      success: taskSucceeded
    });


    // Move from active to completed
    this.completedTasks.set(taskId, task);
    this.activeTasks.delete(taskId);
  }

  async _failTask(taskId, error) {
    const task = this.activeTasks.get(taskId);
    if (!task) return;

    task.status = 'failed';
    task.endTime = Date.now();
    task.errors.push({
      message: error.message,
      stack: error.stack,
      timestamp: Date.now()
    });

    // Store error in memory
    this.memorySystem.setLongTerm(`failed_task_${taskId}`, {
      task: task,
      error: error.message
    }, {
      importance: 0.6,
      tags: ['failed_task', task.type]
    });

    // Add failed task to episodic memory
    this.memorySystem.addEpisode({
      type: 'task_failure',
      taskId: taskId,
      goal: task.goal,
      results: {
        error: error.message
      },
      errors: task.errors,
      startTime: task.startTime,
      endTime: task.endTime,
      success: false
    });

    this.completedTasks.set(taskId, task);
    this.activeTasks.delete(taskId);
  }

  _restoreTaskFromState(savedState) {
    // Restore task from serialized state
    return {
      ...savedState,
      status: 'resumed',
      results: savedState.results || {},
      errors: savedState.errors || []
    };
  }

  // Placeholder methods - these would be implemented with actual tool integrations
  async _performResearch(description, input) {
    return { research: "Research results would go here" };
  }

  async _decideToolCall(task, input = {}) {
    const taskText = String(task.description || task.goal || task.title || "");
    const searchIntentKeywords = [
      "当前", "最新", "近期", "最近", "趋势", "发展动态",
      "技术进展", "调研", "研究现状", "资料搜集", "文献综述",
      "搜索", "查找", "调查", "current", "latest", "recent",
      "trend", "developments", "survey", "investigate", "research"
    ];

    const taskType = String(task.type || "").toLowerCase();
    const isExplicitResearchTask = ["research", "web_search"].includes(taskType);
    const requiresSearch = ["research", "web_search"].includes(taskType) ||
      searchIntentKeywords.some(keyword =>
        taskText.toLowerCase().includes(keyword.toLowerCase())
      );

    if (isExplicitResearchTask) {
      return {
        action: "web_search",
        query: taskText.slice(0, 240),
        reason: "The task explicitly requires external research."
      };
    }

    const prompt = `
/no_think
${languageGuidance(`${taskText}\n${input.goal || ''}`)}
You are an AI research agent.

Task: ${taskText}
Additional context:
${compactPromptContext({
  goal: input.goal,
  relevantFailureExperiences: input.relevantFailureExperiences
}, 2500)}

Historical failure experience instructions:
1. Review relevantFailureExperiences before making a decision.
2. Identify whether previous failures reveal a problem with the search strategy or execution environment.
3. Avoid repeating a search strategy that previously failed for the same reason.
4. If previous failures were caused by unavailable search services, do not claim that external search succeeded.
5. Choose a reasonable alternative query or return final_answer if external search is not appropriate.
6. Do not blindly follow historical failures when they are irrelevant to the current task.

Decide whether external search is needed and generate concise search keywords.

Return exactly one JSON object:
{"action":"web_search","query":"concise search keywords","reason":"reason"}
or
{"action":"final_answer","reason":"reason"}

Do not include Markdown or any other text.
`;

    const response = await this.llmClient.generate(prompt, {
      temperature: 0.1,
      maxTokens: 800
    });

    const content = String(response?.content || "");
    const candidates = content.match(/\{[^{}]*\}/g) || [];
    let decision = null;

    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && ["web_search", "final_answer"].includes(parsed.action)) {
          decision = parsed;
          break;
        }
      } catch {
        // Ignore invalid JSON fragments.
      }
    }

    if (requiresSearch) {
      return {
        action: "web_search",
        query: typeof decision?.query === "string" && decision.query.trim()
          ? decision.query.trim()
          : taskText,
        reason: decision?.reason || "The task requires external research."
      };
    }

    if (!decision) {
      throw new Error(
        "LLM did not return a valid tool decision JSON. Raw response: " +
        content.slice(0, 300)
      );
    }

    if (decision.action === "web_search" &&
        (typeof decision.query !== "string" || !decision.query.trim())) {
      throw new Error("web_search decision requires a query");
    }

    return decision;
  }
  async _performWebSearch(query, input = {}) {
  if (!this.toolSystem) {
    throw new Error("ToolSystem is not available");
  }

  const useTavily = Boolean(this.toolSystem.tavilyClient);

  const toolName = useTavily
    ? "tavily_search"
    : "web_search";

  console.log(`[TaskManager] Selected search tool: ${toolName}`);

  return await this.toolSystem.executeTool(toolName, {
    query,
    maxResults: input.maxResults || 5
  });
}

  async _generateReport(description, input) {
    const response = await this.llmClient.generate(
      `${languageGuidance(`${description}\n${input.goal || ''}`)}\n\nCreate a concise, structured report for this task. Use only the supplied context; identify evidence gaps instead of inventing facts.\n\nTASK:\n${description}\n\nCONTEXT:\n${compactPromptContext(input)}`,
      { temperature: 0.2, maxTokens: 1200 }
    );
    const report = String(response?.content || '').trim();
    if (!report) throw new Error('Report generation returned an empty result');
    return { report };
  }

  async _performAnalysis(description, input) {
    const response = await this.llmClient.generate(
      `${languageGuidance(`${description}\n${input.goal || ''}`)}\n\nAnalyze the task using the supplied context. Separate supported findings from assumptions and state material limitations.\n\nTASK:\n${description}\n\nCONTEXT:\n${compactPromptContext(input)}`,
      { temperature: 0.2, maxTokens: 1200 }
    );
    const analysis = String(response?.content || '').trim();
    if (!analysis) throw new Error('Analysis returned an empty result');
    return { analysis };
  }

  async _executeGenericLogic(description, input) {
    const response = await this.llmClient.generate(
      `${languageGuidance(`${description}\n${input.goal || ''}`)}\n\nComplete the requested task using the supplied context. Be explicit if the task requires a tool or information that is unavailable.\n\nTASK:\n${description}\n\nCONTEXT:\n${compactPromptContext(input)}`,
      { temperature: 0.2, maxTokens: 1000 }
    );
    const output = String(response?.content || '').trim();
    if (!output) throw new Error('Task execution returned an empty result');
    return { output };
  }
}











