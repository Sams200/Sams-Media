import cluster from 'node:cluster';
import os from 'node:os';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableShutdownHooks();

  const doc = new DocumentBuilder()
    .setTitle('Sams Media')
    .setDescription('Social Media SQL vs NOSQL')
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc));

  await app.listen(process.env.PORT ?? 3000);
}

async function main() {
  // cluster mode: fork one Nest worker per CPU core (override with
  // WEB_CONCURRENCY=N) so parallel benchmarks saturate the database instead
  // of one process' single JS event loop
  const workers = Number(process.env.WEB_CONCURRENCY ?? os.cpus().length);
  if (cluster.isPrimary && workers > 1) {
    console.log(`cluster primary ${process.pid}: forking ${workers} workers`);
    for (let i = 0; i < workers; i++) cluster.fork();
    cluster.on('exit', (w) => {
      console.warn(`worker ${w.process.pid} exited, restarting`);
      cluster.fork();
    });
    return;
  }
  await bootstrap();
}
await main();