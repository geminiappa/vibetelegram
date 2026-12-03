# EXLENT

Mobile-first real-time messenger. This branch is deployed independently from the original project.

## Stack
- Express + Socket.IO
- PostgreSQL (Neon)
- Responsive PWA interface

## Environment
Set DATABASE_URL to the Neon pooled or direct connection string. Keep it private. The app initializes its tables on first start.

## Deploy on Render
- Root directory: public
- Runtime: Node
- Build command: npm install
- Start command: npm start
- Health endpoint: /api/health

## Current foundation
- User registration and login
- Hashed passwords and revocable sessions
- Username search
- Persistent one-to-one chats and messages
- Socket.IO delivery and typing indicators
- Responsive desktop and mobile layouts
