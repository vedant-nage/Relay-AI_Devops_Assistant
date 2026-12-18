# Relay frontend

React and Vite provide the dashboard, resource management and AI assistant.
The API uses relative /api paths and session cookies.

```sh
npm ci
npm run dev
```

With the backend running at http://127.0.0.1:5000, open
http://127.0.0.1:5173 for frontend development.

- `src/` — React application, dashboard components and styles.
- `scripts/` — Offline demo generation using the shared backend simulation.
- `legacy/` — Earlier inactive static UI preserved for reference.
- `dist/` — Generated production build, ignored by Git.

Run `npm run build` to compile the dashboard. Start the backend to serve the
compiled client with the API. Run `npm run preview` to generate
`Relay-preview.html`, a standalone simulated walkthrough that requires no
live infrastructure credentials.
