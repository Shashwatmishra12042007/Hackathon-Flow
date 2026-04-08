# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## StudySync Hackathon App

A full-stack study tool prototype built on the existing api-server artifact.

### Files Added

| File | Purpose |
|---|---|
| `artifacts/api-server/src/routes/hackathon.ts` | Two API routes: POST /api/login and POST /api/generate-question |
| `artifacts/api-server/public/index.html` | Split-screen frontend: login overlay + left (Jitsi) + right (AI Tutor) |
| `artifacts/api-server/public/script.js` | Frontend logic: login, Jitsi embed, Gemini AI question fetch |

### Credentials (hardcoded for demo)
- **Username**: `student`
- **Password**: `hackathon`

### Environment Secrets
- `GEMINI_API_KEY` — Google Gemini API key, used server-side only in `/api/generate-question`

### How it works
1. User logs in via `POST /api/login` (simulated auth with hardcoded credentials)
2. User types a subject and clicks "Find Partner"
3. Jitsi video call is embedded in the left panel (room name = subject)
4. `POST /api/generate-question` is called — server uses `GEMINI_API_KEY` to ask Gemini for a multiple-choice question, returns JSON
5. Question and 4 answer options are displayed in the right panel; clicking an option reveals if it's correct
