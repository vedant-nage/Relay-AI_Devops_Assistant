# Optional incident analysis with an LLM

With `AI_PROVIDER=off` (the default), all deterministic inspections, log
analysis, recovery observations and incident-report preparation work without
a model or an API key.

## Workflow

1. Select an environment in Assistant and click **Prepare incident report**.
2. Relay reads inventory and inspects at most three resources flagged by the
   provider. Failed inspections are marked unavailable.
3. The local chat shows the mapping between resource names and numbered
   resources. The separate evidence excerpt contains only resource numbers,
   allowlisted diagnostic signals, classifications and recovery observations.
4. If a model is configured, select **Explain latest evidence**, review the
   question and excerpt, then explicitly choose **Send**. The model can compare
   signals and suggest manual checks, but cannot execute a fix.
5. Use the existing local action preview and approval workflow separately for
   supported changes. A model answer is never an action authorization.

The report covers a bounded sample within the selected connection. It has no
dependency topology or full incident history, and cannot assert causation or
complete health. Names and IDs are omitted from the new incident excerpt.
Review free-text questions and other excerpts for sensitive information.

## Configuration

For a native backend and an installed Ollama model, set `AI_PROVIDER=ollama`
and `OLLAMA_MODEL` to the installed model name. The model must be reachable at
the backend's loopback address, port 11434. A Docker container's loopback is
not the host's loopback; host Ollama is not automatically reachable from
the standard Compose deployment.

For Groq, set `AI_PROVIDER=groq`, `GROQ_MODEL` and `GROQ_API_KEY` in the
server's private environment. Never commit a real key or enter it in the
frontend. No provider is activated automatically.

The defaults are 10 external attempts per account (`AI_CALL_LIMIT`) and
50 external attempts across the backend process (`AI_TOTAL_CALL_LIMIT`).
A zero limit prevents new external requests. Cache hits do not use either
budget. Failed provider attempts count and are not automatically retried.
The budgets are in-memory, reset on restart and are not a billing cap across
replicas. The cloud provider may charge for enabled requests depending on
the user's plan. Incorrect configuration disables model features without
preventing local monitoring.

Run `npm --prefix backend test` to exercise the model transports with fake
responses, anonymization, explicit review, access control, cache and budget
limits. These tests do not call a live model or incur model charges.
