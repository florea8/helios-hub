# Helios

[![CI](https://github.com/florea8/helios-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/florea8/helios-hub/actions/workflows/ci.yml)

A social network built around interests. People who care about the same things find each other, talk problems through, and start projects together in rooms with live chat, tasks and voice.

![The feed](docs/screenshots/feed.png)

| A project room | A profile |
|---|---|
| ![A room with chat and tasks](docs/screenshots/room.png) | ![A profile with interests and posts](docs/screenshots/profile.png) |

## Features

**Find people and questions**
- Pick your interests; the "For you" feed shows posts about them
- Posts with up to three interests, a picture, likes and replies
- Mark your question solved, and filter the feed to unsolved ones
- Search posts, people and topics; suggestions of people who share your interests

**Work together in rooms**
- A room per project, opened from a post in the feed
- Live chat with @mentions, file sharing (members only) and a room assistant
- Tasks with start and due dates, priorities and deadline reminders
- Voice calls between members, with mute and a speaking indicator
- Owners, moderators and members; ownership can be handed over

**Stay in touch**
- Friends, direct messages with typing indicators and unread counts
- Live notifications for requests, likes, replies, mentions and tasks
- Public or private profiles with links

**Accounts and safety**
- Password change that signs out other devices, and account deletion
- Limits on failed logins per account and per address
- Room content, files and calls only reach members
- Light and dark theme

## Tech Stack

**Backend:** Node.js, Express 5, SQLite (better-sqlite3), Socket.IO, JWT, Joi, Multer, express-rate-limit

**Frontend:** React 19, Vite, React Router 7, Socket.IO client, simple-peer (WebRTC voice)

**Tests:** `node:test` integration tests against the real server, run in GitHub Actions

## Project Structure

```
helios/
├── backend/          # Express API + Socket.IO server
│   ├── config/       # Database, schema and settings
│   ├── controllers/  # Route handlers
│   ├── middleware/   # Auth, validation, rate limiting, error handling
│   ├── routes/       # API routes
│   ├── socket/       # Live events: messages, rooms, voice signalling
│   ├── test/         # API and live-event tests (node:test)
│   ├── uploads/      # Uploaded files (gitignored)
│   └── utils/        # Tokens, images, notifications, deadline checker
├── docs/screenshots/ # Pictures for this README
└── frontend/         # React app
    └── src/
        ├── components/
        ├── context/
        ├── hooks/
        ├── pages/
        ├── services/
        └── styles/
```

## Getting Started

### Prerequisites

- Node.js 22 or newer
- npm 9 or newer

### Installation

```bash
# Installs the root, backend and frontend dependencies
npm run install:all
```

### Environment Variables

Copy the example files:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Then give `JWT_SECRET` in `backend/.env` a random value of at least 32 characters; the server will not start without one. This makes one:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Variables in `backend/.env`:

| Variable | Description |
|----------|-------------|
| `JWT_SECRET` | Signs sign-in tokens. Required, at least 32 random characters |
| `PORT` | Server port (default `5000`) |
| `NODE_ENV` | `development` or `production` |
| `DATABASE_URL` | SQLite file path (default `./helios.db`) |
| `UPLOAD_DIR` | Where uploaded files are kept (default `backend/uploads`) |
| `CORS_ORIGINS` | Comma-separated addresses allowed to call the API (default `http://localhost:5173`) |
| `JWT_EXPIRES_IN` | How long a sign-in lasts (default `7d`) |
| `GROQ_API_KEY` | Optional. Lets the room assistant use an AI model; without it, it gives built-in answers |
| `RATE_LIMIT_*` | Optional request limits; see `backend/.env.example` |

`frontend/.env` has one variable, `VITE_API_URL`, the address of the backend (default `http://localhost:5000`).

### Running in Development

```bash
npm run dev
```

This starts the backend on port 5000 and the frontend on port 5173.

### Running the Tests

```bash
npm test
```

Each test file starts the real server on a free port with a fresh database, then talks to it the way the app does, over HTTP and Socket.IO. They need no setup and leave nothing behind.

### Building for Production

```bash
npm run build
```

The built frontend is in `frontend/dist/`.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start backend and frontend in watch mode |
| `npm run dev:backend` | Start the backend only |
| `npm run dev:frontend` | Start the frontend only |
| `npm test` | Run the backend tests |
| `npm run build` | Build the frontend for production |
| `npm run install:all` | Install all dependencies |
| `npm run format` | Format code with Prettier |

## License

MIT
