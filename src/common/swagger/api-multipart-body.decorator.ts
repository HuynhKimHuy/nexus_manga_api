import { ApiBody, type ApiBodyOptions } from '@nestjs/swagger';

export function ApiMultipartBody(options: ApiBodyOptions): MethodDecorator {
  // The reflected @Body schema describes text fields after Multer runs.
  // Swagger must use the full multipart schema, including binary file fields.
  const metadata = { ...options, standardSchema: null };
  return ApiBody(metadata);
}
