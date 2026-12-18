# Chapter publishing

Run database migrations before using page endpoints: npm run migration:run

1. POST /api/v1/mangas/:mangaId/chapters with multipart fields `number`, optional `title`, and `images`. This creates a published chapter and its pages together. All write requests require an active ADMIN bearer token.
2. To edit an existing chapter, PATCH its status to `draft`, then POST /api/v1/mangas/:mangaId/chapters/:chapterId/pages with `images` and optional `startPage` (defaults to 1).
3. GET /api/v1/mangas/:mangaId/chapters/:chapterId/pages with the admin token to check order and image URLs.
4. PATCH the chapter with `{ "status": "published" }` after editing.

Each image batch accepts 1–100 JPEG, PNG or WebP files, at most 15 MiB per image and 100 MiB combined. The combined limit is enforced while receiving file streams.
Files are sorted naturally by filename, ignoring case: 1.jpg, 2.jpg, 10.jpg.
Filenames do not have to start at 1 or be consecutive. For example, sending
12.jpg, 3.jpg, 5.jpg produces reading order 3.jpg → 5.jpg → 12.jpg.
With default startPage=1 these receive internal pageNumber values 1, 2, 3.
The publish continuity check applies to these reading positions, not filenames.
Equivalent names (such as 02.JPG and 2.jpg) retain their order in the request.
Page numbers are assigned consecutively from startPage; numbers in filenames only
determine ordering. Send startPage=51 to append pages 51–100 after a 50-page batch.
The response is HTTP 201 with { "pages": [...] }, in reading order. Each page has
id, pageNumber, url, contentType and numeric sizeBytes.

The existing POST /pages/:pageNumber endpoint still accepts one image field.
Page positions are positive PostgreSQL integers. Upload order does not affect reading order.
Duplicate numbers return 409. Published chapters reject uploads with 409;
set status to draft to add pages. Publishing requires at least one ready page
and consecutive page numbers starting at 1. Check the final page count yourself:
the API cannot know whether you intended to upload additional pages.

R2 uses the same configuration as manga covers. Files go through the API;
do not set multipart Content-Type manually in Postman. All files are validated before
uploading. R2 uploads happen outside the database transaction, with at most eight concurrent image uploads per request. Page order is preserved regardless of upload completion order. On an upload failure, no new images are scheduled and all in-flight uploads settle before cleanup begins. Before saving, the API
locks the chapter and rechecks draft status and page conflicts. All page records are
saved in one transaction. R2 failures before the database write trigger best-effort cleanup. Once saving starts, failures retain the uploaded objects and log their keys because a lost COMMIT response may hide a successful commit. Reconcile retained keys with database references before deleting them. Manga/chapter deletion removes page records transactionally before cleaning storage.
Page replacement/deletion and direct .zip/.cbr uploads are not included.

Anonymous callers and ordinary readers can only list/read published chapters and their pages. Draft reads require an active ADMIN bearer token; public draft detail/page requests return 404 and a draft list filter returns an empty list. R2 URLs remain public: changing chapter status does not revoke URLs that have already been shared.

## Import a CBZ

After setting an existing chapter to draft, send with an admin bearer token:

POST /mangas/:mangaId/chapters/:chapterId/pages/import

Postman Body → form-data:

| Key       | Type | Value                   |
| --------- | ---- | ----------------------- |
| archive   | File | chapter.cbz             |
| startPage | Text | Optional, defaults to 1 |

Returns HTTP 201 with { "pages": [...] }, identical to batch image upload.
Import does not change chapter status. Check GET /pages, then PATCH status to published.

Images inside subfolders are included. Sorting uses the image basename, ignoring
folders: 3.jpg → 5.jpg → 12.jpg. Equal names keep archive entry order.
JPEG, PNG and WebP are supported. ComicInfo.xml, other non-image entries, hidden
files and __MACOSX metadata are ignored. Encrypted, damaged and unsafe-path archives
are rejected. No files are extracted onto the server filesystem.

There is no fixed image-count or archive-entry-count limit. Size limits remain:
15 MiB per image, 100 MiB archive and total extracted images. Unsupported image formats are ignored; no supported
images returns 400. All images are validated before R2 uploads. Import reuses batch
transaction and cleanup logic, retaining objects if a database commit outcome is unknown.

## Diagnose an upload that stops progressing

The API logs multipart arrival as `upload.request.start`, before file parsing and
controller execution. A pending request logs `upload.request.waiting` every 15
seconds: `stage=receiving` means the incoming request has not been fully received;
`stage=processing` means the request stream is complete but the response is pending.
An interrupted request/response logs `upload.request.aborted` or
`upload.response.closed`.

Chapter upload stages log `upload.stage.start`, `upload.stage.done`,
`upload.stage.failed` and a 15-second `upload.stage.waiting` heartbeat. Stages cover
CBZ extraction, database checks, R2 uploads, and database saves. R2 heartbeat fields
include completed/total images, successfully uploaded/total bytes, and active page
numbers. An individual failed PUT logs `upload.page.failed` immediately, even while
the worker pool is still waiting for sibling uploads to settle. These logs diagnose
waiting; they do not add timeouts or retries. Request logs use requestId; stage logs
use chapterId, mangaId or uploadId. No request bodies, credentials, or filenames are
logged by these diagnostics.

After deploying the updated image, follow logs on the API host while reproducing:

```bash
docker compose --env-file .env.production -f compose.prod.yaml logs -f --since=2m api
```

If no arrival log appears for a multipart upload, investigate the browser,
frontend and reverse proxy before assuming R2 is responsible. This requires the
updated API image and normal log/warn logging to be enabled. Backend stage logs do
not measure the earlier browser-to-frontend upload.
