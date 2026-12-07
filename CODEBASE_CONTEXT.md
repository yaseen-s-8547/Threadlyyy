# CODEBASE_CONTEXT.md

Repository guide for the `threadly/` application. This document describes the source currently present in the repository; generated/vendor directories, lockfiles, binaries, media, and `.env.local` are intentionally omitted. **No environment values are included.**

## 1. Project Overview & Tech Stack

**Purpose:** Threadly is a single-page support inbox for WhatsApp Business conversations. Agents sign in, filter/search customer threads, inspect paginated message history, mark conversations read, and send free-form replies while the 24-hour customer service window is open. Meta webhooks bring inbound messages and delivery receipts into the database, with server-side Socket.IO broadcasts intended to keep agent dashboards current.

**Tech Stack** (versions are package.json ranges, not lockfile-resolved versions):

| Area | Implementation |
| --- | --- |
| Frontend | Next.js `^14.2.35` App Router, React/React DOM `^18.3.1`, TypeScript `^5`, Tailwind CSS `^3.4.1` |
| Backend/API | Next.js Node.js route handlers; standalone Node HTTP + Socket.IO process |
| Database/ORM | MongoDB via Mongoose `^9.12.0`; collections/models `Conversation` and `Message` |
| Realtime | Socket.IO server/client `^4.8.4`; API-to-socket internal HTTP relay. Browser integration files are currently empty and UI freshness is provided by polling. |
| External APIs/Webhooks | Meta WhatsApp Cloud API (Graph version configurable; code fallback `v25.0`); Meta webhook verification and HMAC-SHA256 request signatures |
| Auth | Hard-coded demo agent records; `jose ^6.2.15` HS256 JWT session cookie (8h) and separate 60-second socket token |
| Validation/errors | `zod ^4.6.7` is installed but current route validation is hand-written; shared `AppError` types define API failures |
| Build/runtime | Node.js, npm scripts, Next.js, `tsx ^4.23.15`, TypeScript, `concurrently ^10.0.7`; Vitest `^5.1.0`, ESLint 8 |

### Environment Variables

The `.env.example` contains the first group below. Names not listed there but read by the simulator are marked optional/simulator-specific. Purposes are inferred from call sites and example comments. `.env.local` exists locally but was not read.

