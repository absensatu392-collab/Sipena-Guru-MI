import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireFirebaseAuth, type AuthenticatedRequest } from './server/authMiddleware.ts';
import { createDbRouter } from './server/dbRoutes.ts';
import { extractDocumentText } from './server/documentExtractor.ts';
import {
  analyzeDocument,
  chatAssistant,
  generateAssessment,
  generateDocument,
  generateStudentReportDescriptions,
  generateTeachingMaterial,
  generateWorksheet,
  reviseDocument,
  testApiKey,
  type DepthLevel,
  type LearningContextPayload,
} from './server/geminiService.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },
});

const learningContextSchema = z.object({
  madrasah: z.string().max(200).optional(),
  guru: z.string().max(200).optional(),
  tahunPelajaran: z.string().max(40).optional(),
  semester: z.string().max(20).optional(),
  kelas: z.string().max(80).optional(),
  fase: z.string().max(10).optional(),
  mapel: z.string().max(150).optional(),
  materi: z.string().max(400).optional(),
  alokasiWaktuJp: z.number().min(0).max(500).optional(),
  jumlahPertemuan: z.number().min(0).max(100).optional(),
  karakteristikSiswa: z.string().max(2000).optional(),
  kurikulum: z.string().max(200).optional(),
  referensiCp: z.string().max(4000).optional(),
  tujuanPembelajaran: z.string().max(4000).optional(),
  modelPembelajaran: z.string().max(200).optional(),
  metodePembelajaran: z.string().max(400).optional(),
  catatanTambahan: z.string().max(2000).optional(),
  sourceContentText: z.string().max(20000).optional(),
  referenceTexts: z
    .array(
      z.object({
        title: z.string().max(200),
        summary: z.string().max(5000).optional(),
        excerpt: z.string().max(10000),
      })
    )
    .max(5)
    .optional(),
});

const depthSchema = z.enum(['Ringkas', 'Standar', 'Lengkap']).optional();

function parseOrThrow<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw Object.assign(
      new Error(`Data permintaan tidak valid (${issue?.path.join('.') || 'body'}: ${issue?.message || 'invalid'}).`),
      { statusCode: 400 }
    );
  }
  return parsed.data;
}

