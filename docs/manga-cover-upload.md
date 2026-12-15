# Create a manga and upload its cover

All writes require an active ADMIN bearer token. Create a manga using `POST /api/v1/mangas` with JSON (`title`, `slug`, and optional fields). The JSON `coverImage` field accepts an HTTP URL.

Upload a file separately using `POST /api/v1/mangas/:id/cover`:

```sh
curl "http://localhost:3000/api/v1/mangas/$MANGA_ID/cover" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F 'coverImage=@/path/to/cover.jpg'
```

JPEG, PNG and WebP files up to 5 MiB are supported. The server derives MIME and extension from file bytes, uploads to a unique `mangas/covers/` key and saves the public URL. Oversized HTTP uploads return 413; unsupported file content returns 400. A filename or client MIME label does not override the detected type.

Configure `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` and `R2_PUBLIC_URL`. The public URL domain must serve objects from that bucket. Credentials need object upload and delete access.

If a database write fails after uploading, the server retains the cover and logs the object key because the commit outcome may be unknown. Check database references before removing retained objects. Replacing a cover does not automatically delete the old URL, which may be shared or externally hosted.