| Variable | Read in | Purpose / what breaks if missing |
| --- | --- | --- |
| `MONGODB_URI` | `src/server/db.ts:connectDB` | Required on first DB access; API data routes and webhook ingestion fail to connect without it. |
| `JWT_SECRET` | `src/server/auth.ts:getJwtSecret`; `socket-server/index.ts` | Required, at least 16 characters. Session and socket token signing/verification fail; socket server exits during startup if invalid. Must match in both processes. |
| `WHATSAPP_MOCK` | `src/server/whatsapp.ts:isMockMode` | Exact string `true` enables simulated sends. Otherwise live API mode is used and needs the phone ID and access token. |
| `WHATSAPP_PHONE_NUMBER_ID` | `src/server/whatsapp.ts:sendWhatsAppMessage`; send route; simulator | Required for live send URL; send route uses it for message `from` with fallback `business`; simulator uses a dummy fallback. |
| `WHATSAPP_ACCESS_TOKEN` | `src/server/whatsapp.ts:sendWhatsAppMessage` | Required only in live mode; without it outbound Cloud API calls fail with a config error. |
| `WHATSAPP_GRAPH_VERSION` | `src/server/whatsapp.ts:sendWhatsAppMessage` | Optional; live API uses code fallback `v25.0`. |
| `WHATSAPP_VERIFY_TOKEN` | `src/app/api/webhook/whatsapp/route.ts:GET` | Required to complete Meta's webhook subscription handshake; GET returns 500 if absent. |
| `META_APP_SECRET` | `src/server/verifySignature.ts:verifySignature`; simulator | Required for webhook POST signature verification. Without it, valid webhook requests are rejected (403). |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | `scripts/simulate.ts` | Simulator-only payload WABA ID; dummy value used if absent. Not read by runtime app routes. |
| `TEST_RECIPIENT_PHONE` | No runtime call site found | Present in `.env.example`, but currently unused. |
| `NEXT_PUBLIC_SOCKET_URL` | No active browser consumer found; `src/lib/socketClient.ts` is empty | Intended browser Socket.IO URL, but changing it currently has no effect. |
| `SOCKET_PORT` | `socket-server/index.ts` | Optional, default `3001`; invalid value makes socket server exit. |
| `SOCKET_INTERNAL_URL` | `src/server/realtime.ts:emitRealtime` | URL of standalone socket server. Missing value silently disables event relay (HTTP operation still succeeds). |
| `SOCKET_INTERNAL_SECRET` | `src/server/realtime.ts:emitRealtime`; `socket-server/index.ts` | Shared secret for internal event relay; missing disables sender; missing/shorter than 16 chars causes socket process exit. Must match. |
| `SOCKET_CORS_ORIGIN` | `socket-server/index.ts` | Comma-separated allowed browser origins; defaults to `http://localhost:3000`. Incorrect origin prevents browser Socket.IO connection. |
| `PORT` | No runtime call site found | In template only; Next.js uses its normal CLI port behavior. |
| `SIMULATOR_BASE_URL` | `scripts/simulate.ts` | Optional simulator target; defaults to `http://localhost:3000`. |
| `SIMULATOR_AGENT_EMAIL`, `SIMULATOR_AGENT_PASSWORD` | `scripts/simulate.ts` | Optional simulator login overrides; defaults correspond to demo agent credentials. |

## 2. Annotated Folder Structure

