<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

Run commands from the `nexus-manga-api` directory. `ConfigModule` loads the
backend-local `.env`; existing process environment variables take precedence.
To create it, copy `.env.example` to `.env`. `PORT` is required and must be an
integer from `1` to `65535`; the example uses `3000`.

The backend `.env.example` includes the PostgreSQL settings used by both Docker
Compose and the API. Set these values in `nexus-manga-api/.env`.
PostgreSQL is published at `127.0.0.1:5544` and listens on `5432` inside the
container. `POSTGRES_PORT` is the host port; keep it at `5544` when another local
database uses `5432`. The environment schema validates all `POSTGRES_*` settings.
From this directory, use `docker compose up -d postgres` to create or update the
container, `docker compose stop postgres` to stop it, and `docker compose start
postgres` to start it again. Automatic restart is disabled.

## Run with Docker

Build from the backend directory:

```bash
docker build -f Dockerfile -t nexus-manga-api .
docker run --rm --env-file .env -p 3000:3000 nexus-manga-api
```

Create `.env` from `.env.example` and set `POSTGRES_HOST` and `POSTGRES_PORT`
to a PostgreSQL address reachable from the container. `127.0.0.1` inside the
API container refers to that container. When sharing a Docker network with the
workspace PostgreSQL service, use `POSTGRES_HOST=postgres` and
`POSTGRES_PORT=5432`, and pass `--network <network-name>` to `docker run`.

The image runs compiled JavaScript as the unprivileged `node` user and includes
only production dependencies. Environment files are excluded from the image.
Apply database migrations separately before starting the API; the existing
`npm run migration:run` command runs from the backend directory with development
dependencies installed and database connection variables set.

## Production with Docker Compose

Use the standalone `compose.prod.yaml` file from the backend directory:

```bash
cp .env.production.example .env.production
# Fill in POSTGRES_PASSWORD, both JWT RSA keys (Base64), and all R2 settings.
docker compose --env-file .env.production -f compose.prod.yaml config --quiet
docker compose --env-file .env.production -f compose.prod.yaml up -d --build --wait
```

The stack starts PostgreSQL 18, waits for it to be ready, runs pending compiled
migrations using the production image, then starts the API. A migration failure
prevents the API from starting. The API uses the non-root user from the Dockerfile,
has a `/api/v1/health` healthcheck, and restarts automatically along with PostgreSQL.
Container logs rotate at 10 MiB with three files per service.

The API is published at `127.0.0.1:3000` by default. Nginx on the host accepts
Internet requests and forwards them to `http://127.0.0.1:3000`. Keep
`API_BIND_HOST=127.0.0.1` so the backend port is only accessible on the host.
Change `PORT` for another host port and update the Nginx upstream accordingly;
the container still listens on `3000`. PostgreSQL has no published host port. Its
data persists in the `nexus-manga-production_postgres_data` volume, separate
from the development stack. Uploaded images remain in the configured R2 bucket.
The `/api/v1/health` check verifies HTTP availability; it does not probe PostgreSQL or R2.

After updating the source, run the same `up -d --build --wait` command to rebuild
and apply new migrations. To inspect or stop the production stack:

```bash
docker compose --env-file .env.production -f compose.prod.yaml ps -a
docker compose --env-file .env.production -f compose.prod.yaml logs --tail=100 api migrate
docker compose --env-file .env.production -f compose.prod.yaml down
```

`down` keeps database data. Adding `-v` deletes the production database volume.
The `.env.production` file is ignored by Git and excluded from the image.

## Database migrations

Run these commands from the backend directory with the PostgreSQL environment
variables configured as described above. Use `npm run migration:run` (including
`run`), not `npm migration:run`.

```bash
# list applied and pending migrations
npm run migration:show

# apply all pending migrations
npm run migration:run

# revert the most recently applied migration
npm run migration:revert

# create an empty migration to write SQL manually
npm run migration:create -- src/database/migrations/AddMangaIndexes

# generate a migration by comparing registered entities with the database
npm run migration:generate -- src/database/migrations/UpdateMangas
```

Migration files in `src/database/migrations` are discovered automatically. The
scripts run TypeScript directly with the ESM loader; no build is required.
`migration:create` works without a database connection. The other commands need
PostgreSQL running. The `Mangas` entity is registered in both
`src/database/data-source.ts` and `src/app.module.ts`. Register future entities
in both configurations before using them or generating migrations.

## Seed manga genres

