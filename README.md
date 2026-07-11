# Identity Reconciliation Service

An enterprise-ready backend REST API built with **Node.js**, **Express.js**, **Prisma ORM**, **PostgreSQL**, and **TypeScript** that identifies and links multiple customer contacts belonging to the same person.

---

## Project Overview

Customers often use different email addresses or phone numbers for different transactions (e.g. purchases, inquiries). This service reconciles separate contact records under a unified cluster, establishing relationships between them using a primary contact. It returns the entire linked graph of matching emails, phone numbers, and secondary IDs.

---

## Architecture

This project is built using a clean, layered **MVC (Model-View-Controller)** architecture to promote decoupling, maintainability, and clean code principles:

1. **Configuration Layer (`src/config`)**: Manages environment variables and settings.
2. **Routing Layer (`src/routes`)**: Exposes endpoint definitions, binds Zod validation schemas, and documents endpoints using Swagger JSDoc.
3. **Validation & Middlewares (`src/middlewares`)**: Validates request structures strictly, intercepts and logs server requests, and intercepts error bubbles globally.
4. **Controller Layer (`src/controllers`)**: Decouples API inputs/normalizations from core code, acting as a thin gateway.
5. **Service Layer (`src/services`)**: Contains the database business logic.
6. **Data Access Layer (`src/db` & `prisma`)**: Instantiates the Prisma database client and holds DB models.

```mermaid
graph TD
    Client[HTTP Client] -->|POST /api/identify| Router[Router Layer]
    Router -->|Validate Body| ValidateMiddleware[Zod Validate Middleware]
    ValidateMiddleware -->|Normalize & Forward| Controller[Controller Layer]
    Controller -->|Invoke business rules| Service[Service Layer]
    Service -->|Recursive BFS Query / Tx Merge| DB[PostgreSQL via Prisma]
    Service -->|Return Response| Controller
    Controller -->|HTTP 200 JSON| Client
    
    %% Error Handling path
    Router -.->|Uncaught Exception| ErrorMiddleware[Global Error Middleware]
    Service -.->|Throws ApiError| ErrorMiddleware
    ErrorMiddleware -.->|HTTP 400/500 JSON| Client
```

---

## Folder Structure

```
task1/
├── prisma/
│   ├── migrations/             # Database SQL migration scripts
│   └── schema.prisma           # Prisma database schema definition
├── src/
│   ├── config/
│   │   └── index.ts            # Central environment variables configuration
│   ├── controllers/
│   │   └── identityController.ts # Controller handling API request normalizations
│   ├── db.ts                   # Prisma client singleton instance
│   ├── middlewares/
│   │   ├── error.ts            # Global error handling middleware
│   │   ├── logging.ts          # Custom request logger middleware
│   │   └── validate.ts         # Zod validation schema interceptor
│   ├── routes/
│   │   ├── identify.ts         # /identify route with validation & Swagger specs
│   │   └── index.ts            # Route aggregator
│   ├── server.ts               # Server bootstrapping entrypoint
│   ├── services/
│   │   └── identityService.ts  # Core reconciliation and BFS graph resolver
│   ├── types/
│   │   └── index.ts            # Shared TS types and interfaces
│   └── utils/
│       ├── ApiError.ts         # Custom error class for custom status codes
│       └── catchAsync.ts       # Decorator to catch async request handler errors
├── tests/
│   └── identify.test.ts        # Automated integration test suite
├── .env                        # Development environment variables
├── .env.test                   # Test environment variables
├── jest.config.js              # Jest configuration settings
├── package.json                # Project dependencies and script definitions
├── README.md                   # Project documentation
└── tsconfig.json               # TypeScript compiler options
```

---

## Business Logic Explanation

When an identification request (`POST /api/identify`) containing an `email` and/or a `phoneNumber` arrives:

### Recursive BFS Connected Component Finder
1. The service seeds search sets with the incoming request's `email` and `phoneNumber`.
2. It executes a **Breadth-First Search (BFS)** graph query loop:
   - Queries the database for all records matching the current search parameters.
   - If records are found, their emails, phone numbers, and parent `linkedId`s are added back into the search queues.
   - It recursively expands downward to pull in child contacts (secondaries pointing to matched primaries).
   - The loop runs until no new emails, phone numbers, or links are found, guaranteeing that the **entire connected graph** is retrieved.

### Resolution Cases
- **CASE 1**: If no contacts are found, a new `PRIMARY` contact is created and returned.
- **CASE 2**: If contacts are found but introducing the request introduces no new information, the existing cluster is returned without duplicates.
- **CASE 3**: If a contact is found and introducing the request adds a new email or phone, a `SECONDARY` contact is created pointing directly to the resolved primary contact.
- **CASE 4**: If the request bridges two different `PRIMARY` contacts, a merge is triggered in a **transaction**:
  - The older primary contact (earliest `createdAt`) remains `PRIMARY`.
  - The newer primary contact is updated to `SECONDARY` with `linkedId` pointing to the older primary.
  - All secondary contacts of the newer primary are collapsed (their `linkedId`s are updated to point directly to the older primary).
- **CASE 5**: If the request matches secondary contacts, they are recursively resolved to their ultimate primary contacts, and merged or linked accordingly.

---

## Environment Variables

Copy `.env` variables to configure the database connection.

```env
DATABASE_URL="postgresql://postgres:password@localhost:5432/identity_reconciliation?schema=public"
PORT=3000
NODE_ENV=development
```

---

## Installation & Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Run Database Migration
Apply the migrations to sync the schema with PostgreSQL:
```bash
npx prisma migrate dev --name init
```

### 3. Generate Prisma Client
```bash
npx prisma generate
```

---

## Running the Server

Start the development server using `ts-node-dev`:
```bash
npm run dev
```
The server will boot on port `3000` by default. 
- Swagger documentation will be available at: `http://localhost:3000/api-docs`
- Reconcile endpoint: `POST http://localhost:3000/api/identify`

---

## Running Tests

Run the integration tests (using Jest and Supertest):
```bash
npm test
```

---

## API Examples

### Request
`POST /api/identify`

```json
{
  "email": "abc@gmail.com",
  "phoneNumber": "9999999999"
}
```

### Response
```json
{
  "contact": {
    "primaryContactId": 1,
    "emails": [
      "abc@gmail.com",
      "xyz@gmail.com"
    ],
    "phoneNumbers": [
      "9999999999",
      "8888888888"
    ],
    "secondaryContactIds": [
      23,
      45
    ]
  }
}
```