```text
threadly/
|-- .env.example                           # Environment variable template (names only in this guide)
|-- .eslintrc.json                         # Next Core Web Vitals and TypeScript lint presets
|-- .gitignore                              # Excludes local env, generated output and dependencies
|-- CODEBASE_CONTEXT.md                     # This repository guide
|-- FOLDER_STRUCTURE.md                     # Older generated tree snapshot; may be stale
|-- README.md                               # Create-Next-App starter instructions
|-- next.config.mjs                         # Next config (currently empty options)
|-- next-env.d.ts                           # Next generated TypeScript declarations
|-- package.json                            # Scripts and dependency declarations
|-- postcss.config.mjs                      # Tailwind PostCSS plugin
|-- tailwind.config.ts                      # Theme colors, fonts, shadows and animations
|-- tsconfig.json                           # Strict TS config and `@/*` -> `src/*` alias
|-- vitest.config.ts                        # Node Vitest config and alias
|-- scripts/                                # Developer utilities
|   `-- simulate.ts                         # Signed inbound webhook/status event simulator
|-- socket-server/                          # Separate realtime process
|   `-- index.ts                            # Authenticated Socket.IO + internal HTTP relay
`-- src/
    |-- app/                                # Next App Router pages, styles and API routes
    |   |-- api/
    |   |   |-- auth/                       # Agent authentication endpoints
    |   |   |   |-- login/route.ts
    |   |   |   |-- logout/route.ts
    |   |   |   |-- me/route.ts
    |   |   |   `-- socket-token/route.ts
    |   |   |-- conversations/route.ts      # Inbox listing
    |   |   |-- conversations/[id]/
    |   |   |   |-- messages/route.ts       # Paginated thread history
    |   |   |   `-- read/route.ts            # Mark thread read
    |   |   |-- messages/send/route.ts       # Outbound reply
    |   |   `-- webhook/whatsapp/route.ts    # Meta handshake and webhook receiver
    |   |-- fonts/                          # Local Geist font binaries (excluded)
    |   |-- globals.css                     # Tailwind base and global UI styles
    |   |-- layout.tsx                      # Root document, fonts and metadata
    |   `-- page.tsx                        # Auth bootstrap and inbox dashboard
    |-- components/                         # React interface components
    |   |-- ChatThread.tsx                  # Message history and paging
    |   |-- Composer.tsx                    # Outbound text composer
    |   |-- ConversationList.tsx             # Inbox list, filters and search
    |   |-- LoginForm.tsx                   # Agent login form
    |   `-- MessageBubble.tsx               # Message rendering and delivery status
    |-- lib/                                # Browser API, formatting and realtime helpers
    |   |-- apiClient.ts                    # Typed same-origin API client
    |   |-- format.ts                       # Display and date formatting helpers
    |   |-- socketClient.ts                 # Empty realtime client stub
    |   `-- useRealtime.ts                   # Empty realtime hook stub
    |-- server/                             # Server-side auth, persistence and integrations
    |   |-- models/                         # Mongoose persistence schemas
    |   |   |-- Conversation.ts
    |   |   `-- Message.ts
    |   |-- auth.ts                         # Demo auth and JWT tokens
    |   |-- db.ts                           # Cached Mongo connection
    |   |-- dto.ts                          # DB-to-client mapping
    |   |-- errors.ts                       # Typed application errors
    |   |-- ingest.ts                       # Webhook persistence and event generation
    |   |-- parseWebhook.test.ts             # Misnamed duplicate parser implementation
    |   |-- parseWebhook.ts                  # Meta payload normalization
    |   |-- realtime.ts                     # Internal socket-server HTTP relay
    |   |-- verifySignature.test.ts          # HMAC signature tests
    |   |-- verifySignature.ts               # Raw-body HMAC verification
    |   |-- whatsapp.ts                     # Mock/live Cloud API send
    |   `-- window.ts                       # 24-hour service-window rules
    `-- types/                              # Shared contracts and declarations
        |-- api.ts                          # API DTOs and response contracts
        |-- css.d.ts                        # CSS typing declaration
        |-- realtime.ts                     # Socket event/payload contracts
        `-- whatsapp.ts                     # Meta webhook payload types
```

## 3. Complete File Inventory

### Entrypoints, configuration and scripts

- **`package.json`**: Defines `dev`, `build`, `start`, `lint`, `test`, `test:watch`, `socket`, and `dev:all`; runtime dependencies are Next, React, Mongoose, jose, Socket.IO, and zod. Consumed by npm/Next/toolchain.
- **`next.config.mjs`**: Next config with no custom options. Read by Next CLI.
- **`next-env.d.ts`**: Generated Next type references; do not hand-edit. Included by TS.
- **`tsconfig.json`**: Strict, no-emit TypeScript config and `@/*` alias. Applies to all TS source.
- **`tailwind.config.ts`**: Adds Threadly palette, Geist families, shadows, rounded corner and animation utilities. Used by `globals.css` and components via Tailwind.
- **`postcss.config.mjs`**: Enables Tailwind in CSS build. Consumed by Next/PostCSS.
- **`.eslintrc.json`**: Extends Next Core Web Vitals and Next TypeScript rules.
- **`vitest.config.ts`**: Node test environment, `src/**/*.test.ts` include, alias mapping and mock cleanup. Used by `npm test`.
- **`.gitignore`**: Ignores dependencies, Next/build output, coverage, local env, TypeScript build info and logs.
- **`.env.example`**: Documents WhatsApp, Mongo, Socket.IO and auth variable names and intent; no runtime consumer.
- **`README.md`**: Still generic create-next-app instructions, not a deployment or product-specific guide.
- **`FOLDER_STRUCTURE.md`**: Older tree snapshot; omits current socket server, realtime and some routes/files, so use this document/tree instead.
- **`scripts/simulate.ts`**: CLI simulation harness; `loadEnvFile`, payload builders, `AgentSession`, argument parsing and main routine sign and POST fake inbound/status webhooks and poll APIs. Uses webhook signature helper logic, WhatsApp/API types; talks to running Next server. Simulator env names are noted above.
- **`socket-server/index.ts`**: Standalone Socket.IO server. Exposes `GET /health`, protected `POST /internal/emit`; verifies short-lived HS256 socket token, joins authenticated sockets to room `agents`, allows only `message:new`, `message:status`, `conversation:updated`. Depends on `@next/env` and Socket.IO; matches audience/event names from `src/server/auth.ts` and `src/types/realtime.ts`; receives HTTP events from `src/server/realtime.ts` and emits to browser clients.

### App shell, page and UI

- **`src/app/layout.tsx`**: `RootLayout`, metadata and viewport; loads local Geist font assets and `globals.css`. Wraps `src/app/page.tsx`.
- **`src/app/globals.css`**: Tailwind base/components plus focus, wallpaper, scrollbar, gradient and animation styling. Used across all UI.
- **`src/app/page.tsx`**: `HomePage` authenticates on boot (`getCurrentAgent`) then shows login or `Dashboard`; dashboard polls inbox every 4s, debounces search 300ms, filters, selects conversations, clears unread state, and composes `ConversationList`, `ChatThread`, `Composer`. Uses API client, formatting helpers and all top-level UI components.
- **`src/components/LoginForm.tsx`**: `LoginForm`, exported `LogoMark`; handles credentials, demo hint and submission via `login`. Demo credentials are hard-coded in this component and separately in `src/server/auth.ts`; coordinate changes.
- **`src/components/ConversationList.tsx`**: `ConversationList`, exported `Avatar`, `InboxFilter`; renders filter/search/list/loading/empty states and conversation rows. Receives data and selection handlers from `page.tsx`; uses `src/lib/format.ts`.
- **`src/components/ChatThread.tsx`**: `ChatThread` plus message merge/order/group helpers; loads newest messages and older cursor pages, polls message history every 3s, handles read marking and scroll/new-message indicators. Composes `MessageBubble`, `Avatar`; uses `apiClient` and formatters; parent supplies `Composer` footer.
- **`src/components/MessageBubble.tsx`**: `MessageBubble`, delivery status ticks and image placeholder; renders text/template/image representation, status and known Meta error hints. Consumes `MessageDTO` and formatting helpers.
- **`src/components/Composer.tsx`**: `Composer`; textarea, quick replies, length counter and 24h window gating; calls `sendMessage`, notifies parent, reports unauthorized/window errors. Depends on API client, formatting and conversation DTO.

### Browser libraries and shared contracts

- **`src/lib/apiClient.ts`**: `request`, `ApiClientError`, auth/list/history/read/send wrappers. Sends same-origin credentialed no-store requests, validates `{ok,data|error}` response shape. Used by page, login, thread and composer; routes are under `/api`.
- **`src/lib/format.ts`**: `cn`, date/day/list/window/unread formatting, phone/name/initials/avatar helpers, `truncate`. Used by conversation and message components.
- **`src/lib/socketClient.ts`**: Contains only `export {}`; no client Socket.IO setup yet. Not imported by active UI.
- **`src/lib/useRealtime.ts`**: Contains only `export {}`; no hook/event subscription yet. Not imported by active UI.
- **`src/types/api.ts`**: Shared `ConversationDTO`, `MessageDTO`, `AgentDTO`, status unions, success/failure envelope, page cursor and send request contracts. Used by API, server DTO and frontend.
- **`src/types/realtime.ts`**: `REALTIME_EVENTS`, payload/envelope unions and socket-token response. Used by API emitters and socket-server event allowlist (keep strings synchronized).
- **`src/types/whatsapp.ts`**: Meta Graph webhook structures and statuses/messages/errors. Used by webhook parser and simulator.
- **`src/types/css.d.ts`**: CSS module/type declaration support; consumed by TypeScript tooling.

### API routes

- **`src/app/api/auth/login/route.ts`**: `POST /api/auth/login`; validates email/password, authenticates demo record, issues JWT cookie. Uses `server/auth`, `server/errors`, API types; called by `lib/apiClient.login`.
- **`src/app/api/auth/logout/route.ts`**: `POST /api/auth/logout`; expires `threadly_session`. Called by `lib/apiClient.logout`.
- **`src/app/api/auth/me/route.ts`**: `GET /api/auth/me`; requires cookie and returns agent DTO. Called at page bootstrap.
- **`src/app/api/auth/socket-token/route.ts`**: `GET /api/auth/socket-token`; requires session and returns a 60-second audience-bound token. Present for browser socket auth but currently no active browser consumer.
- **`src/app/api/conversations/route.ts`**: `GET /api/conversations`; requires agent; filters by status, assignment, unread, escaped search; sorts recent/unread/oldest, limits up to 200, returns DTOs. Called by `page.tsx` polling.
- **`src/app/api/conversations/[id]/messages/route.ts`**: `GET /api/conversations/:id/messages`; validates ObjectId/cursor, returns newest-first page (default 30, max 100), cursor encodes timestamp + ObjectId. Called by `ChatThread`.
- **`src/app/api/conversations/[id]/read/route.ts`**: `POST /api/conversations/:id/read`; sets unread count to zero and emits `conversation:updated`. Called by page/thread.
- **`src/app/api/messages/send/route.ts`**: `POST /api/messages/send`; validates session/body/window, creates pending record before provider request, updates sent/failed state and inbox preview, emits `message:new`. Called by `Composer`.
- **`src/app/api/webhook/whatsapp/route.ts`**: `GET /api/webhook/whatsapp` verifies Meta challenge; `POST` reads raw text, validates `X-Hub-Signature-256`, parses JSON and calls ingestion. Uses `verifySignature`, `ingestWebhookPayload`; configured at Meta.

### Server services, models and tests

- **`src/server/auth.ts`**: Demo agent store, constant-time credential comparisons, session cookie settings, `createSessionToken`, `createSocketToken`, `verifySessionToken`, `getAgentFromRequest`, `requireAgent`. Uses jose and errors; all protected API routes rely on `requireAgent`; socket server mirrors socket token validation.
- **`src/server/db.ts`**: Cached `connectDB()` via `MONGODB_URI` and global Mongoose promise/connection cache. Used by all DB routes and ingestion.
- **`src/server/models/Conversation.ts`**: Mongoose `Conversation` schema/model: unique `waId`, name/phone, last-message preview/date, unread count, status (`open|resolved|pending`), assignment and 24h expiry; indexes inbox ordering and assignment.
- **`src/server/models/Message.ts`**: Mongoose `Message` schema/model: unique `waMessageId`, `conversationId`, endpoints, type/body/direction/status/error/timestamp; compound history index. Used by ingestion and message APIs.
- **`src/server/dto.ts`**: `toConversationDTO(s)`, `toMessageDTO(s)` whitelist internal Mongo records into client-safe ISO-string DTOs; used by APIs and realtime envelopes.
- **`src/server/errors.ts`**: `AppError`, `UnauthorizedError`, `NotFoundError`, `ValidationError`, `MetaApiError`, `isAppError`; used by routes and WhatsApp provider.
- **`src/server/window.ts`**: 24h constants and expiry/window predicates. Inbound ingestion updates expiry; send route and DTO/composer use window state.
- **`src/server/whatsapp.ts`**: `isMockMode`, `sendWhatsAppMessage`; mock mode returns generated wamid, live mode POSTs Graph API with 15s timeout and normalizes Meta errors. Called by send route.
- **`src/server/verifySignature.ts`**: `computeSignature`, `verifySignature`; timing-safe HMAC-SHA256 over exact raw body. Used by webhook route and simulator.
- **`src/server/parseWebhook.ts`**: `parseWebhook`; maps Meta `entry[].changes[].value.messages/statuses` into normalized events, translates unsupported media to textual placeholders and skips reactions/invalid data. Used by ingestion.
- **`src/server/ingest.ts`**: `ingestIncomingMessage`, `ingestStatusUpdate`, `ingestWebhookPayload`; performs idempotent insert and conversation upsert, unread/preview/window maintenance, monotonic status transitions and realtime envelope emission.
- **`src/server/realtime.ts`**: `emitRealtime`; sends internal-secret-protected POST to socket server with 1.5s timeout; returns false instead of failing parent request when relay unavailable.
- **`src/server/parseWebhook.test.ts`**: File name suggests parser tests, but contents duplicate the parser implementation and contain no Vitest `describe`/`it` suite; likely stale/incorrect test file. Actual parser source is `parseWebhook.ts`.
- **`src/server/verifySignature.test.ts`**: Vitest coverage for HMAC vectors, raw string/Buffer, malformed/missing signatures, tampering and env fallback. Imports `verifySignature.ts`.

## 4. System Architecture & End-to-End Data Flows

### High-Level Architecture

```text
┌─────────────────────────────┐         same-origin HTTP          ┌─────────────────────────┐
│ Browser: Next/React inbox   │ ─────────────────────────────────> │ Next.js App Router       │
│ page, list, thread, composer│ <───────────────────────────────── │ API handlers + services │
└─────────────┬───────────────┘       JSON DTO responses           └──────┬──────────┬─────┘
              │ Socket.IO connection (token endpoint exists;                  │          │
              │ active browser client is not implemented)                     │          │
              v                                                                 │          v
