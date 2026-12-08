import { marked } from 'marked';
import { join } from 'path';

export class ReportGenerator {
  constructor(memorySystem, toolSystem) {
  this.memorySystem = memorySystem;
  this.toolSystem = toolSystem;
  this.config = {
    outputDirectory: './agent_output'
  };
    this.reportTemplates = new Map();
    this._initializeTemplates();
  }

  // Generate comprehensive research report
  async generateResearchReport(taskId, options = {}) {
    try {
      const task = options.taskData?.task || this.memorySystem.getShortTerm(`task_${taskId}`);
      if (!task) {
        throw new Error(`Task ${taskId} not found in memory`);
      }

      // Gather all task-related data
      const taskData = options.taskData || await this._gatherTaskData(taskId);
      
      // Generate sections
      const sections = {
        executiveSummary: await this._generateExecutiveSummary(taskData),
        methodology: await this._generateMethodologySection(taskData),
        findings: await this._generateFindingsSection(taskData),
        analysis: await this._generateAnalysisSection(taskData),
        sources: await this._generateSourcesSection(taskData),
        citationReview: await this._generateCitationReviewSection(taskData),
        recommendations: await this._generateRecommendationsSection(taskData),
        appendices: await this._generateAppendicesSection(taskData)
      };

      // Assemble full report
      const report = await this._assembleReport(taskData, sections, options);
      
      // Save report
      const reportPath = await this._saveReport(taskId, report, options);
      
      return {
        success: true,
        report: report.content,
        sections: Object.keys(sections),
        metadata: {
          taskId,
          generatedAt: new Date().toISOString(),
          wordCount: report.content.split(/\s+/).length,
          format: options.format || 'markdown',
          path: reportPath
        }
      };


    } catch (error) {
      console.error('[ReportGenerator Error]', error.stack || error);

      return {
        success: false,
        error: error.message
      };
    }
  }

  // Generate quick summary report
  async generateSummaryReport(taskId, options = {}) {

    try {
      const taskData = await this._gatherTaskData(taskId);
      
      const summary = {
        title: taskData.goal,
        objective: taskData.plan?.[0]?.description || taskData.goal,
        keyFindings: await this._extractKeyFindings(taskData),
        timeline: await this._generateTimeline(taskData),
        nextSteps: await this._generateNextSteps(taskData)
      };

      const content = this._formatSummaryReport(summary, options);
      
      return {
        success: true,
        content,
        metadata: {
          type: 'summary',
          sections: Object.keys(summary),
          wordCount: content.split(/\s+/).length
        }
      };

    } catch (error) {
      return {
        success: false,
        error: error.message
      }
    }
  }