function getHttpStatusForError(err: unknown): number {
  if (err instanceof multer.MulterError) {
    return err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  }
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const code = Number((err as { statusCode?: number }).statusCode);
    if (code >= 400 && code < 600) return code;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('tidak valid') || msg.includes('format berkas') || msg.includes('kosong')) {
    return 400;
  }
  if (msg.includes('kuota') || msg.includes('rate limit') || msg.includes('429')) {
    return 429;
  }
  return 500;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'SIPENA MI Backend',
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  app.use('/api/db', createDbRouter());

  // 1. Upload & Extract Reference Document (PDF, DOCX, TXT)
  app.post(
    '/api/documents/extract',
    requireFirebaseAuth,
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'Silakan pilih berkas PDF, DOCX, atau TXT untuk diunggah.' });
          return;
        }
        const extracted = await extractDocumentText(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        const analyzeFlag = req.body?.analyze !== 'false';
        const customTitle =
          typeof req.body?.title === 'string' && req.body.title.trim()
            ? req.body.title.trim().slice(0, 200)
            : req.file.originalname.slice(0, 200);
        const modelName = typeof req.body?.modelName === 'string' ? req.body.modelName : undefined;

        let analysis: Awaited<ReturnType<typeof analyzeDocument>> | null = null;
        let analysisWarning: string | null = null;
        if (analyzeFlag) {
          try {
            analysis = await analyzeDocument({
              title: customTitle,
              textContent: extracted.text,
              modelName,
              userId: req.uid,
            });
          } catch (aiErr) {
            analysisWarning =
              aiErr instanceof Error
                ? aiErr.message
                : 'Analisis ringkasan AI belum dapat diselesaikan.';
            console.warn('Reference AI analysis warning:', analysisWarning);
          }
        }

        res.json({
          fileName: req.file.originalname.slice(0, 200),
          fileType: extracted.fileType,
          fileSizeBytes: req.file.size,
          extractedText: extracted.text,
          charCount: extracted.charCount,
          truncated: extracted.truncated,
          analysis: analysis?.data ?? null,
          analysisWarning,
          modelUsed: analysis?.modelUsed ?? null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 2. generate-document
  const generateDocBodySchema = z.object({
    jenisDokumen: z.string().min(2).max(60),
    context: learningContextSchema,
    depth: depthSchema,
    modelName: z.string().max(120).optional(),
    options: z
      .object({
        modePenyusunan: z.string().max(80).optional(),
        pendekatanKktp: z.string().max(80).optional(),
        hariEfektif: z.number().int().min(1).max(300).optional(),
        jenisAdministrasi: z.string().max(80).optional(),
        kkm: z.number().int().min(0).max(100).optional(),
        targetPertemuan: z.number().int().min(1).max(24).optional(),
        selectedTpCodes: z.array(z.string().max(40)).max(30).optional(),
        semesterCakupan: z.enum(['1 Tahun', 'Ganjil', 'Genap']).optional(),
        hariSekolah: z.string().max(50).optional(),
        jpPerMinggu: z.number().int().min(1).max(20).optional(),
        jamCadangan: z.number().int().min(0).max(40).optional(),
        targetRpeSemester: z.enum(['1 Tahun', 'Ganjil', 'Genap']).optional(),
      })
      .optional(),
  });

  app.post(
    '/api/ai/generate-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(generateDocBodySchema, req.body);
        const started = Date.now();
        const result = await generateDocument({
          jenisDokumen: payload.jenisDokumen,
          context: payload.context as LearningContextPayload,
          depth: (payload.depth ?? 'Standar') as DepthLevel,
          modelName: payload.modelName,
          options: payload.options,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 3. revise-document
  const reviseDocBodySchema = z.object({
    jenisDokumen: z.string().min(2).max(60),
    currentData: z.record(z.string(), z.unknown()),
    instruction: z.string().min(3).max(2000),
    targetSection: z.string().max(80).optional(),
    context: learningContextSchema,
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/revise-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(reviseDocBodySchema, req.body);
        const started = Date.now();
        const result = await reviseDocument({
          jenisDokumen: payload.jenisDokumen,
          currentData: payload.currentData,
          instruction: payload.instruction,
          targetSection: payload.targetSection,
          context: payload.context as LearningContextPayload,
          modelName: payload.modelName,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 4. analyze-document
  const analyzeDocBodySchema = z.object({
    title: z.string().min(2).max(200),
    textContent: z.string().min(20).max(60000),
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/analyze-document',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(analyzeDocBodySchema, req.body);
        const started = Date.now();
        const result = await analyzeDocument({
          ...payload,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 5. generate-assessment
  const generateAssessmentBodySchema = z.object({
    context: learningContextSchema,
    jenisAsesmen: z.enum(['Diagnostik', 'Formatif', 'Sumatif']),
    jumlahSoal: z.number().int().min(1).max(40),
    bentukSoal: z.array(z.string().max(60)).min(1).max(7),
    tingkatKesulitan: z.string().min(2).max(80),
    indikatorFokus: z.string().max(1500).optional(),
    depth: depthSchema,
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/generate-assessment',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(generateAssessmentBodySchema, req.body);
        const started = Date.now();
        const result = await generateAssessment({
          ...payload,
          context: payload.context as LearningContextPayload,
          depth: (payload.depth ?? 'Standar') as DepthLevel,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 6. generate-worksheet
  const generateWorksheetBodySchema = z.object({
    context: learningContextSchema,
    depth: depthSchema,
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/generate-worksheet',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(generateWorksheetBodySchema, req.body);
        const started = Date.now();
        const result = await generateWorksheet({
          context: payload.context as LearningContextPayload,
          depth: (payload.depth ?? 'Standar') as DepthLevel,
          modelName: payload.modelName,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 7. generate-teaching-material
  const generateMaterialBodySchema = z.object({
    context: learningContextSchema,
    depth: depthSchema,
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/generate-teaching-material',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(generateMaterialBodySchema, req.body);
        const started = Date.now();
        const result = await generateTeachingMaterial({
          context: payload.context as LearningContextPayload,
          depth: (payload.depth ?? 'Standar') as DepthLevel,
          modelName: payload.modelName,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 8. AI Assistant Chat
  const chatBodySchema = z.object({
    message: z.string().min(1).max(8000),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().max(15000),
        })
      )
      .max(20)
      .default([]),
    context: learningContextSchema.optional(),
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/chat',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(chatBodySchema, req.body);
        const started = Date.now();
        const result = await chatAssistant({
          message: payload.message,
          history: payload.history,
          context: payload.context as LearningContextPayload | undefined,
          modelName: payload.modelName,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 9. Generate Student Report Descriptions
  const generateReportDescSchema = z.object({
    mapel: z.string().min(1).max(150),
    kelas: z.string().min(1).max(80),
    fase: z.enum(['A', 'B', 'C']),
    semester: z.enum(['Ganjil', 'Genap']),
    kkm: z.number().min(0).max(100),
    materiPokok: z.string().max(400).optional(),
    students: z
      .array(
        z.object({
          id: z.string().min(1).max(60),
          nama_siswa: z.string().min(1).max(120),
          nilai_formatif: z.number().min(0).max(100),
          nilai_sumatif: z.number().min(0).max(100),
          nilai_keterampilan: z.number().min(0).max(100),
          nilai_sas: z.number().min(0).max(100).optional(),
          sumatif_bab_summary: z.string().max(300).optional(),
          nilai_sikap: z.string().max(40),
          nilai_akhir: z.number().min(0).max(100),
          predikat: z.string().max(10),
          status_kktp: z.enum(['Tuntas', 'Perlu Bimbingan']),
        })
      )
      .min(1)
      .max(60),
    modelName: z.string().max(120).optional(),
  });

  app.post(
    '/api/ai/generate-report-descriptions',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(generateReportDescSchema, req.body);
        const started = Date.now();
        const result = await generateStudentReportDescriptions({
          ...payload,
          userId: req.uid,
        });
        res.json({
          ...result,
          durationMs: Date.now() - started,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // 10. Test API Key Connection
  const testKeySchema = z.object({
    apiKey: z.string().min(1).max(500),
    provider: z.string().max(40).optional(),
    modelName: z.string().max(120).optional(),
    baseUrl: z.string().max(300).optional(),
  });

  app.post(
    '/api/ai/test-key',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const payload = parseOrThrow(testKeySchema, req.body);
        const result = await testApiKey({
          apiKey: payload.apiKey,
          provider: payload.provider,
          modelName: payload.modelName,
          baseUrl: payload.baseUrl,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  // API Error Handler
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    const status = getHttpStatusForError(err);
    let message =
      err instanceof Error ? err.message : 'Terjadi kesalahan internal pada server SIPENA MI.';
    if (err instanceof multer.MulterError) {
      message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran berkas melebihi batas maksimal 10 MB.'
          : 'Berkas unggahan tidak valid atau gagal diterima server.';
    }
    if (status >= 500) {
      console.error(`[API ${status}] ${req.method} ${req.path}:`, err);
    }
    res.status(status).json({ error: message });
  });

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

createApp().catch((err) => {
  console.error('Gagal menjalankan server SIPENA MI:', err);
  process.exit(1);
});