┌─────────────────────────────┐  POST /internal/emit        ┌────────────────┐  ┌──────────────────┐
│ Socket.IO server            │ <─────────────────────────── │ realtime.ts    │  │ MongoDB          │
│ room "agents"               │                              └────────────────┘  │ Conversation +   │
└─────────────────────────────┘                                                  │ Message models   │
              │ broadcasts allowed event                                          └──────────────────┘
              └──────────────────────────> connected browser clients

 Meta WhatsApp Cloud API ──webhook POST──> /api/webhook/whatsapp ──> signature/parser/ingest ──> MongoDB
          ^                                                                             │
          └──────────── outbound send via whatsapp.ts <──── /api/messages/send          └──> realtime relay
```

### Core Request & Event Lifecycles

1. **Agent login/session:** `LoginForm.handleSubmit` → `lib/apiClient.login` → `POST /api/auth/login` → `server/auth.authenticateAgent` checks the in-memory demo list → `createSessionToken` signs an 8-hour HS256 JWT → route sets HttpOnly, SameSite=Lax `threadly_session` cookie. On reload `HomePage.bootstrap` → `getCurrentAgent` → `GET /api/auth/me` → `requireAgent` parses/verifies cookie. Logout clears the cookie. This is not database-backed identity management.

2. **Inbound WhatsApp message:** Meta `POST /api/webhook/whatsapp` → route reads exact request bytes as text → `verifySignature` checks `X-Hub-Signature-256` using `META_APP_SECRET` → JSON parse → `ingestWebhookPayload` → `parseWebhook` normalizes message event → `ingestIncomingMessage` connects DB, upserts `Conversation` keyed by `waId`, inserts unique `Message.waMessageId`, increments unread, advances last activity/window, updates preview and reopens resolved thread → emits `message:new` via `emitRealtime` → socket server validates internal secret and broadcasts to `agents`. Duplicate IDs are ignored idempotently. UI presently discovers changes through its 4s/3s polling because client socket files are empty.

3. **Outbound reply:** `Composer` submit → `lib/apiClient.sendMessage` → `POST /api/messages/send` → `requireAgent`, validate conversation/text and `windowExpiresAt` → insert pending `Message` with placeholder unique wamid → `sendWhatsAppMessage` in mock or live Graph API mode → replace wamid and mark sent; on provider error mark failed and persist error details → update conversation preview → emit `message:new` → return message DTO. Later Meta status webhook passes through parser into `ingestStatusUpdate`; allowed transitions advance pending/sent → delivered/read/failed without regressing late receipts, then `message:status` is emitted.

4. **Inbox and thread read:** Dashboard calls `listConversations` → `GET /api/conversations` validates session, turns query params into Mongo filter/sort and returns DTO list. Selecting an unread conversation optimistically zeroes UI count and invokes `POST /api/conversations/:id/read` → atomic set to zero → `conversation:updated` relay. Thread loads newest `GET /api/conversations/:id/messages`, reverses for display, requests older pages with opaque timestamp/id cursor, merges by message ID and polls every 3s. On incoming messages, visible thread marks conversation read; hidden tab defers until visible.

5. **Socket authentication and relay:** A signed-in browser can call `GET /api/auth/socket-token` → `createSocketToken` signs an audience `threadly-socket` token valid 60s → Socket.IO middleware in `socket-server/index.ts` verifies HS256 signature/expiry/audience and joins `agents`. Server API calls `emitRealtime` → POST `/internal/emit` with `x-internal-secret` → allowlisted event emitted to room. This is backend-ready but frontend connection/subscriptions are not implemented (`src/lib/socketClient.ts` and `useRealtime.ts` are empty).

## 5. Modification Playbook (Where to Edit for Common Tasks)

| Change / Feature Goal | Primary Files to Modify | Side Effects / Coupled Files to Check |
| :--- | :--- | :--- |
| Add a new authenticated API endpoint | `src/app/api/<path>/route.ts` | `src/server/auth.ts`, `src/server/errors.ts`, `src/types/api.ts`, `src/lib/apiClient.ts`, UI caller |
| Change conversation/message fields | `src/server/models/Conversation.ts`, `src/server/models/Message.ts` | `src/server/ingest.ts`, routes, `src/server/dto.ts`, `src/types/api.ts`, all UI consumers; indexes and existing Mongo data |
| Change Meta webhook payload mapping | `src/server/parseWebhook.ts`, `src/types/whatsapp.ts` | `src/server/ingest.ts`, `src/server/verifySignature.ts`, `src/app/api/webhook/whatsapp/route.ts`, `scripts/simulate.ts`, tests |
| Change webhook verification/security | `src/app/api/webhook/whatsapp/route.ts`, `src/server/verifySignature.ts` | Raw body must be signed before JSON parsing; Meta secret and simulator signature behavior |
| Modify outbound message behavior | `src/app/api/messages/send/route.ts`, `src/server/whatsapp.ts` | `src/server/window.ts`, message statuses/schema, webhook status ingestion, `Composer`, `MessageBubble`, mock/live env settings |
| Add/change API response field | `src/types/api.ts`, `src/server/dto.ts` | Matching route, realtime payload and components; maintain DTO whitelist |
| Add realtime event | `src/types/realtime.ts`, emitting route/service | `socket-server/index.ts` `ALLOWED_EVENTS`, payload types and browser client subscription (currently absent) |
| Implement live browser updates | `src/lib/socketClient.ts`, `src/lib/useRealtime.ts`, `src/app/page.tsx`, `src/components/ChatThread.tsx` | `GET /api/auth/socket-token`, `NEXT_PUBLIC_SOCKET_URL`, `src/types/realtime.ts`; retain polling fallback if desired |
| Change login/user model | `src/server/auth.ts`, `src/components/LoginForm.tsx` | `/api/auth/login`, session claims/cookie, `AgentDTO`, socket-token path; remove duplicate hard-coded demo credential definitions |
| Change inbox filtering/sorting | `src/components/ConversationList.tsx`, `src/app/page.tsx` | `src/lib/apiClient.ts`, `src/app/api/conversations/route.ts`, Mongo indexes in Conversation model |
| Change message history pagination | `src/components/ChatThread.tsx`, `src/lib/apiClient.ts` | `src/app/api/conversations/[id]/messages/route.ts`, cursor ordering/index in `Message.ts` |
| Change visual system/layout | `src/app/globals.css`, `tailwind.config.ts`, relevant component | `src/app/layout.tsx` font wiring and shared utility use |
| Extend simulator | `scripts/simulate.ts` | Webhook contract/types, `META_APP_SECRET`, demo credentials and API paths |

## 6. Known Risks, Technical Debt & Guardrails

- **Two processes are required for realtime relay:** `npm run dev:all` starts Next and Socket.IO; `npm run dev` starts only the web app. API calls deliberately tolerate a missing/down socket process, so a successful API response does not prove realtime delivery.
- **Realtime client is unfinished:** socket token API and server relay exist, but `src/lib/socketClient.ts` and `src/lib/useRealtime.ts` contain only `export {}` and are not wired to the dashboard. Polling is the actual UI freshness mechanism.
- **Raw webhook bytes matter:** never parse/re-serialize before HMAC verification; signature is over exact request body. A missing `META_APP_SECRET` rejects all posts. Webhook GET verification uses a distinct `WHATSAPP_VERIFY_TOKEN`.
- **Session and socket token audience must stay distinct:** session tokens have no audience and are rejected if they contain one; socket tokens must use `threadly-socket`, match JWT secret and short TTL expected by standalone server.
- **Socket event names and room are duplicated across boundaries:** keep `REALTIME_EVENTS` in `src/types/realtime.ts` aligned with `ALLOWED_EVENTS` and `AGENTS_ROOM = "agents"` in `socket-server/index.ts`; internal relay secret must match.
- **Demo authentication is not production identity:** credentials/passwords and agent rows are hard-coded in `src/server/auth.ts`, with a duplicate demo hint in `LoginForm.tsx`. There is no user DB, role system, or agent authorization granularity.
- **Mongo idempotency depends on unique indexes:** Conversation `waId` and Message `waMessageId` uniqueness underpin concurrent upsert handling and webhook retries. Pending outbound placeholder is replaced with provider wamid; preserve uniqueness behavior and failure handling.
- **Status order is deliberately monotonic:** `ingest.ts` only permits forward transitions; `failed` is effectively terminal. Altering status semantics can produce stale/out-of-order receipt regressions.
- **24-hour free-form window is enforced server-side:** expiry is based on last inbound timestamp; equality at expiry is closed. Current UI describes template support but send route only implements text/free-form messages and returns `WINDOW_CLOSED`; template sending is not implemented.
- **Media is represented, not retrieved:** parser maps image to an image type and caption/placeholder, while `MessageBubble` displays a generic Photo tile. Meta media download/storage is absent; other media types become textual placeholders.
- **Read state is currently per conversation, globally shared:** marking read sets one conversation `unreadCount` to zero, with no per-agent read cursor. A user's mark-read affects all agents.
- **Database DTOs are explicit allowlists:** update `src/server/dto.ts` when exposing new schema fields; do not spread raw Mongoose documents into API payloads.
- **Polling and cursor assumptions:** inbox poll interval 4s; thread history 3s; history is timestamp/ObjectId descending and cursor base64url of `<timestampMs>:<id>`. Preserve tie-breaking semantics and reverse newest-first API pages for display.
- **Environment template contains dead/unused knobs:** `PORT`, `TEST_RECIPIENT_PHONE`, `NEXT_PUBLIC_SOCKET_URL`, and `WHATSAPP_BUSINESS_ACCOUNT_ID` (runtime; simulator does use WABA ID) do not all affect the live UI. Verify call sites before treating a template variable as operational.
- **Test coverage gap:** `verifySignature.test.ts` has actual Vitest tests; `parseWebhook.test.ts` currently duplicates parser source without test cases, so parser behavior has no effective test suite in this repository despite the filename.
- **Dependencies/config drift:** zod is installed but unused for request validation; `README.md` is starter boilerplate and `FOLDER_STRUCTURE.md` is stale. Update docs/config alongside feature or operational changes.
