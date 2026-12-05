import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, FilePlus2, FileSpreadsheet, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { AiRevisionBar } from '../components/ai/AiRevisionBar';
import { LearningContextPanel } from '../components/ai/LearningContextPanel';
import { escapeHtml, nl2brHtml, PrintPreviewModal } from '../components/ai/PrintPreviewModal';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/LoadingState';
import { Select } from '../components/ui/Select';
import { Textarea } from '../components/ui/Textarea';
import { useAuth } from '../hooks/useAuth';
import { useLearningContext } from '../hooks/useLearningContext';
import { useToast } from '../hooks/useToast';
import { aiService } from '../services/aiService';
import { curriculumDataService } from '../services/curriculumDataService';
import type { DocumentStatus, JournalEntryRow, TeacherJournal } from '../types/database';
import {
  dedupeClassText,
  extractErrorMessage,
  formatClassLabel,
  formatDateTimeId,
} from '../utils/format';

interface TeacherAdminPageProps {
  mode: 'administrasi-guru' | 'laporan-hasil-belajar';
}

const ADMIN_TYPES = [
  'Jurnal Mengajar',
  'Jurnal Kelas',
  'Agenda Guru',
  'Daftar Hadir',
  'Daftar Nilai',
  'Catatan Perkembangan Siswa',
  'Program Remedial',
  'Program Pengayaan',
  'Refleksi Pembelajaran',
];

