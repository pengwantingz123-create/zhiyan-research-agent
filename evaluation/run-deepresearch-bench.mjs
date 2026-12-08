import { access, appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

const root = process.cwd();
const benchmarkDir = resolve(root, 'evaluation/deepresearch-bench');
const resultsDir = resolve(root, 'evaluation/results');
const baseUrl = (process.env.TINY_AGENT_URL || 'http://localhost:8080').replace(/\/$/, '');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const jsonlPath = resolve(resultsDir, `deepresearch-bench-${runId}.jsonl`);
const summaryJsonPath = resolve(resultsDir, `deepresearch-bench-${runId}-summary.json`);
const summaryMarkdownPath = resolve(resultsDir, `deepresearch-bench-${runId}-summary.md`);

await mkdir(resultsDir, { recursive: true });
const lines = (await readFile(resolve(benchmarkDir, 'query-subset.jsonl'), 'utf8'))
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .filter(Boolean);
const allCases = lines.map(line => JSON.parse(line));
const selectedTaskIds = [...new Set(
  String(process.env.TINY_AGENT_BENCH_TASK_IDS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
    .map(Number)
    .filter(Number.isInteger)
)];
const cases = selectedTaskIds.length
  ? allCases.filter(item => selectedTaskIds.includes(item.id))
  : allCases;

if (cases.length === 0 || cases.some(item => item.language !== 'zh')) {
  throw new Error('Expected one or more Chinese benchmark tasks.');
}
const missingTaskIds = selectedTaskIds.filter(id => !cases.some(item => item.id === id));
if (missingTaskIds.length > 0) {
  throw new Error(`Unknown benchmark task IDs: ${missingTaskIds.join(', ')}`);
}

const records = [];
for (let index = 0; index < cases.length; index += 1) {
  const item = cases[index];
  const startedAt = Date.now();
  console.log(`[${index + 1}/${cases.length}] Starting DRB-${item.id} (${item.topic})`);

  try {
    const response = await fetch(`${baseUrl}/api/research`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goal: item.prompt,
        options: {
          includeDetailed: false,
          generateReport: true,
          reportFormat: 'markdown',
          allowMultiAgent: false,
          forceSoloAgent: true
        }
      }),
      signal: AbortSignal.timeout(20 * 60 * 1000)
    });

    const payload = await response.json();
    const project = payload?.data || {};
    const implementation = project.results?.implementation || [];
    const taskResults = implementation.map(task => task.result).filter(Boolean);
    const rawSources = taskResults.flatMap(result => result.data?.results || []);
    const uniqueSources = new Map();
    for (const source of rawSources) {
      const key = source.url || source.title;
      if (key && !uniqueSources.has(key)) uniqueSources.set(key, source);
    }
    const reviews = taskResults
      .map(result => result.citationReview?.overallStatus)
      .filter(Boolean);
    const reportPath = project.metadata?.path
      ? resolve(root, project.metadata.path)
      : null;
    const reportExists = reportPath
      ? await access(reportPath).then(() => true).catch(() => false)
      : false;

    const record = {
      benchmark: 'DeepResearch Bench',
      benchmarkTaskId: item.id,
      topic: item.topic,
      language: item.language,
      prompt: item.prompt,
      projectId: project.projectId || null,
      projectStatus: project.status || (response.ok ? 'unknown' : 'http_error'),
      httpStatus: response.status,
      elapsedMs: Date.now() - startedAt,
      implementationTaskCount: implementation.length,
      completedImplementationTasks: implementation.filter(task => task.success === true).length,
      failedImplementationTasks: implementation.filter(task => task.success === false).length,
      searchResultCount: rawSources.length,
      uniqueSourceCount: uniqueSources.size,
      citationReviewStatuses: reviews,
      reportPath,
      reportExists,
      reportCharacterCount: String(project.report || '').length,
      error: project.error || payload.error || null
    };

    records.push(record);
    await appendFile(jsonlPath, `${JSON.stringify(record)}\n`, 'utf8');
    console.log(
      `[${index + 1}/${cases.length}] ${record.projectStatus}; ` +
      `${record.completedImplementationTasks}/${record.implementationTaskCount} tasks; ` +
      `${record.uniqueSourceCount} unique sources; ${Math.round(record.elapsedMs / 1000)}s`
    );
  } catch (error) {
    const record = {
      benchmark: 'DeepResearch Bench',
      benchmarkTaskId: item.id,
      topic: item.topic,
      language: item.language,
      prompt: item.prompt,
      projectStatus: 'runner_error',
      elapsedMs: Date.now() - startedAt,
      error: error.message
    };
    records.push(record);
    await appendFile(jsonlPath, `${JSON.stringify(record)}\n`, 'utf8');
    console.error(`[${index + 1}/${cases.length}] Runner error: ${error.message}`);
  }
}

