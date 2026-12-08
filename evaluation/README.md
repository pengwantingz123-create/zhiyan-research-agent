# Benchmark evaluation

`DeepResearch Bench` is the public benchmark selected for Tiny Agent's long-form web-research workflow. The upstream benchmark contains 100 tasks in 22 domains, with 50 Chinese and 50 English prompts. Its official RACE score evaluates report coverage, depth, instruction following, and readability; FACT checks citation support.

This project runs a reproducible 10-task Chinese subset from upstream IDs `8, 11, 16, 17, 20, 21, 31, 35, 37, 47`. The selection covers science and technology, software development, education, history, industry, art and design, and travel. The full upstream query file and its license are kept in `deepresearch-bench/`.

## Run

1. Start Tiny Agent with its configured LM Studio and Tavily services.
2. From the project root, run:

   ```powershell
   node evaluation/run-deepresearch-bench.mjs
   ```

3. The runner writes one JSONL record per task and Markdown/JSON summaries under `evaluation/results/`. Each report is also saved by Tiny Agent under `agent_output/`.

To rerun selected task IDs, set `TINY_AGENT_BENCH_TASK_IDS` in PowerShell before starting the runner. For example, ` $env:TINY_AGENT_BENCH_TASK_IDS = '8,11,35,37' ` reruns the four tasks used for focused regression checks. Leave the variable unset to run the full 10-task subset.

The runner uses the real `/api/research` endpoint in solo-agent mode. It records project and subtask completion, elapsed time, search-result/source counts, built-in citation-review statuses, and report paths. It does not claim official RACE/FACT scores; the official evaluator needs separate judge and citation-fetching services.

## Source and license

- Upstream repository: <https://github.com/Ayanami0730/deep_research_bench>
- Upstream query file: <https://github.com/Ayanami0730/deep_research_bench/blob/main/data/prompt_data/query.jsonl>
- Dataset card and license: <https://huggingface.co/datasets/muset-ai/DeepResearch-Bench-Dataset>
- Paper: <https://arxiv.org/abs/2506.11763>
- License: Apache-2.0; the upstream license text is included in `deepresearch-bench/LICENSE`.