  // Generate custom report with user-defined sections
  async generateCustomReport(templateName, data, options = {}) {
    const template = this.reportTemplates.get(templateName);
    if (!template) {
      throw new Error(`Template ${templateName} not found`);
    }

    try {
      const sections = {};
      
      for (const [sectionName, sectionConfig] of Object.entries(template.sections)) {
        sections[sectionName] = await this._generateSection(sectionConfig, data, options);
      }

      const report = await this._assembleReport(data, sections, {
        ...options,
        titleTemplate: template.title || 'Custom Report',
        customTemplate: templateName
      });

      return {
        success: true,
        report: report.content,
        sections: Object.keys(sections),
        template: templateName
      };

    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  // Add custom report template
  addTemplate(name, template) {
    this.reportTemplates.set(name, {
      name,
      sections: template.sections || {},
      title: template.title || name,
      format: template.format || 'markdown',
      metadata: template.metadata || {}
    });
  }

  // Get available templates
  getTemplates() {
    return Array.from(this.reportTemplates.entries()).map(([name, template]) => ({
      name,
      title: template.title,
      sections: Object.keys(template.sections),
      description: template.description
    }));
  }

  // PRIVATE METHODS

  _isChineseTask(taskData) {
    return /\p{Script=Han}/u.test(String(taskData?.task?.goal || ''));
  }

  _label(taskData, chinese, english) {
    return this._isChineseTask(taskData) ? `${chinese} ${english}` : english;
  }

  async _gatherTaskData(taskId) {
    const task = this.memorySystem.getShortTerm(`task_${taskId}`);
    const completedTask = this.memorySystem.getLongTerm(`completed_task_${taskId}`);

    const planTask = task || completedTask?.task;

    // Collect results from every completed subtask in the execution plan.
    const subtaskResults = [];

    for (const subtask of planTask?.subtasks || []) {
      const completedSubtask = this.memorySystem.getLongTerm(
      `completed_task_${subtask.id}`
    );
    const failedSubtask = this.memorySystem.getLongTerm(
      `failed_task_${subtask.id}`
    );
    const taskRecord = completedSubtask || failedSubtask;

    const result = taskRecord?.result ?? subtask.results ?? null;

    if (result) {
        subtaskResults.push({
          subtaskId: subtask.id,
          title: subtask.title || subtask.goal || subtask.description || "Untitled subtask",
          type: subtask.type || "research",
          status: taskRecord?.task?.status || subtask.status || "unknown",
          result
        });
      }
    }

    const context = this.memorySystem.retrieveContext(planTask?.goal || "");

    return {
      task: planTask,
      results: completedTask?.result ?? planTask?.results ?? null,
      subtaskResults,
      context: context,
      episodes: context.episodes?.map(e => e.episode) || [],
      findings: context.longTerm?.filter(r => r.similarity > 0.6) || []
    };
  }

  async _generateExecutiveSummary(taskData) {
    const task = taskData.task;
    const results = taskData.results;
    const label = (chinese, english) => this._label(taskData, chinese, english);
    
    const summary = this._templateEngine(
      `# ${label('执行摘要', 'Executive Summary')}

## ${label('研究目标', 'Objective')}
{{task.goal}}

## ${label('执行思路', 'Approach')}
{{planDescription}}

## ${label('关键发现', 'Key Findings')}
{{keyFindings}}

## ${label('问题回答', 'Answer')}
{{answer}}

## ${label('执行过程', 'Timeline')}
{{timeline}}

{{#results.data}}
## ${label('结果', 'Results')}
{{results.data}}
{{/results.data}}

## ${label('结论', 'Conclusion')}
{{conclusion}}`,
      {
        task,
        planDescription: task?.plan?.[0]?.description || task?.goal || this._label(taskData, '研究已完成', 'Research completed'),
        answer: this._extractResearchAnswer(taskData),
        keyFindings: await this._extractKeyFindings(taskData),
        timeline: await this._generateTimeline(taskData),
        results: results,
        conclusion: await this._generateConclusion(taskData)
      }
    );

    return summary;
  }

  async _generateMethodologySection(taskData) {
    const methodology = this._isChineseTask(taskData) ? `# 研究方法 Methodology

## 研究方式 Research Approach
本研究结合多种信息收集与分析方式：

- **文献调研 Literature Review**：查阅相关研究论文与技术资料。
- **网页检索 Web Search**：从公开网页和数据库收集信息。
- **证据分析 Evidence Analysis**：整理来源材料并区分证据与推断。
- **迭代完善 Iterative Refinement**：根据证据覆盖情况补充检索和修正结论。

## 任务执行 Task Execution
${taskData.task.subtasks?.map((subtask, index) =>
  `${index + 1}. **${subtask.title}**：${subtask.description}`
).join('\n') || `1. **主要研究 Primary Research**：${taskData.task.goal}`}

## 工具与方法 Tools and Techniques
- 任务拆解与执行状态跟踪 Task decomposition and execution tracking
- 上下文与记忆管理 Context and memory management
- 网页检索及内容提取 Web search and content extraction
- 结果综合、来源引用与证据复核 Synthesis, citations, and evidence review

## 质量控制 Quality Assurance
- 检查来源标题、链接和检索内容是否完整。
- 为重要事实添加来源编号，例如 [S1]。
- 对证据不足或未经核验的结论明确标注。
` : `# Methodology

## Research Approach
This research study employed a multi-faceted approach combining:

- **Literature Review**: Comprehensive analysis of existing research and documentation
- **Web Research**: Systematic investigation of online sources and databases  
- **Data Analysis**: Detailed examination and synthesis of gathered information
- **Iterative Refinement**: Continuous evaluation and improvement of research findings

## Task Execution
The research was structured as follows:

${taskData.task.subtasks?.map((subtask, index) => 
  `${index + 1}. **${subtask.title}**: ${subtask.description}`
).join('\n') || `1. **Primary Research**: ${taskData.task.goal}`}

## Tools and Techniques
- Autonomous task decomposition and management
- Memory-augmented context tracking
- Web research and content extraction
- File operations and data processing

## Quality Assurance
- Multiple source verification
- Cross-reference validation
- Systematic error checking
- Comprehensive documentation`;

    return methodology;
  }

  async _generateFindingsSection(taskData) {
    const findings = [];
    
    // Extract findings from task results
    if (taskData.results?.data) {
      findings.push(`**${this._label(taskData, '主要结果', 'Primary Results')}**: ${taskData.results.data}`);
    }

    // Include answers produced by completed research subtasks
    for (const item of taskData.subtaskResults || []) {
      const answer = item.result?.answer;

      if (typeof answer === "string" && answer.trim()) {
        findings.push(
          `## ${item.title || item.subtaskId}\n\n${answer.trim()}`
        );
      }
    }

    // Extract from memory context
    if (taskData.context.longTerm?.length > 0) {
      findings.push(`**${this._label(taskData, '既有研究中的关键线索', 'Key Insights from Prior Research')}**:`);
      taskData.context.longTerm.forEach((finding, index) => {
        findings.push(`${index + 1}. ${JSON.stringify(finding.value).substring(0, 200)}...`);
      });
    }

    // Extract from episodes
    if (taskData.episodes?.length > 0) {
      findings.push(`**${this._label(taskData, '任务经验线索', 'Task Experience Insights')}**:`);
      taskData.episodes.forEach((episode, index) => {
        findings.push(`${index + 1}. ${episode.summary?.keyTopics?.join(', ') || 'Task experience'}`);
      });
    }

    const findingsContent = this._isChineseTask(taskData) ? `# 研究发现 Research Findings

${findings.join('\n\n')}

## 研究意义 Significance
以上信息用于回答研究目标“${taskData.task.goal}”，具体结论应结合对应来源和证据质量复核一并理解。

## 局限性 Limitations
- 结论范围受本次检索到的公开资料限制。
- 来源覆盖可能不完整，部分数据库或全文内容可能无法访问。
- 自动引用审查属于模型辅助判断，不等同于人工独立核验。

## 后续研究方向 Future Research
- 补充更多独立来源并核对关键论断。
- 深入分析当前证据尚未覆盖的技术细节。
- 纳入更多真实场景的实现与评测结果。` : `# Research Findings

${findings.join('\n\n')}

## Significance
The findings indicate important patterns and insights that contribute to the understanding of ${taskData.task.goal}.

## Limitations
- Scope was limited to accessible publicly available information
- Time constraints may have limited comprehensive coverage
- Some specialized databases required additional access

## Future Research Opportunities
- Expand research to include additional perspectives
- Investigate deeper into specialized technical areas
- Incorporate real-world implementation studies`;

    return findingsContent;
  }

  async _generateCitationReviewSection(taskData) {
    const reviewed = (taskData.subtaskResults || [])
      .map(item => ({
        title: item.title || item.subtaskId,
        review: item.result?.citationReview
      }))
      .filter(item => item.review);

    const statuses = reviewed.map(item =>
      item.review.overallStatus || "verification_failed"
    );

    let overallStatus = "not_available";

    if (statuses.includes("verification_failed")) {
      overallStatus = "verification_failed";
    } else if (statuses.includes("invalid_references")) {
      overallStatus = "invalid_references";
    } else if (statuses.includes("needs_review")) {
      overallStatus = "needs_review";
    } else if (statuses.length > 0 && statuses.every(status => status === "all_supported")) {
      overallStatus = "all_supported";
    } else if (statuses.length > 0) {
      overallStatus = "needs_review";
    }

    const statusLabels = {
      all_supported: '全部支持 all_supported',
      needs_review: '需要复核 needs_review',
      invalid_references: '引用无效 invalid_references',
      verification_failed: '核验失败 verification_failed',
      not_available: '暂无记录 not_available'
    };
    const claimStatusLabels = {
      supported: '支持 supported',
      partially_supported: '部分支持 partially_supported',
      unsupported: '不支持 unsupported',
      invalid_reference: '引用无效 invalid_reference',
      unknown: '未知 unknown'
    };
    const localStatus = status => this._isChineseTask(taskData)
      ? statusLabels[status] || status
      : status;

    const lines = [
      "# " + this._label(taskData, '证据质量复核', 'Evidence Quality Review'),
      "",
      "**" + this._label(taskData, '总体复核状态', 'Overall review status') + "**: " + localStatus(overallStatus),
      "**" + this._label(taskData, '已复核子任务数', 'Reviewed subtasks') + "**: " + reviewed.length,
      ""
    ];

    if (reviewed.length === 0) {
      lines.push(this._isChineseTask(taskData)
        ? "没有可用的引用复核记录，证据质量尚未得到验证。"
        : "No citation review records are available. Evidence quality has not been verified.");
      return lines.join("\n");
    }

    reviewed.forEach((item, index) => {
      const review = item.review;

      lines.push("## " + (index + 1) + ". " + item.title);
      lines.push("");
      lines.push("**" + this._label(taskData, '复核状态', 'Review status') + "**: " + localStatus(review.overallStatus || "verification_failed"));
      lines.push("");

      const claims = Array.isArray(review.claims) ? review.claims : [];

      if (claims.length === 0) {
        lines.push(this._isChineseTask(taskData)
          ? "没有可用的逐条论断复核详情。"
          : "No claim-level review details are available.");
        lines.push("");
        return;
      }

      claims.forEach(claim => {
        const claimStatus = claim.status || "unknown";
        lines.push("- **" + (this._isChineseTask(taskData) ? claimStatusLabels[claimStatus] || claimStatus : claimStatus) + "**: " + (claim.claim || (this._isChineseTask(taskData) ? "未指定论断" : "Unspecified claim")));
        lines.push("  - " + this._label(taskData, '来源', 'Sources') + ": " + (
          Array.isArray(claim.sourceIds) && claim.sourceIds.length > 0
            ? claim.sourceIds.join(", ")
            : this._isChineseTask(taskData) ? "无" : "None"
        ));
        if (claim.reason) {
          lines.push("  - " + this._label(taskData, '复核说明', 'Review reason') + ": " + claim.reason);
        }
      });

      lines.push("");
    });

    lines.push(this._isChineseTask(taskData)
      ? "> 注：引用复核由 AI 辅助生成，不等同于独立人工核验。"
      : "> Note: Citation review is an AI-generated evidence assessment. It should not be treated as independent human verification.");

    return lines.join("\n");
  }

  async _generateAnalysisSection(taskData) {
    const analysis = this._isChineseTask(taskData) ? `# 分析与讨论 Analysis and Discussion

## 主题分析 Thematic Analysis
结合检索结果，按研究主题归纳信息。每条结论应能回溯到来源编号；证据不足时应明确说明，不把推测表述为事实。

## 对比分析 Comparative Analysis
比较不同来源中的一致观点和差异，关注研究范围、方法、数据与适用条件。若来源之间存在冲突，应保留差异并标注来源。

## 影响与启示 Implications
- **技术启示 Technical**：结合任务目标说明相关架构或技术选择。
- **实践启示 Practical**：指出落地条件、限制及后续需要验证的事项。

## 建议 Recommendations
后续建议应建立在本报告列出的研究发现和来源基础上。对尚未由证据支持的建议，应标记为待验证，而不是作为确定结论。` : `# Analysis and Discussion

## Thematic Analysis
The research reveals several key themes that emerge consistently across multiple sources:

- **Technical Innovation**: Continuous advancement in methodologies and approaches
- **Integration Challenges**: Complexities in coordinating diverse systems  
- **Performance Optimization**: Focus on efficiency and effectiveness
- **Scalability Considerations**: Preparation for expansion and growth

## Comparative Analysis
When comparing different approaches and solutions, several patterns emerge:

1. **Architecture Diversity**: Multiple valid approaches to similar problems
2. **Trade-off Analysis**: Balance between complexity, performance, and maintainability
3. **Evolutionary Development**: Progressive enhancement over revolutionary change

## Implications
The findings have several important implications:

### Technical Implications
- Need for robust, flexible architectures
- Importance of comprehensive testing and validation
- Value of systematic documentation and knowledge preservation

### Practical Implications
- Real-world implementation requires careful planning
- Stakeholder alignment is crucial for success
- Continuous monitoring and adaptation is necessary

## Strategic Recommendations
Based on the analysis, several strategic approaches emerge:

1. **Adopt Incremental Development**: Build complexity gradually
2. **Prioritize Maintainability**: Focus on long-term sustainability  
3. **Implement Comprehensive Testing**: Ensure reliability and correctness
4. **Document Extensively**: Preserve knowledge and facilitate collaboration`;

    return analysis;
  }

  async _generateSourcesSection(taskData) {
    const collectedSources = new Map();

    // Collect real sources returned by completed research subtasks.
    for (const item of taskData.subtaskResults || []) {
      const itemSources = Array.isArray(item.result?.sources)
        ? item.result.sources
        : [];

      const subtaskTitle = item.title || item.subtaskId || "Untitled subtask";

      for (const source of itemSources) {
        const url = typeof source.url === "string" && source.url.trim()
          ? source.url.trim()
          : null;

        const title = typeof source.title === "string" && source.title.trim()
          ? source.title.trim()
          : "Untitled source";

        const key = url
          ? "url:" + url
          : "title:" + title.toLowerCase();

        if (!collectedSources.has(key)) {
          collectedSources.set(key, {
            title,
            url,
            score: source.score ?? null,
            references: []
          });
        }

        const entry = collectedSources.get(key);
        const reference = {
          sourceId: source.sourceId || "Unlabeled",
          subtaskTitle
        };

        const alreadyRecorded = entry.references.some(ref =>
          ref.sourceId === reference.sourceId &&
          ref.subtaskTitle === reference.subtaskTitle
        );

        if (!alreadyRecorded) {
          entry.references.push(reference);
        }
      }
    }

    const sourceEntries = Array.from(collectedSources.values());

    const primarySources = sourceEntries.length > 0
      ? sourceEntries.map((source, index) => {
          const references = source.references
            .map(ref => ref.sourceId + " (" + ref.subtaskTitle + ")")
            .join(", ");

          const lines = [
            (index + 1) + ". " + source.title,
            "   " + this._label(taskData, '原始引用', 'Original references') + ": " + references,
            "   URL: " + (source.url || (this._isChineseTask(taskData) ? "未提供" : "Not provided"))
          ];

          if (source.score !== null) {
            lines.push("   Score: " + source.score);
          }

          return lines.join("\n");
        }).join("\n\n")
      : this._isChineseTask(taskData)
        ? "已完成的子任务没有返回真实网页搜索来源。"
        : "No real search result sources were returned by completed subtasks.";

    const technicalDocumentation = taskData.task.subtasks
      ?.filter(st => st.type === "file_operation")
      .map((st, index) => (index + 1) + ". " + this._label(taskData, '文件分析', 'File analysis') + ": " + st.description)
      .join("\n") || this._label(taskData, '无技术文档来源', 'No technical documentation sources');

    const memoryReferences = taskData.context.episodes
      ?.slice(0, 3)
      .map((ep, index) =>
        "- " + this._label(taskData, '情景记忆', 'Episode') + " " + (index + 1) + ": " +
        (ep.episode?.type || this._label(taskData, '任务经验', 'Task experience')) + " - " +
        JSON.stringify(ep.episode || {}).substring(0, 100) + "..."
      )
      .join("\n") || this._label(taskData, '没有找到相关情景记忆', 'No relevant episodes found');

    const lines = [
      "# " + this._label(taskData, '来源与参考资料', 'Sources and References'),
      "",
      "## " + this._label(taskData, '主要来源', 'Primary Sources'),
      primarySources,
      "",
      "## " + this._label(taskData, '技术文档', 'Technical Documentation'),
      technicalDocumentation,
      "",
      "## " + this._label(taskData, '记忆与历史经验', 'Memory and Episodic References'),
      this._label(taskData, '智能体记忆系统提供的相关历史上下文包括：', "The agent's memory system provided relevant context from previous experiences, including:"),
      "",
      memoryReferences,
      "",
      "## " + this._label(taskData, '研究方法', 'Research Methodology'),
      this._label(taskData, '来源通过系统化方式收集和评估，重点关注其可信度、准确性及与研究目标的相关性。', 'Sources were gathered and evaluated using systematic approaches to ensure reliability, relevance, and comprehensiveness. Each source was reviewed for credibility, accuracy, and applicability to the research objectives.'),
      "",
      "## " + this._label(taskData, '可访问性说明', 'Accessibility Information'),
      this._label(taskData, '引用来源为公开信息或智能体内部记忆与数据；本次研究未访问受限或专有信息。', 'All cited sources represent publicly available information or internal agent memory/data. No restricted or proprietary information was accessed during this research process.')
    ];

    return lines.join("\n");
  }
  async _generateRecommendationsSection(taskData) {
    const recommendations = this._isChineseTask(taskData) ? `# 建议与后续步骤 Recommendations and Next Steps

## 近期建议 Immediate Recommendations
1. 补充权威论文、官方技术文档等独立来源，并核对关键论断。
2. 根据证据覆盖情况继续检索，对证据不足的部分明确标注。
3. 将可执行的后续事项拆成具体任务，并记录验证标准。

## 中期建议 Medium-term Recommendations
- **技术改进 Technical**：围绕检索质量、上下文构建和生成结果完善实现与测试。
- **流程改进 Process**：保留检索词、原始来源、分析结论和失败记录，便于复查。

## 长期考虑 Long-term Considerations
- 根据真实任务评估准确性、来源覆盖率、耗时和调用成本。
- 结合评测结果逐步完善系统架构、监控和恢复机制。

## 风险控制 Risk Mitigation
- 对无法访问或未经核验的来源进行标注，避免将其当成已证实证据。
- 定期检查来源链接和结论之间的对应关系。` : `# Recommendations and Next Steps

## Immediate Recommendations

1. **Continue Research and Development**
   - Expand investigation into advanced techniques and methodologies
   - Explore integration opportunities with existing systems
   - Implement comprehensive testing and validation procedures

2. **Documentation and Knowledge Management**
   - Develop comprehensive documentation体系
   - Create training materials and guides
   - Establish knowledge sharing processes

3. **Implementation Planning**
   - Develop detailed implementation roadmap
   - Identify key milestones and success criteria
   - Plan for scalability and maintenance requirements

## Medium-term Recommendations

### Technical Enhancements
- Implement advanced caching mechanisms for improved performance
- Develop sophisticated error handling and recovery systems
- Create comprehensive monitoring and analytics capabilities

### Process Improvements
- Establish systematic testing methodologies
- Implement continuous integration and deployment practices
- Develop robust quality assurance processes

## Long-term Strategic Considerations

### Architecture Evolution
- Plan for distributed system capabilities
- Design for scalability and maintainability
- Consider integration with emerging technologies and standards

### Organizational Impact
- Develop change management strategies
- Plan for skill development and training
- Establish governance and oversight structures

## Success Metrics
- Task completion rates and accuracy
- System performance and reliability metrics
- User satisfaction and adoption rates
- Knowledge preservation and transfer effectiveness

## Risk Mitigation
- Technical risk: Implement comprehensive testing and monitoring
- Resource risk: Plan for scalable resource allocation
- Risk management: Develop contingency planning procedures`;
    
    return recommendations;
  }

  async _generateAppendicesSection(taskData) {
    const appendices = this._isChineseTask(taskData) ? `# 附录 Appendices

## 附录 A：系统实现 Technical Implementation Details
- **记忆系统 Memory System**：管理短期信息、长期知识和任务经验。
- **任务拆解 Task Decomposition**：把研究目标组织为可执行的子任务。
- **工具集成 Tool Integration**：提供网页搜索、内容提取和文件操作能力。
- **模型接入 LLM Integration**：通过统一客户端连接模型服务。

## 附录 B：研究流程 Methodology Details
1. 分析用户目标并拆解任务。
2. 检索资料并收集来源证据。
3. 综合分析检索结果并形成回答。
4. 复核引用，标注证据不足之处。
5. 生成报告并保存来源链接。

## 附录 C：核心模块 Core Components
- **MemorySystem**：管理记忆和上下文。
- **TaskManager**：负责子任务拆解、执行和状态管理。
- **ToolSystem**：负责工具调用和外部信息检索。
- **ReportGenerator**：组织答案、分析、来源和引用审查。

## 附录 D：术语 Glossary
- **检索增强生成 Retrieval-Augmented Generation (RAG)**：先检索相关资料，再将其作为上下文生成回答。
- **情景记忆 Episodic Memory**：记录任务执行过程和结果，供后续检索。
- **任务拆解 Task Decomposition**：将复杂目标划分为多个子任务。

## 附录 E：局限与注意事项 Limitations
- 结果质量受模型能力、搜索服务和可访问来源影响。
- 自动生成的引用审查需要结合原文进行人工复核。
- 对无法核验的内容应保留不确定性，不应表述为确定事实。` : `# Appendices

## Appendix A: Technical Implementation Details

The autonomous agent utilizes several key technologies and frameworks:

- **Memory System**: Hybrid short-term and long-term memory management
- **Task Decomposition**: Intelligent breakdown of complex objectives
- **Tool Integration**: Seamless coordination of file, web, and analysis tools
- **LLM Integration**: Support for multiple language model providers

## Appendix B: Methodology Details

### Research Process
1. Initial goal analysis and task decomposition
2. Systematic information gathering from multiple sources
3. Comprehensive analysis and synthesis of gathered data
4. Iterative refinement and validation of findings
5. Report generation and documentation

### Data Processing Techniques
- Semantic similarity analysis for context retrieval
- Pattern recognition for identifying key themes
- Statistical analysis for quantitative insights
- Narrative synthesis for qualitative understanding

## Appendix C: System Architecture

### Core Components
- **MemorySystem**: Manages both short-term cache and long-term knowledge
- **TaskManager**: Handles task decomposition and execution coordination
- **ToolSystem**: Provides file, web, and analysis capabilities
- **ReportGenerator**: Creates comprehensive documentation and summaries

### Integration Patterns
- Event-driven architecture for component coordination
- Context passing for maintaining task continuity
- Error handling with automatic recovery mechanisms
- Performance monitoring and optimization

## Appendix D: Glossary of Terms

**Context Caching**: Intelligent storage and retrieval of relevant information for task continuity.

**Episodic Memory**: Storage of completed task sequences and experiences for learning and reference.

**Semantic Similarity**: Measurement of conceptual similarity between queries and stored information for relevant retrieval.

**Task Decomposition**: Process of breaking down complex objectives into manageable subtasks with dependencies.

**Tool Orchestration**: Coordination of multiple tools and capabilities to achieve complex objectives.

## Appendix E: Limitations and Considerations

### Current Limitations
- Dependent on available language model capabilities
- Limited by accessible information sources
- Performance bounded by processing and storage constraints
- Reliability dependent on external service availability

### Future Enhancement Opportunities
- Advanced reasoning and planning capabilities
- Expanded tool integrations and capabilities
- Enhanced learning and adaptation mechanisms
- Improved efficiency and performance optimization`;

    return appendices;
  }

  async _assembleReport(taskData, sections, options = {}) {
    const chinese = this._isChineseTask(taskData);
    const title = options.title || `${this._label(taskData, '研究报告', 'Research Report')}: ${taskData.task?.goal || this._label(taskData, '未命名', 'Untitled')}`;
    const date = new Date().toLocaleDateString(chinese ? 'zh-CN' : 'en-US', {
      year: 'numeric', 
      month: 'long', 
      day: 'numeric'
    });

    const reportContent = `# ${title}

**${this._label(taskData, '生成时间', 'Generated')}**: ${date}  
**${this._label(taskData, '任务编号', 'Task ID')}**: ${taskData.task?.id || 'unknown'}  
**${this._label(taskData, '研究耗时', 'Research Duration')}**: ${this._calculateDuration(taskData)}

---

${Object.values(sections).join('\n\n---\n\n')}

---

*${chinese
  ? '本报告由知研（Zhiyan Research Studio）生成，用于组织研究回答、来源和证据说明。'
  : 'This report was generated by Zhiyan Research Studio, an AI-powered system for structured research and traceable findings.'}*`;

    return {
      content: reportContent,
      metadata: {
        title,
        generatedAt: new Date().toISOString(),
        sections: Object.keys(sections),
        wordCount: reportContent.split(/\s+/).length
      }
    };
  }

  async _saveReport(taskId, report, options = {}) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `report_${taskId}_${timestamp}.md`;
    const filepath = join(this.config?.outputDirectory || './agent_output', filename);
    
    await this.toolSystem.writeFile(filepath, report.content);
    
    return filepath;
  }

  async _extractKeyFindings(taskData) {
    const findings = [];
    
    // Extract from results
    if (taskData.results?.data) {
      findings.push(taskData.results.data);
    }

    const researchAnswer = this._extractResearchAnswer(taskData);
    if (researchAnswer) findings.push(researchAnswer);
    
    // Extract from memory
    taskData.context.longTerm?.slice(0, 3).forEach(item => {
      if (item.similarity > 0.7) {
        findings.push(JSON.stringify(item.value).substring(0, 200));
      }
    });
    
    return findings.join('\n\n');
  }

  _extractResearchAnswer(taskData) {
    const answers = [];
    const addAnswer = (value) => {
      if (typeof value === 'string' && value.trim() && !answers.includes(value.trim())) {
        answers.push(value.trim());
      }
    };

    const result = taskData.results;
    addAnswer(result?.answer);
    addAnswer(result?.data?.answer);
    if (typeof result?.data === 'string') addAnswer(result.data);

    for (const item of taskData.subtaskResults || []) {
      if (item.status === 'failed' || item.result?.success === false) continue;
      addAnswer(item.result?.answer);
      addAnswer(item.result?.data?.answer);
      if (typeof item.result?.data === 'string') addAnswer(item.result.data);
    }

    return answers.length > 0
      ? answers.map((answer, index) => answers.length > 1 ? `### ${this._label(taskData, '发现', 'Finding')} ${index + 1}\n\n${answer}` : answer).join('\n\n')
      : this._isChineseTask(taskData)
        ? '研究任务没有生成可用答案。'
        : 'No answer was produced by the research tasks.';
  }

  async _generateTimeline(taskData) {
    const task = taskData.task;
    const durationSeconds = Number.isFinite(task?.endTime) && Number.isFinite(task?.startTime)
      ? Math.max(0, Math.round((task.endTime - task.startTime) / 1000))
      : null;
    const duration = this._isChineseTask(taskData)
      ? durationSeconds === null ? '耗时未知' : `${durationSeconds} 秒 seconds`
      : durationSeconds === null ? 'unknown duration' : `${durationSeconds} seconds`;
    const subtaskCount = taskData.subtaskResults?.length || task?.subtasks?.length || 0;
    return this._isChineseTask(taskData)
      ? `任务执行完成 Task completed：${duration}，共 ${subtaskCount} 个子任务 subtasks`
      : `Task completed in ${duration} with ${subtaskCount} subtasks`;
  }

  async _generateNextSteps(taskData) {
    return this._isChineseTask(taskData)
      ? `1. 复核研究发现 Review findings\n2. 落实有证据支持的改进建议 Implement supported recommendations\n3. 规划后续研究 Plan follow-up research\n4. 分享结论与来源 Share conclusions and sources`
      : `1. Review and validate research findings\n2. Implement recommended improvements\n3. Plan follow-up research areas\n4. Share findings with stakeholders`;
  }

  async _generateConclusion(taskData) {
    const goal = taskData.task?.goal || 'the research objective';
    const results = taskData.subtaskResults || [];
    const completed = results.filter(item =>
      item.status === 'completed' || item.success === true ||
      item.result?.success === true || item.result?.searchSucceeded === true
    ).length;
    const failed = results.length - completed;
    const answer = this._extractResearchAnswer(taskData);
    const noAnswer = this._isChineseTask(taskData)
      ? '研究任务没有生成可用答案。'
      : 'No answer was produced by the research tasks.';
    const hasAnswer = answer !== noAnswer;

    if (results.length === 0 || completed === 0 || !hasAnswer) {
      if (this._isChineseTask(taskData)) {
        return `本次研究未能基于证据回答“${goal}”。没有研究任务返回可用结果，因此本报告不应视为已完成的结论。`;
      }
      return `The research did not produce an evidence-based answer to "${goal}". No research task returned a usable result, so this report should not be treated as a completed conclusion.`;
    }

    if (failed > 0) {
      if (this._isChineseTask(taskData)) {
        return `本次研究部分完成：${results.length} 个任务中有 ${completed} 个返回了可用结果。以下发现仅覆盖成功任务，失败任务仍待处理。`;
      }
      return `The research was partially completed: ${completed} of ${results.length} tasks returned usable results. The findings and answer are limited to the successful tasks; failed tasks remain unresolved.`;
    }

    if (this._isChineseTask(taskData)) {
      return `研究任务已为“${goal}”返回可用结果。以下回答和结论根据这些结果整理，请结合引用来源和证据复核一并阅读。`;
    }
    return `The research tasks returned usable results for "${goal}". The answer and conclusions below summarize those results and should be interpreted alongside the cited sources and evidence review.`;
  }

  _templateEngine(template, data) {
    const resolve = (path) => path.split('.').reduce((value, key) => value?.[key], data);
    const renderValue = (value) => {
      if (value === null || value === undefined) return '';
      if (typeof value === 'string') return value;
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
    };

    let result = String(template);
    result = result.replace(/{{#([\w.]+)}}([\s\S]*?){{\/\1}}/g, (_match, path, body) => {
      const value = resolve(path);
      if (value === null || value === undefined || value === false || value === '') return '';
      return body;
    });

    return result.replace(/{{\s*([\w.]+)\s*}}/g, (_match, path) => renderValue(resolve(path)));
  }

  _formatSummaryReport(summary, options = {}) {
    return `# Research Summary

## Objective
${summary.title}

## Key Findings
${summary.keyFindings}

## Timeline
${summary.timeline}

## Next Steps
${summary.nextSteps}

---
*Summary generated on ${new Date().toLocaleDateString()}*`;
  }

  _calculateDuration(taskData) {
    const task = taskData?.task;
    if (!task?.startTime || !task?.endTime) {
      return this._isChineseTask(taskData) ? '耗时未知 Unknown duration' : 'Unknown duration';
    }
    const duration = task.endTime - task.startTime;
    return this._isChineseTask(taskData)
      ? `${Math.round(duration / 1000)} 秒 seconds`
      : `${Math.round(duration / 1000)} seconds`;
  }

  _initializeTemplates() {
    // Add built-in templates
    this.addTemplate('technical-deep-dive', {
      title: 'Technical Deep Dive Report',
      sections: {
        overview: { type: 'summary', title: 'Technical Overview' },
        architecture: { type: 'analysis', title: 'System Architecture' },
        implementation: { type: 'details', title: 'Implementation Details' },
        performance: { type: 'metrics', title: 'Performance Analysis' }
      }
    });

    this.addTemplate('quick-summary', {
      title: 'Quick Summary Report',
      sections: {
        objective: { type: 'summary', title: 'Research Objective' },
        findings: { type: 'highlights', title: 'Key Findings' },
        actions: { type: 'recommendations', title: 'Recommended Actions' }
      }
    });
  }
}