`scripts/seed-genres.sql` inserts 46 common manga genres with Vietnamese names,
slugs and descriptions. Run the existing database migrations first. The seed
uses one transaction and skips existing slugs, preserving their IDs, names,
descriptions and manga associations when repeated.

From the repository root on the Docker host, with the development PostgreSQL
service running:

```bash
npm run seed:genres:docker
```

For the stack in `compose.prod.yaml`:

```bash
docker compose --env-file .env.production -f compose.prod.yaml exec -T postgres \
  sh -c 'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < scripts/seed-genres.sql
```

The SQL file is streamed from the host; it does not need to be copied into the
PostgreSQL image. The seed does not access R2 or change existing manga data.

## Code checks and formatting

```bash
# format source, tests, and configuration files
npm run format

# check formatting, lint, TypeScript, and unit tests
npm run check

# integration tests
npm run test:e2e
```

For formatting on save in VS Code, install the recommended
`esbenp.prettier-vscode` extension. Workspace settings are provided for opening
either the parent workspace or the backend directory.

All API routes use the `/api/v1` prefix, for example `/api/v1/users` and `/api/v1/mangas`.
Swagger remains available at `/docs`.

## DTOs, validation, and internal types

This project uses NestJS 12's Standard Schema support with Zod:

- `modules/<module>/dto/*.dto.ts` contains HTTP request/response schemas and
  their inferred TypeScript types (`z.infer<typeof schema>`). Response files
  use the `*-response.dto.ts` suffix.
- `@Body({ schema })` and `@Query({ schema })` attach request schemas to the
  global `ZodValidationPipe`. It validates and normalizes incoming values before
  the controller calls a service. UUID/integer route parameters use Nest parse
  pipes. Multipart text fields also use DTO schemas; file content and storage
  limits are checked separately.
- Services accept validated DTO values and enforce business rules, permissions,
  and database constraints. They do not parse the same HTTP payload again.
  Non-HTTP callers must validate untrusted input at their own entry point.
- `modules/<module>/types/*.type.ts` contains internal contracts such as
  `LoginResult`, `RefreshResult`, and file storage records.
  These types are compile-time contracts and do not need a Zod schema merely
  because they are TypeScript types.
- `modules/<module>/mappers/*.mapper.ts` explicitly maps entities to public
  response DTOs, excluding credentials and serializing dates where needed.
- Response schemas describe the JSON contract for Swagger and contract tests.
  Declaring a response schema does not enable runtime response validation.
  Internal `LoginResult` and `RefreshResult` contain the refresh token and its
  `Date` expiry so the controller can set a cookie. Only their public `response`
  is returned as the JSON payload.