const sum = selector => records.reduce((total, item) => total + (selector(item) || 0), 0);
const completedProjects = records.filter(item => item.projectStatus === 'completed').length;
const partialProjects = records.filter(item => item.projectStatus === 'partial').length;
const failedProjects = records.filter(item => ['failed', 'runner_error', 'http_error'].includes(item.projectStatus)).length;
const allReviews = records.flatMap(item => item.citationReviewStatuses || []);
const reviewCounts = Object.fromEntries(
  [...new Set(allReviews)].sort().map(status => [status, allReviews.filter(item => item === status).length])
);
const totalElapsedMs = sum(item => item.elapsedMs);
const summary = {
  benchmark: 'DeepResearch Bench',
  runId,
  taskCount: records.length,
  model: 'LM Studio / qwen/qwen3-8b',
  mode: 'solo-agent',
  projectCounts: { completed: completedProjects, partial: partialProjects, failed: failedProjects },
  implementationTasks: {
    total: sum(item => item.implementationTaskCount),
    completed: sum(item => item.completedImplementationTasks),
    failed: sum(item => item.failedImplementationTasks)
  },
  searchResults: {
    total: sum(item => item.searchResultCount),
    uniquePerProject: sum(item => item.uniqueSourceCount),
    projectsWithAtLeastOneSource: records.filter(item => item.uniqueSourceCount > 0).length
  },
  citationReviewStatuses: reviewCounts,
  duration: {
    totalSeconds: Math.round(totalElapsedMs / 1000),
    averageSecondsPerProject: records.length ? Math.round(totalElapsedMs / records.length / 1000) : 0
  },
  resultsJsonl: jsonlPath,
  note: 'Exploratory 10-task subset. Official RACE/FACT benchmark scoring was not run.'
};

await writeFile(summaryJsonPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
const markdown = [
  '# DeepResearch Bench 子集评测',
  '',
  `- 运行编号：${runId}`,
  `- 任务数：${summary.taskCount}`,
  `- 模型：${summary.model}`,
  '- 执行模式：Solo Agent',
  `- 项目状态：completed ${completedProjects} / partial ${partialProjects} / failed ${failedProjects}`,
  `- 子任务：完成 ${summary.implementationTasks.completed} / ${summary.implementationTasks.total}，失败 ${summary.implementationTasks.failed}`,
  `- 搜索结果：${summary.searchResults.total} 条，按项目去重后合计 ${summary.searchResults.uniquePerProject} 条；有来源的项目 ${summary.searchResults.projectsWithAtLeastOneSource}/${summary.taskCount}`,
  `- 引用复核状态：${Object.entries(reviewCounts).map(([status, count]) => `${status}=${count}`).join('，') || '无复核记录'}`,
  `- 总耗时：${summary.duration.totalSeconds} 秒；平均每题 ${summary.duration.averageSecondsPerProject} 秒`,
  '',
  '| ID | 领域 | 项目状态 | 子任务完成 | 唯一来源 | 耗时 | 引用复核 | 报告 |',
  '|---:|---|---|---:|---:|---:|---|---|',
  ...records.map(item => {
    const citations = (item.citationReviewStatuses || []).join(', ') || '无';
    const report = item.reportPath ? basename(item.reportPath) : '无';
    return `| ${item.benchmarkTaskId} | ${item.topic} | ${item.projectStatus} | ${item.completedImplementationTasks ?? 0}/${item.implementationTaskCount ?? 0} | ${item.uniqueSourceCount ?? 0} | ${Math.round((item.elapsedMs || 0) / 1000)}s | ${citations} | ${report} |`;
  }),
  '',
  '> 本次是 10 道中文任务的探索性子集，不等同于完整官方排行榜成绩。官方 RACE/FACT 评分未运行；本报告列出的运行指标来自 Tiny Agent 的实际 API 结果。',
  ''
].join('\n');

await writeFile(summaryMarkdownPath, markdown, 'utf8');
console.log(`JSONL: ${jsonlPath}`);
console.log(`Summary: ${summaryMarkdownPath}`);
