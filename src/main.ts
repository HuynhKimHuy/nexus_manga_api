import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import { setupApp } from './config/app.config.js';
import { setupSwagger } from './config/swagger.config.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const port = config.getOrThrow<number>('PORT');
  setupApp(app);
  setupSwagger(app);
  await app.listen(port);

  console.log(`Server running at http://localhost:${port}/api/v1`);
  console.log(`Swagger UI at http://localhost:${port}/docs`);
}
await bootstrap();
