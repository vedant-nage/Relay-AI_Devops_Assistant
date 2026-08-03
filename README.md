# AI DevOps Copilot

An AI-powered DevOps assistant that helps you interact with common DevOps tools using natural language.

##  Features

-  Docker
  - List running containers
  - Inspect containers
  - View Docker information

-  Kubernetes
  - Show pods
  - List deployments
  - Check namespaces

-  Git
  - Check repository status
  - View branches
  - Show commit history

-  AWS
  - List EC2 instances
  - View S3 buckets
  - Retrieve cloud resources

---

##  Installation

Clone the repository:

```bash
git clone <repository-url>
cd ai-devops-copilot
```

Install dependencies:

```bash
npm install
```

Create a `.env` file and add your configuration:

```env
OPENAI_API_KEY=your_api_key
AWS_REGION=your_region
AWS_ACCESS_KEY_ID=your_access_key
AWS_SECRET_ACCESS_KEY=your_secret_key
```

Start the development server:

```bash
npm run dev
```

---

##  Example Requests

- Show docker containers
- Show Kubernetes pods
- Show git status
- Show EC2 instances

---

##  Tech Stack

- Node.js
- Express
- Docker
- Kubernetes
- AWS SDK
- OpenAI API

---