export function TeacherAdminPage({ mode }: TeacherAdminPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    draftContext,
    selectedContextId,
    depth,
    modelName,
    madrasahs,
    teachers,
    years,
    subjects,
    classes,
    buildPromptContext,
  } = useLearningContext();

  const isReportMode = mode === 'laporan-hasil-belajar';

  const [loadingList, setLoadingList] = useState(true);
  const [journals, setJournals] = useState<TeacherJournal[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [docId, setDocId] = useState<string | null>(null);
  const [versionNum, setVersionNum] = useState(1);
  const [status, setStatus] = useState<DocumentStatus>('Draft');

  const [jenisAdministrasi, setJenisAdministrasi] = useState(
    isReportMode ? 'Laporan Hasil Belajar' : 'Jurnal Mengajar'
  );
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [judul, setJudul] = useState('');
  const [entries, setEntries] = useState<JournalEntryRow[]>([]);
  const [catatanNaratif, setCatatanNaratif] = useState('');
  const [rekomendasi, setRekomendasi] = useState('');

  const [generating, setGenerating] = useState(false);
  const [revising, setRevising] = useState(false);
  const [saving, setSaving] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TeacherJournal | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setJenisAdministrasi(isReportMode ? 'Laporan Hasil Belajar' : 'Jurnal Mengajar');
    setEditingId(undefined);
    setDocId(null);
    setJudul('');
    setEntries([]);
    setCatatanNaratif('');
    setRekomendasi('');
  }, [isReportMode]);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      const list = await curriculumDataService.listJournals(user.uid);
      setJournals(list);
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Gagal memuat data administrasi',
        description: extractErrorMessage(err),
      });
    } finally {
      setLoadingList(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadIntoEditor = (j: TeacherJournal) => {
    setEditingId(j.id);
    setDocId(j.document_id);
    setVersionNum(j.version_number);
    setStatus(j.status);
    setJenisAdministrasi(j.jenis_administrasi);
    setTanggal(j.tanggal || new Date().toISOString().slice(0, 10));
    setJudul(j.judul || '');
    setEntries(Array.isArray(j.entries) ? j.entries : []);
    setCatatanNaratif(j.catatan_naratif || '');
    setRekomendasi(j.rekomendasi_tindak_lanjut || '');
  };

  const resetEditor = () => {
    setEditingId(undefined);
    setDocId(null);
    setVersionNum(1);
    setStatus('Draft');
    setJudul('');
    setEntries([]);
    setCatatanNaratif('');
    setRekomendasi('');
  };

  const handleGenerate = async () => {
    if (!user) return;
    setGenerating(true);
    try {
      const targetDocKind = isReportMode ? 'Laporan Hasil Belajar' : jenisAdministrasi;
      const res = await aiService.generateDocument<{
        judul: string;
        entries: JournalEntryRow[];
        catatan_naratif: string;
        rekomendasi_tindak_lanjut: string;
      }>({
        userId: user.uid,
        jenisDokumen: targetDocKind,
        context: buildPromptContext(),
        depth,
        modelName,
        options: { jenisAdministrasi: targetDocKind },
      });
      const entriesRes = Array.isArray(res.data.entries) ? res.data.entries : [];
      setJudul(res.data.judul ?? '');
      setEntries(entriesRes);
      setCatatanNaratif(res.data.catatan_naratif ?? '');
      setRekomendasi(res.data.rekomendasi_tindak_lanjut ?? '');
      showToast({
        variant: 'success',
        title: `${targetDocKind} berhasil disusun AI`,
        description: `${entriesRes.length} baris catatan siap dilengkapi atau dicetak.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Gagal menyusun dokumen',
        description: extractErrorMessage(err),
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleRevise = async (instruction: string) => {
    if (!user) return;
    setRevising(true);
    try {
      const targetDocKind = isReportMode ? 'Laporan Hasil Belajar' : jenisAdministrasi;
      const res = await aiService.reviseDocument<{
        judul: string;
        entries: JournalEntryRow[];
        catatan_naratif: string;
        rekomendasi_tindak_lanjut: string;
      }>({
        userId: user.uid,
        jenisDokumen: targetDocKind,
        currentData: {
          judul,
          entries,
          catatan_naratif: catatanNaratif,
          rekomendasi_tindak_lanjut: rekomendasi,
        },
        instruction,
        context: buildPromptContext(),
        modelName,
      });
      setJudul(res.data.judul ?? '');
      setEntries(Array.isArray(res.data.entries) ? res.data.entries : []);
      setCatatanNaratif(res.data.catatan_naratif ?? '');
      setRekomendasi(res.data.rekomendasi_tindak_lanjut ?? '');
      showToast({ variant: 'success', title: 'Dokumen berhasil direvisi oleh AI' });
    } catch (err) {
      showToast({ variant: 'error', title: 'Gagal merevisi dokumen', description: extractErrorMessage(err) });
    } finally {
      setRevising(false);
    }
  };

  const handleSave = async () => {
    if (!user) return;
    if (judul.trim().length < 3 || entries.length === 0) {
      showToast({ variant: 'error', title: 'Judul minimal 3 karakter dan minimal 1 baris entri tabel wajib diisi.' });
      return;
    }
    setSaving(true);
    try {
      const saved = await curriculumDataService.saveJournal(
        user.uid,
        {
          document_id: docId,
          learning_context_id: selectedContextId || null,
          academic_year_id: draftContext.academic_year_id || null,
          class_id: draftContext.class_id || null,
          subject_id: draftContext.subject_id || null,
          teacher_id: draftContext.teacher_id || null,
          jenis_administrasi: isReportMode ? 'Laporan Hasil Belajar' : jenisAdministrasi,
          judul,
          tanggal: tanggal || null,
          semester: draftContext.semester ?? null,
          entries,
          catatan_naratif: catatanNaratif,
          rekomendasi_tindak_lanjut: rekomendasi,
          status,
          version_number: versionNum,
        },
        {
          madrasah_id: draftContext.madrasah_id || null,
          teacher_id: draftContext.teacher_id || null,
          academic_year_id: draftContext.academic_year_id || null,
          class_id: draftContext.class_id || null,
          subject_id: draftContext.subject_id || null,
          learning_context_id: selectedContextId || null,
          semester: draftContext.semester ?? null,
          fase: draftContext.fase,
        },
        editingId
      );
      loadIntoEditor(saved);
      await loadAll();
      showToast({ variant: 'success', title: 'Dokumen tersimpan ke database & arsip' });
    } catch (err) {
      showToast({ variant: 'error', title: 'Gagal menyimpan dokumen', description: extractErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await curriculumDataService.removeJournal(deleteTarget.id);
      if (editingId === deleteTarget.id) resetEditor();
      await loadAll();
      showToast({ variant: 'success', title: 'Dokumen dihapus' });
      setDeleteTarget(null);
    } catch (err) {
      showToast({ variant: 'error', title: 'Gagal menghapus', description: extractErrorMessage(err) });
    } finally {
      setDeleting(false);
    }
  };

  const filteredList = useMemo(() => {
    return journals
      .filter((j) =>
        isReportMode
          ? j.jenis_administrasi === 'Laporan Hasil Belajar'
          : j.jenis_administrasi !== 'Laporan Hasil Belajar'
      )
      .filter(
        (j) =>
          j.judul.toLowerCase().includes(searchTerm.toLowerCase()) ||
          j.jenis_administrasi.toLowerCase().includes(searchTerm.toLowerCase())
      );
  }, [journals, isReportMode, searchTerm]);

  const activeMadrasah = madrasahs.find((m) => m.id === draftContext.madrasah_id) || madrasahs[0];
  const activeTeacher = teachers.find((t) => t.id === draftContext.teacher_id) || teachers[0];
  const activeYear = years.find((y) => y.id === draftContext.academic_year_id) || years[0];
  const subjName = subjects.find((s) => s.id === draftContext.subject_id)?.nama_mapel || '';
  const clsInfo = classes.find((c) => c.id === draftContext.class_id);
  const semesterLabel = draftContext.semester || activeYear?.semester || 'Ganjil';
  const periodLabel = activeYear
    ? `Semester ${semesterLabel} · Tahun Pelajaran ${activeYear.tahun_pelajaran}`
    : `Semester ${semesterLabel}`;

  const printHtml = useMemo(() => {
    const kelasLabel = clsInfo ? formatClassLabel(clsInfo, 'paren') : `Fase ${draftContext.fase}`;
    return `
      <table class="meta-table">
        <tr><td style="width:26%"><strong>Madrasah</strong></td><td>${escapeHtml(activeMadrasah?.nama_madrasah || '—')}</td></tr>
        <tr><td><strong>Jenis Dokumen</strong></td><td>${escapeHtml(jenisAdministrasi)}</td></tr>
        <tr><td><strong>Tanggal</strong></td><td>${escapeHtml(tanggal)}</td></tr>
        <tr><td><strong>Mata Pelajaran</strong></td><td>${escapeHtml(subjName || '—')}</td></tr>
        <tr><td><strong>Kelas / Fase</strong></td><td>${escapeHtml(kelasLabel)} · Fase ${escapeHtml(draftContext.fase)}</td></tr>
        <tr><td><strong>Semester / Tahun Pelajaran</strong></td><td>${escapeHtml(periodLabel)}</td></tr>
        <tr><td><strong>Guru / Penyusun</strong></td><td>${escapeHtml(activeTeacher?.nama_lengkap || '—')}</td></tr>
      </table>
      <h2>Rincian Tabel</h2>
      <table>
        <thead>
          <tr>
            <th style="width:18%">${isReportMode ? 'Aspek / Mata Pelajaran' : 'Identitas / Topik'}</th>
            <th style="width:14%">${isReportMode ? 'Kode / TP' : 'Waktu / Pertemuan'}</th>
            <th style="width:32%">Uraian / Deskripsi Capaian</th>
            <th style="width:14%">${isReportMode ? 'Nilai / Predikat' : 'Status / Hasil'}</th>
            <th style="width:22%">Catatan</th>
          </tr>
        </thead>
        <tbody>
          ${entries
            .map(
              (r) =>
                `<tr><td>${escapeHtml(r.kolom_utama)}</td><td>${escapeHtml(r.waktu_atau_kode)}</td><td>${nl2brHtml(r.uraian)}</td><td>${escapeHtml(r.status_atau_nilai)}</td><td>${nl2brHtml(r.catatan)}</td></tr>`
            )
            .join('')}
        </tbody>
      </table>
      <h2>Catatan Naratif</h2>${nl2brHtml(catatanNaratif)}
      <h2>Rekomendasi Tindak Lanjut</h2>${nl2brHtml(rekomendasi)}
    `;
  }, [
    jenisAdministrasi,
    tanggal,
    entries,
    catatanNaratif,
    rekomendasi,
    isReportMode,
    activeMadrasah,
    activeTeacher,
    subjName,
    clsInfo,
    draftContext.fase,
    periodLabel,
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {isReportMode ? 'Laporan Hasil Belajar Siswa MI' : 'Administrasi Guru Madrasah'}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {isReportMode
            ? 'Susun rekap nilai, deskripsi capaian kompetensi naratif, dan rekomendasi tindak lanjut untuk wali murid.'
            : 'Kelola 9 jenis administrasi guru MI: Jurnal Mengajar, Agenda Guru, Daftar Hadir, Daftar Nilai, Remedial, Pengayaan, dan Refleksi.'}
        </p>
      </div>

      <LearningContextPanel
        compactByDefault
        mode="administrasi-guru"
        linkedSourceLabel={
          isReportMode
            ? 'Mode: Laporan Hasil Belajar Siswa'
            : `Jenis Dokumen: ${jenisAdministrasi}`
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8 min-w-0 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {isReportMode ? (
                  <Award className="h-5 w-5 text-[#0f764a]" />
                ) : (
                  <FileSpreadsheet className="h-5 w-5 text-[#0f764a]" />
                )}
                <h2 className="text-base font-semibold text-slate-900">
                  {isReportMode ? 'Penyusun Laporan Hasil Belajar' : 'Editor Administrasi Guru'}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {editingId && (
                  <Button size="sm" variant="ghost" onClick={resetEditor} icon={<FilePlus2 className="h-3.5 w-3.5" />}>
                    Buat Baru
                  </Button>
                )}
                <Button loading={generating} onClick={handleGenerate} icon={<Sparkles className="h-4 w-4" />}>
                  {isReportMode ? 'Susun Laporan dengan AI' : 'Susun Format & Draf AI'}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {!isReportMode ? (
                <Select
                  label="Jenis Administrasi"
                  value={jenisAdministrasi}
                  onChange={(e) => setJenisAdministrasi(e.target.value)}
                  options={ADMIN_TYPES.map((t) => ({ value: t, label: t }))}
                />
              ) : (
                <Input label="Jenis Dokumen" value="Laporan Hasil Belajar" disabled />
              )}
              <Input
                label="Tanggal"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
              />
              <Input
                label="Judul Dokumen"
                placeholder={isReportMode ? 'Laporan Hasil Belajar Kelas 4' : `${jenisAdministrasi} — Kelas 4`}
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-800">
                  Tabel Data ({entries.length} baris)
                </h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setEntries((prev) => [
                      ...prev,
                      {
                        kolom_utama: '',
                        waktu_atau_kode: '',
                        uraian: '',
                        status_atau_nilai: '',
                        catatan: '',
                      },
                    ])
                  }
                  icon={<Plus className="h-3.5 w-3.5" />}
                >
                  Tambah Baris
                </Button>
              </div>

              {entries.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  Klik tombol AI di atas untuk menyiapkan format tabel beserta contoh pengisian yang siap disesuaikan.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="p-2 text-left">{isReportMode ? 'Aspek / Mapel' : 'Topik / Nama'}</th>
                        <th className="p-2 text-left w-28">{isReportMode ? 'Kode TP' : 'Waktu'}</th>
                        <th className="p-2 text-left">Uraian / Deskripsi</th>
                        <th className="p-2 text-left w-28">{isReportMode ? 'Nilai' : 'Status'}</th>
                        <th className="p-2 text-left">Catatan</th>
                        <th className="p-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {entries.map((row, idx) => (
                        <tr key={idx} className="align-top">
                          <td className="p-2">
                            <input
                              type="text"
                              value={row.kolom_utama}
                              onChange={(e) =>
                                setEntries((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, kolom_utama: e.target.value } : r))
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={row.waktu_atau_kode}
                              onChange={(e) =>
                                setEntries((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, waktu_atau_kode: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <textarea
                              rows={2}
                              value={row.uraian}
                              onChange={(e) =>
                                setEntries((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, uraian: e.target.value } : r))
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={row.status_atau_nilai}
                              onChange={(e) =>
                                setEntries((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, status_atau_nilai: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={row.catatan}
                              onChange={(e) =>
                                setEntries((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, catatan: e.target.value } : r))
                                )
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                            />
                          </td>
                          <td className="p-2">
                            <button
                              type="button"
                              onClick={() => setEntries((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Textarea
                label="Catatan Naratif"
                rows={4}
                value={catatanNaratif}
                onChange={(e) => setCatatanNaratif(e.target.value)}
              />
              <Textarea
                label="Rekomendasi Tindak Lanjut"
                rows={4}
                value={rekomendasi}
                onChange={(e) => setRekomendasi(e.target.value)}
              />
            </div>
          </div>

          {entries.length > 0 && (
            <AiRevisionBar
              status={status}
              onStatusChange={setStatus}
              onSave={handleSave}
              saving={saving}
              onRevise={handleRevise}
              revising={revising}
              onPrint={() => setPrintOpen(true)}
              canDelete={Boolean(editingId)}
              onDelete={() => {
                const found = journals.find((j) => j.id === editingId);
                if (found) setDeleteTarget(found);
              }}
              saveLabel={editingId ? 'Perbarui Dokumen' : 'Simpan Dokumen'}
            />
          )}
        </div>

        <aside className="xl:col-span-4 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-5 space-y-4 h-fit">
          <h2 className="text-sm font-semibold text-slate-900">
            {isReportMode ? 'Laporan Tersimpan' : 'Administrasi Tersimpan'} ({filteredList.length})
          </h2>
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari dokumen..."
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-[#0f764a] focus:outline-none"
            />
          </div>

          {loadingList ? (
            <LoadingState rows={4} />
          ) : filteredList.length === 0 ? (
            <EmptyState
              icon={<FileSpreadsheet className="h-5 w-5" />}
              title="Belum ada dokumen tersimpan"
              description="Susun catatan administrasi atau laporan lalu simpan ke arsip."
            />
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {filteredList.map((j) => (
                <li key={j.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => loadIntoEditor(j)}
                    className="text-left w-full min-w-0 flex-1 cursor-pointer group"
                  >
                    <p
                      className={`text-sm font-semibold break-words line-clamp-2 group-hover:text-[#0f764a] ${
                        editingId === j.id ? 'text-[#0f764a]' : 'text-slate-900'
                      }`}
                    >
                      {dedupeClassText(j.judul)}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {j.jenis_administrasi} · {j.status}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {formatDateTimeId(j.updatedAt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(j)}
                    className="p-1.5 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      <PrintPreviewModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        title={judul || jenisAdministrasi}
        subtitle={`${subjName}${clsInfo ? ` · ${formatClassLabel(clsInfo, 'paren')}` : ` · Fase ${draftContext.fase}`}`}
        periodLabel={periodLabel}
        htmlBody={printHtml}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Hapus Dokumen?"
        description={`Apakah Anda yakin ingin menghapus "${deleteTarget?.judul || ''}"?`}
      />
    </div>
  );
}
