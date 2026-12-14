# DevOps Assistant • local edition

Use Node.js 22.14+ or 24. Run these commands from the folder containing package.json.

    npm test
    npm start

Open http://127.0.0.1:5000 and choose Diagnose logs → Load example → Analyze locally.
The dashboard runs on Node built-ins. No npm install, AI account, cloud credentials or command-line tools are needed for previews and local diagnosis.

## Optional configuration

Copy settings.example to .env in this folder, edit it locally, then restart. Existing process variables take precedence. Never commit credentials.

- DEVOPS_LOCAL_READS=true enables one-time execution after checking the exact command. Preview tickets expire in 90 seconds. Only enable on a trusted machine with trusted CLI tools and configurations. Set DEVOPS_WORKDIR to a trusted checkout for Git. Docker and kubectl use their current contexts. Commands time out after 12 seconds and results are truncated. There is no write or arbitrary shell mode.
- DEVOPS_AWS=true adds S3 bucket listing and EC2 state summaries. Running these also requires local reads, the AWS CLI and your configured profile. Cloud calls may incur costs. There is no Linux agent.
- AI_PROVIDER=ollama uses a running local Ollama service at 127.0.0.1:11434. Set OLLAMA_MODEL to an installed model name. No automatic cloud fallback.
- AI_PROVIDER=groq requires GROQ_MODEL and GROQ_API_KEY. The dashboard only sends an excerpt after a separate click. Inspect the excerpt for private information. Pattern redaction can miss secrets. Never paste live credentials. Model suggestions are advisory.
- AI_CALL_LIMIT caps attempts per server process, including failures. It is not a monthly spending limit. Excerpts have at most 2,400 characters and replies request up to 280 generated tokens. Identical excerpts reuse in-memory answers for ten minutes. Usage and history reset on restart. The local session header is a browser guard, not user authentication. Do not publish this service, tunnel it or expose it to other users.

## Existing checkout

Apply DevOps-local.patch from the repo root at 689f188, without applying the earlier preview patch. The ZIP is a separate runnable edition and does not require the patch.

    git apply --check DevOps-local.patch
    git apply DevOps-local.patch
    cd backend
    npm test
    npm start

The patch switches the default server from Express to Node HTTP and replaces the earlier free-form agent route. Legacy tools remain in the repository but are disconnected. POST /api/agent/chat now previews a supported check. Except for health, API routes require X-Session from the local dashboard. Clients relying on unauthenticated requests or the previous response shape must adapt. Tests use fixtures for CLI and model results.
