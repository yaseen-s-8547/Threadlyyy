# Folder Structure

`
.
├── .env.example
├── .eslintrc.json
├── .gitignore
├── FOLDER_STRUCTURE.md
├── next-env.d.ts
├── next.config.mjs
├── package-lock.json
├── package.json
├── postcss.config.mjs
├── README.md
├── scripts/
│   └── simulate.ts
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/
│   │   │   │   ├── login/
│   │   │   │   │   └── route.ts
│   │   │   │   ├── logout/
│   │   │   │   │   └── route.ts
│   │   │   │   └── me/
│   │   │   │       └── route.ts
│   │   │   ├── conversations/
│   │   │   │   ├── [id]/
│   │   │   │   │   ├── messages/
│   │   │   │   │   │   └── route.ts
│   │   │   │   │   └── read/
│   │   │   │   │       └── route.ts
│   │   │   │   └── route.ts
│   │   │   ├── messages/
│   │   │   │   └── send/
│   │   │   │       └── route.ts
│   │   │   └── webhook/
│   │   │       └── whatsapp/
│   │   │           └── route.ts
│   │   ├── favicon.ico
│   │   ├── fonts/
│   │   │   ├── GeistMonoVF.woff
│   │   │   └── GeistVF.woff
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── ChatThread.tsx
│   │   ├── Composer.tsx
│   │   ├── ConversationList.tsx
│   │   ├── LoginForm.tsx
│   │   └── MessageBubble.tsx
│   ├── lib/
│   │   ├── apiClient.ts
│   │   └── format.ts
│   ├── server/
│   │   ├── auth.ts
│   │   ├── db.ts
│   │   ├── dto.ts
│   │   ├── errors.ts
│   │   ├── ingest.ts
│   │   ├── models/
│   │   │   ├── Conversation.ts
│   │   │   └── Message.ts
│   │   ├── parseWebhook.test.ts
│   │   ├── parseWebhook.ts
│   │   ├── verifySignature.test.ts
│   │   ├── verifySignature.ts
│   │   ├── whatsapp.ts
│   │   └── window.ts
│   └── types/
│       ├── api.ts
│       └── whatsapp.ts
├── tailwind.config.ts
├── tsconfig.json
└── vitest.config.ts
`
