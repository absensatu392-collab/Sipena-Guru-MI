import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createApiApp } from './server/app.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createApiApp();

  // Serve local face recognition models in both dev and prod
  const faceModelsDir = path.resolve(process.cwd(), 'public', 'face-models');
  if (fs.existsSync(faceModelsDir)) {
    app.use('/face-models', express.static(faceModelsDir, { maxAge: '7d' }));
  }

  // Frontend Vite Middleware (Dev) or Static Dist (Prod)
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build frontend belum tersedia. Jalankan npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SIPENA MI server aktif pada http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server SIPENA MI:', err);
  process.exit(1);
});