This follows [NestJS validation](https://docs.nestjs.com/techniques/validation)
and its [Standard Schema OpenAPI support](https://docs.nestjs.com/openapi/types-and-parameters).

## API response format

All JSON responses use a shared envelope. Clients read the resource from `data`:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "OK",
  "data": { "id": "550e8400-e29b-41d4-a716-446655440000" },
  "meta": null,
  "error": null,
  "requestId": "550e8400-e29b-41d4-a716-446655440001",
  "timestamp": "2026-12-10T19:00:00.000+07:00",
  "path": "/api/v1/users/550e8400-e29b-41d4-a716-446655440000"
}
```

Paginated lists return an array in `data` and
`meta: { page, limit, total, totalPages }` at the same level. Other results have
`meta: null`. Empty results use `data: null` or an empty array for lists.

Errors use the same metadata with `success: false`, `data: null`, `meta: null`,
and `error: { code, message, details? }`. Validation errors include field/message
pairs in `error.details`; clients should use `error.code` for program logic.
`message` contains the HTTP status text on success and the public error message
on failure. `statusCode` matches the HTTP response status. `requestId` matches
the `X-Request-ID` header, and `path` excludes query parameters.

JSON date-times (`timestamp`, `createdAt`, `updatedAt`, `emailVerifiedAt`, and
other `Date` values) use ISO 8601 in `Asia/Ho_Chi_Minh`, for example
`2026-12-10T19:00:00.000+07:00`. This represents the same instant as
`2026-12-10T12:00:00.000Z`. The API does not change database timestamps, JWT epoch
seconds, or token expiry arithmetic. HTTP `Date` and cookie `Expires` headers
remain GMT as required by their wire format. Ordinary text strings are not
rewritten as dates.

Authentication uses an HttpOnly refresh-token cookie:

| Route                                    | Input                                      | JSON `data`                                   |
| ---------------------------------------- | ------------------------------------------ | --------------------------------------------- |
| `POST /api/v1/auth/login`                | `{ email, password }`                      | `{ accessToken, tokenType, expiresIn, user }` |
| `POST /api/v1/auth/refresh`              | Refresh-token cookie; no body (or `{}`)    | `{ accessToken, tokenType, expiresIn }`       |
| `POST /api/v1/auth/logout`               | No credentials required; no body (or `{}`) | `null`                                        |
| `POST /api/v1/auth/revoke-refresh-token` | No credentials required; no body (or `{}`) | `null`                                        |

Login issues RS256 access and refresh JWTs with separate `tokenUse` claims.
The refresh JWT is stored in an `HttpOnly`, `SameSite=Lax` cookie scoped to
`/api/v1/auth`. Refresh issues a new access token and keeps the same refresh
JWT and its original expiry.
`Secure` is enabled when `NODE_ENV=production`, so production requests require
HTTPS. Local development accepts HTTP. Refresh tokens are never returned in JSON
or accepted in the request body. Clients read access tokens from
`body.data.accessToken` and login user data from `body.data.user`.

Logout and `revoke-refresh-token` clear the browser cookie and return 200 even
when credentials are missing or expired. They accept no account identifiers.
Copies of issued JWTs remain valid until their original expiry. The access guard
verifies the signature, expiry, token type and claims without a session lookup.

All manga/chapter creation, updates, chapter deletion, cover uploads, page uploads,
and CBZ imports require a Bearer access token and an active `ADMIN` account.
`PATCH /api/v1/users/:id/profile` requires an active account whose ID matches `:id`;
admins cannot edit another account's profile through this route. Missing or invalid
credentials return 401; insufficient permissions or a banned account return 403.
Roles and account status are read from the database on each protected request, so
existing tokens do not retain permissions after a ban or demotion. Registration
and existing read endpoints remain public.

The global `AuthorizationGuard` enforces `@Authorize('admin')` and
`@Authorize('profile-owner')` policies on these routes. New protected endpoints
must declare the appropriate policy. The decorator also documents Bearer
authentication and 401/403 responses in Swagger.

Cookie deletion uses the same path, HttpOnly, SameSite and Secure attributes as
creation and performs no database queries. The `revoke-refresh-token` endpoint
is retained for existing clients and has the same cookie cleanup behavior as logout.

Refresh returns 401 for missing, invalid, expired or wrong-type tokens and
403 for a banned account, clearing the rejected cookie. Transient server errors
preserve it. Reusing a valid refresh JWT does not invalidate it or extend its expiry.
Historical session-table migrations remain unchanged; the authentication flow
no longer registers session entities, repositories or services.

Postman stores `Set-Cookie` automatically: log in, then call refresh or revoke on
the same host without a JSON token. Logout does not require a Bearer token.
Browser clients should use `credentials: 'include'` (or
Axios `withCredentials: true`); frontend and API must use a deployment compatible
with the cookie's `SameSite=Lax` policy. Cross-origin browser access also requires
an explicitly allowed CORS origin with credentials on the API or a same-origin proxy.
Swagger on `/docs` uses the browser cookie established by login. **Authorize**
accepts the access token for protected resource endpoints.

Paginated clients still read `body.data` and `body.meta`. HTTP 204, 304, HEAD,
and streamed files retain their standard HTTP body behavior. Swagger documents
JSON envelopes; `/docs-json` remains an OpenAPI document.

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## API documentation (Swagger)

After starting the API (`npm run start:dev`), open:

- Swagger UI: <http://localhost:3000/docs>
- OpenAPI JSON: <http://localhost:3000/docs-json>
- OpenAPI YAML: <http://localhost:3000/docs-yaml>

Use the configured `PORT` if it differs from `3000`. Swagger UI includes
**Try it out** for calling the running API. Documentation covers the app routes
and manga list/detail/create/update endpoints, including query parameters,
request examples, responses, and error formats. Request schemas are generated
from the same Zod schemas used for validation by NestJS Swagger's native Standard
Schema support. Setup is in `src/config/swagger.config.ts`.

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

This project is already instrumented. Create a free account at [observe.nestjs.com](https://observe.nestjs.com), add an application, and paste the generated app key and secret into the `ObserveModule.forRoot()` call in `src/app.module.ts`.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
