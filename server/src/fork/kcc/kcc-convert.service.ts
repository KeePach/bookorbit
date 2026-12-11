import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, rm, stat } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';

import {
  CBX_BOOK_FILE_WRITE_FIELDS,
  type KccBatchConvertResult,
  type KccBatchSkip,
  type KccConvertCheck,
  type KccConvertJob,
  type KccConvertRequest,
  type KccDeviceJob,
  type KccJobList,
  type KccPagesInfo,
  type KccOptionValues,
} from '@bookorbit/types';

import type { BulkSelectionDto } from '../../common/dto/bulk-selection.dto';
import { buildNameExcludeMatcher } from '../../common/fs-walk.utils';
import type { RequestUser } from '../../common/types/request-user';
import { computeFileHash } from '../../common/utils/file-hash.utils';
import { sanitizeLogValue } from '../../common/utils/log-sanitize.utils';
import { BookService } from '../../modules/book/book.service';
import { FileRenameService } from '../../modules/file-write/file-rename.service';
import { FileWriteRepository } from '../../modules/file-write/file-write.repository';
import { buildComicInfoXml } from '../../modules/file-write/formats/cbx/comic-info-builder';
import { writeComicInfoToZip } from '../../modules/file-write/formats/cbx/cbz-zip-patcher';
import type { BookWritePayloadKey } from '../../modules/file-write/interfaces/book-write-payload.interface';
import { buildKccArgs, validateOptionValues } from './kcc-args';
import { KccClientService } from './kcc-client.service';
import { countZipImages, keepCopyName, looksConvertedByKcc, readZipEntryPaths } from './kcc-detect';
import { KccFilePlacementService } from './kcc-file-placement.service';
import { KCC_PAGE_FORMATS, KccPagesService } from './kcc-pages.service';
import { kccConfig } from './kcc.config';
import { type KccBookFile, KccRepository } from './kcc.repository';

/**
 * Replace rewrites and renames the book's file, so the library must allow both. Names the settings
 * to turn on, as Settings > Libraries labels them.
 */
export function replaceNotAllowedReason(file: Pick<KccBookFile, 'fileWriteEnabled' | 'fileRenameEnabled'>): string | null {
  const missing = [file.fileWriteEnabled ? null : 'Write to file', file.fileRenameEnabled ? null : 'Rename files'].filter(Boolean);
  if (missing.length === 0) return null;
  return `Replace isn't allowed in this library. Turn on ${missing.join(' and ')} for it in Settings > Libraries.`;
}

/** Formats KCC reads (with bsdtar/7z in its container) and BookOrbit offers to convert. */
export const KCC_SOURCE_FORMATS = new Set(['cbz', 'cbr', 'cb7', 'pdf']);
const FINISHED_JOB_TTL_MS = 6 * 3600_000;
export const MAX_BATCH_BOOKS = 3000;
const COMIC_INFO_FIELDS = new Set<BookWritePayloadKey>(CBX_BOOK_FILE_WRITE_FIELDS as readonly BookWritePayloadKey[]);

/** Web conversions (Replace / Keep), or `download`: one a KOReader device asked for, just for its download. */
type KccJobMode = KccConvertJob['mode'] | 'download';

interface JobRecord extends Omit<KccConvertJob, 'mode'> {
  userId: number;
  mode: KccJobMode;
  /** download mode: the converted file, waiting under the work folder until the device fetches it. */
  downloadPath?: string | null;
  sizeBytes?: number | null;
}

/** Where download-mode results wait for their device, inside the KCC work folder. */
export const KCC_DOWNLOADS_DIR = 'device-downloads';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Converts a book's file with KCC, writes BookOrbit's metadata into the result and puts it in place. */
@Injectable()
export class KccConvertService implements OnModuleInit {
  private readonly logger = new Logger(KccConvertService.name);
  private readonly jobs = new Map<string, JobRecord>();
  /** New on every start: conversions live in memory, so a restart forgets them all. */
  private readonly bootId = randomUUID();
  private queue: Promise<void> = Promise.resolve();
  /** How often to ask the KCC container about a running job. */
  pollIntervalMs = 2000;

  constructor(
    private readonly repo: KccRepository,
    private readonly client: KccClientService,
    private readonly placement: KccFilePlacementService,
    private readonly bookService: BookService,
    private readonly fileWriteRepo: FileWriteRepository,
    private readonly fileRename: FileRenameService,
    private readonly pages: KccPagesService,
    @Inject(kccConfig.KEY) private readonly config: ConfigType<typeof kccConfig>,
  ) {}

  /** Results left from before a restart belong to conversions BookOrbit no longer remembers. */
  async onModuleInit(): Promise<void> {
    await rm(this.downloadsDir(), { recursive: true, force: true }).catch(() => undefined);
  }

  private downloadsDir(): string {
    return join(this.config.workDir, KCC_DOWNLOADS_DIR);
  }

  async check(user: RequestUser, bookId: number): Promise<KccConvertCheck> {
    const file = await this.loadFile(user, bookId);
    return this.describe(file);
  }

  private async describe(file: KccBookFile): Promise<KccConvertCheck> {
    const format = file.format?.toLowerCase() ?? null;
    const fileName = basename(file.absolutePath);
    const supported = format !== null && KCC_SOURCE_FORMATS.has(format);
    const copyName = keepCopyName(fileName);

    let alreadyConverted = false;
    if (format === 'cbz') {
      try {
        alreadyConverted = looksConvertedByKcc(await readZipEntryPaths(file.absolutePath));
      } catch (error) {
        this.logger.warn(
          `[fork.kcc.check] [fail] bookId=${file.bookId} error="${sanitizeLogValue(error instanceof Error ? error.message : String(error))}" - could not list pages`,
        );
      }
    }

    const unsupported = supported ? null : `KCC can't convert ${format ? format.toUpperCase() : 'this'} files here (CBZ, CBR, CB7 and PDF only)`;
    const replaceBlockedReason = unsupported ?? replaceNotAllowedReason(file);
    const skipsCopy = buildNameExcludeMatcher(file.excludePatterns)(copyName);
    const keepBlockedReason =
      unsupported ?? (skipsCopy ? null : 'Add *_kcc.cbz to this library\'s "Skip files matching" first, or the copy becomes a separate book');

    return {
      bookId: file.bookId,
      fileName,
      format,
      alreadyConverted,
      canReplace: replaceBlockedReason === null,
      replaceBlockedReason,
      canKeep: keepBlockedReason === null,
      keepBlockedReason,
      keepCopyName: copyName,
      keepCopyExists: await this.exists(KccFilePlacementService.keepTargetPath(file)),
    };
  }

  async start(user: RequestUser, bookId: number, request: KccConvertRequest): Promise<KccConvertJob> {
    const file = await this.loadFile(user, bookId);
    const check = await this.describe(file);
    if (request.mode === 'replace' && !check.canReplace)
      throw new BadRequestException({ errorCode: 'KCC_REPLACE_BLOCKED', message: check.replaceBlockedReason });
    if (request.mode === 'keep' && !check.canKeep) throw new BadRequestException({ errorCode: 'KCC_KEEP_BLOCKED', message: check.keepBlockedReason });
    if (!request.force && check.alreadyConverted) {
      throw new ConflictException({ errorCode: 'KCC_ALREADY_CONVERTED', message: `${check.fileName} looks like it was already converted with KCC` });
    }
    if (!request.force && request.mode === 'keep' && check.keepCopyExists) {
      throw new ConflictException({ errorCode: 'KCC_COPY_EXISTS', message: `${check.keepCopyName} already exists` });
    }
    if ([...this.jobs.values()].some((job) => job.bookId === bookId && (job.state === 'queued' || job.state === 'running'))) {
      throw new ConflictException({ errorCode: 'KCC_JOB_RUNNING', message: 'This book is already being converted' });
    }

    const removePages = [...new Set(request.removePages ?? [])].sort((a, b) => a - b);
    if (removePages.length > 0 && !KCC_PAGE_FORMATS.has(check.format ?? '')) {
      throw new BadRequestException({
        errorCode: 'KCC_BAD_PAGES',
        message: `Choosing pages isn't supported for ${check.format?.toUpperCase() ?? 'this'} files`,
      });
    }
    const options = await this.resolveOptions(user, request);
    const schema = await this.client.schema();
    const { args, ignored } = buildKccArgs(options, schema.groups);

    const job: JobRecord = {
      id: randomUUID(),
      userId: user.id,
      bookId,
      title: file.title ?? check.fileName,
      mode: request.mode,
      state: 'queued',
      error: null,
      outputName: null,
      warning: null,
      ignoredOptions: ignored,
      removedPages: removePages.length,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(job.id, job);
    this.pruneJobs();
    this.queue = this.queue.then(() => this.run(user, job, args, Boolean(request.force), removePages));
    return this.toDto(job);
  }

  async pagesInfo(user: RequestUser, bookId: number): Promise<KccPagesInfo> {
    return this.pages.info(user, await this.loadFile(user, bookId));
  }

  async pageThumbnail(user: RequestUser, bookId: number, pageIndex: number): Promise<{ data: Buffer; etag: string }> {
    const file = await this.loadFile(user, bookId);
    if (!KCC_PAGE_FORMATS.has(file.format?.toLowerCase() ?? '')) throw new NotFoundException('This file has no comic pages');
    return this.pages.thumbnail(user, file, pageIndex);
  }

  getJob(user: RequestUser, id: string): KccConvertJob {
    const job = this.jobs.get(id);
    if (!job || job.userId !== user.id || job.mode === 'download') throw new NotFoundException('Conversion not found');
    return this.toDto(job);
  }

  /**
   * The user's conversions BookOrbit still remembers (running, and finished in the last hours),
   * oldest first, or only those that changed after `since`, so following a big batch stays cheap.
   */
  listJobs(user: RequestUser, since: Date | null = null): KccJobList {
    const serverTime = new Date().toISOString();
    // A second of overlap: a change in the same millisecond as the last list is never missed, and
    // seeing a job twice is harmless.
    const after = since ? new Date(since.getTime() - 1000).toISOString() : null;
    const jobs = [...this.jobs.values()]
      // A device's conversions too (marked forDevice), so the web shows them while they run.
      .filter((job) => job.userId === user.id && (after === null || job.updatedAt > after))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((job) => this.toDto(job));
    return { jobs, serverTime, bootId: this.bootId };
  }

  /**
   * Queues one conversion per book with the same settings. A book that can't be converted that way
   * (format, library settings, already converted without force) is skipped with the reason instead
   * of stopping the batch.
   */
  async startMany(user: RequestUser, selection: BulkSelectionDto, request: KccConvertRequest): Promise<KccBatchConvertResult> {
    const startedAt = Date.now();
    if (request.removePages?.length) {
      throw new BadRequestException({ errorCode: 'KCC_BAD_PAGES', message: 'Pages can only be chosen when converting one book' });
    }
    const unique = [...new Set(await this.bookService.resolveSelectionToIds(selection, user, 'editor'))];
    if (unique.length > MAX_BATCH_BOOKS) {
      throw new BadRequestException({
        errorCode: 'KCC_BATCH_TOO_LARGE',
        message: `At most ${MAX_BATCH_BOOKS} books at a time (${unique.length} selected)`,
      });
    }
    this.logger.log(
      `[fork.kcc.batch] [start] userId=${user.id} books=${unique.length} mode=${request.mode} force=${Boolean(request.force)} - batch started`,
    );
    await this.resolveOptions(user, request);
    const jobs: KccConvertJob[] = [];
    const skipped: KccBatchSkip[] = [];
    for (const bookId of unique) {
      try {
        jobs.push(await this.start(user, bookId, request));
      } catch (error) {
        const file = await this.repo.findBookFile(bookId).catch(() => null);
        skipped.push({ bookId, title: file?.title ?? null, reason: this.errorMessage(error) });
      }
    }
    this.logger.log(
      `[fork.kcc.batch] [end] userId=${user.id} queued=${jobs.length} skipped=${skipped.length} durationMs=${Date.now() - startedAt} - batch queued`,
    );
    return { jobs, skipped };
  }

  /**
   * For a KOReader device: converts the book's file with a preset (or KCC's defaults) only for that
   * device's download. The library is not touched: the result waits in the work folder until the
   * device fetches it (then it is deleted) or the job is forgotten. Its hash is linked to the book,
   * as a Keep copy's is, so KOReader recognises the file.
   */
  async startForDownload(user: RequestUser, bookId: number, presetId?: number): Promise<KccDeviceJob> {
    this.pruneJobs();
    const file = await this.loadFile(user, bookId);
    const check = await this.describe(file);
    if (!check.format || !KCC_SOURCE_FORMATS.has(check.format)) {
      throw new BadRequestException({
        errorCode: 'KCC_UNSUPPORTED',
        message: `KCC can't convert ${check.format ? check.format.toUpperCase() : 'this'} files here (CBZ, CBR, CB7 and PDF only)`,
      });
    }
    if (check.alreadyConverted) {
      throw new ConflictException({
        errorCode: 'KCC_ALREADY_CONVERTED',
        message: `${check.fileName} looks like it was already converted with KCC. Download it as it is.`,
      });
    }
    if ([...this.jobs.values()].some((job) => job.bookId === bookId && (job.state === 'queued' || job.state === 'running'))) {
      throw new ConflictException({ errorCode: 'KCC_JOB_RUNNING', message: 'This book is already being converted' });
    }
    const options = await this.resolveOptions(user, { mode: 'keep', presetId });
    const schema = await this.client.schema();
    const { args, ignored } = buildKccArgs(options, schema.groups);

    const now = new Date().toISOString();
    const job: JobRecord = {
      id: randomUUID(),
      userId: user.id,
      bookId,
      title: file.title ?? check.fileName,
      mode: 'download',
      state: 'queued',
      error: null,
      outputName: null,
      warning: null,
      ignoredOptions: ignored,
      removedPages: 0,
      createdAt: now,
      finishedAt: null,
      updatedAt: now,
      downloadPath: null,
      sizeBytes: null,
    };
    this.jobs.set(job.id, job);
    this.queue = this.queue.then(() => this.run(user, job, args, true, []));
    return this.toDeviceDto(job);
  }

  /** A device's conversion, as the device follows it. */
  getDeviceJob(user: RequestUser, id: string): KccDeviceJob {
    this.pruneJobs();
    return this.toDeviceDto(this.deviceJob(user, id));
  }

  /** The finished result for the device to download. */
  async openDownload(user: RequestUser, id: string): Promise<{ path: string; fileName: string; sizeBytes: number }> {
    const job = this.deviceJob(user, id);
    if (job.state !== 'done' || !job.downloadPath) {
      throw new NotFoundException({ errorCode: 'KCC_NOT_READY', message: job.state === 'done' ? 'Already downloaded' : 'Not converted yet' });
    }
    const info = await stat(job.downloadPath).catch(() => null);
    if (!info) {
      job.downloadPath = null;
      throw new NotFoundException({ errorCode: 'KCC_NOT_READY', message: 'The converted file is gone' });
    }
    return { path: job.downloadPath, fileName: job.outputName ?? basename(job.downloadPath), sizeBytes: info.size };
  }

  /** The device received the whole file: it is deleted from the server. */
  async downloadSent(id: string): Promise<void> {
    const job = this.jobs.get(id);
    if (!job?.downloadPath) return;
    const path = job.downloadPath;
    job.downloadPath = null;
    job.updatedAt = new Date().toISOString();
    await rm(path, { force: true }).catch(() => undefined);
    this.logger.log(`[fork.kcc.device] [end] jobId=${job.id} bookId=${job.bookId} - sent to the device and deleted`);
  }

  private deviceJob(user: RequestUser, id: string): JobRecord {
    const job = this.jobs.get(id);
    if (!job || job.userId !== user.id || job.mode !== 'download') {
      throw new NotFoundException({ errorCode: 'KCC_JOB_NOT_FOUND', message: 'Conversion not found (BookOrbit may have restarted)' });
    }
    return job;
  }

  latestJob(user: RequestUser, bookId: number): KccConvertJob | null {
    const jobs = [...this.jobs.values()].filter((job) => job.userId === user.id && job.bookId === bookId && job.mode !== 'download');
    const latest = jobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return latest ? this.toDto(latest) : null;
  }

  private async run(user: RequestUser, job: JobRecord, args: string[], force: boolean, removePages: number[]): Promise<void> {
    const startedAt = Date.now();
    const jobDir = join(this.config.workDir, job.id);
    job.state = 'running';
    job.updatedAt = new Date().toISOString();
    this.logger.log(`[fork.kcc.convert] [start] jobId=${job.id} bookId=${job.bookId} userId=${user.id} mode=${job.mode} - conversion started`);
    try {
      // Re-read the file: it may have been renamed or rewritten while the job waited in the queue.
      const file = await this.loadFile(user, job.bookId);
      const inputDir = join(jobDir, 'in');
      const outputDir = join(jobDir, 'out');
      await mkdir(inputDir, { recursive: true });
      await mkdir(outputDir, { recursive: true });
      let input = join(inputDir, `book${extname(file.absolutePath).toLowerCase()}`);
      if (removePages.length > 0) {
        // The reader's pages minus the removed ones, as a CBZ in reading order.
        input = join(inputDir, 'book.cbz');
        await this.pages.writeWithoutPages(user, file, removePages, join(jobDir, 'pages'), input);
      } else {
        await copyFile(file.absolutePath, input);
      }

      const remoteId = await this.client.startJob(relative(this.config.workDir, input), relative(this.config.workDir, outputDir), args);
      const output = await this.waitForOutput(remoteId);
      const converted = join(this.config.workDir, output);

      await this.writeMetadata(file.bookId, converted);
      const fileHash = await computeFileHash(converted);
      if (job.mode === 'download') {
        await mkdir(this.downloadsDir(), { recursive: true });
        const placed = await this.placement.forDownload(user, file, converted, fileHash, join(this.downloadsDir(), `${job.id}.cbz`));
        job.downloadPath = placed.absolutePath;
        job.sizeBytes = (await stat(placed.absolutePath)).size;
        job.outputName = `${basename(file.absolutePath, extname(file.absolutePath))}.cbz`;
        job.state = 'done';
        this.logger.log(
          `[fork.kcc.convert] [end] jobId=${job.id} bookId=${job.bookId} mode=download durationMs=${Date.now() - startedAt} hash=${fileHash.slice(0, 8)} - converted for a device`,
        );
        return;
      }
      const placed =
        job.mode === 'replace'
          ? await this.placement.replace(file, converted, fileHash, job.id)
          : await this.placement.keep(user, file, converted, fileHash, job.id, force);

      job.outputName = basename(placed.absolutePath);
      if (job.mode === 'replace') await this.renameLikeTheButton(user, job);
      job.state = 'done';
      this.logger.log(
        `[fork.kcc.convert] [end] jobId=${job.id} bookId=${job.bookId} mode=${job.mode} durationMs=${Date.now() - startedAt} hash=${fileHash.slice(0, 8)} - conversion finished`,
      );
    } catch (error) {
      job.state = 'failed';
      job.error = this.errorMessage(error);
      this.logger.warn(
        `[fork.kcc.convert] [fail] jobId=${job.id} bookId=${job.bookId} mode=${job.mode} durationMs=${Date.now() - startedAt} errorClass=${error instanceof Error ? error.name : 'Error'} error="${sanitizeLogValue(job.error)}" - conversion failed`,
      );
    } finally {
      job.finishedAt = new Date().toISOString();
      job.updatedAt = job.finishedAt;
      await rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * The same rename as "Write to File & Rename": the library's naming pattern (or the app's default).
   * Replace is only offered where the library renames files, so this is not forced; if the setting
   * was turned off meanwhile, the rename is skipped. The conversion already succeeded, so a failed or
   * skipped rename only leaves a warning on the job.
   */
  private async renameLikeTheButton(user: RequestUser, job: JobRecord): Promise<void> {
    try {
      const result = await this.fileRename.performRename(job.bookId, user.id, false, true);
      if (result.status === 'success' && result.newPath) job.outputName = basename(result.newPath);
      else if (result.status === 'failed') job.warning = `Converted, but not renamed: ${result.reason ?? 'rename failed'}`;
      else if (result.reason && result.reason !== 'path unchanged') job.warning = `Converted, but not renamed: ${result.reason}`;
    } catch (error) {
      job.warning = `Converted, but not renamed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private async waitForOutput(remoteId: string): Promise<string> {
    const deadline = Date.now() + this.config.timeoutSeconds * 1000;
    while (Date.now() < deadline) {
      await sleep(this.pollIntervalMs);
      const remote = await this.client.getJob(remoteId);
      if (remote.state === 'failed') {
        const tail = (remote.log ?? '').trim().split('\n').slice(-3).join(' | ');
        throw new Error(`KCC failed (exit ${remote.exitCode ?? '?'}): ${tail || 'no output'}`);
      }
      if (remote.state === 'done') {
        const outputs = (remote.outputs ?? []).filter((path) => path.toLowerCase().endsWith('.cbz'));
        if (outputs.length !== 1) throw new Error(`KCC made ${outputs.length} CBZ files instead of one`);
        return outputs[0];
      }
    }
    throw new Error('KCC took too long');
  }

  /**
   * A fresh ComicInfo.xml from BookOrbit's metadata. Not built on any ComicInfo the source had:
   * KCC splits spreads and renames pages, so a copied <Pages> list and page count would be wrong.
   */
  private async writeMetadata(bookId: number, cbzPath: string): Promise<void> {
    const payload = await this.fileWriteRepo.loadPayload(bookId);
    if (!payload) return;
    const pageCount = await countZipImages(cbzPath);
    const xml = buildComicInfoXml(null, { ...payload, pageCount }, COMIC_INFO_FIELDS);
    await writeComicInfoToZip(cbzPath, xml);
  }

  private async resolveOptions(user: RequestUser, request: KccConvertRequest): Promise<KccOptionValues> {
    let options: KccOptionValues = {};
    if (request.presetId !== undefined) {
      const preset = await this.repo.findPreset(user.id, request.presetId);
      if (!preset) throw new NotFoundException('Preset not found');
      options = preset.options;
    }
    if (request.options) options = { ...options, ...request.options };
    const problem = validateOptionValues(options);
    if (problem) throw new BadRequestException({ errorCode: 'KCC_INVALID_OPTIONS', message: problem });
    return options;
  }

  private async loadFile(user: RequestUser, bookId: number): Promise<KccBookFile> {
    await this.bookService.verifyBookAccess(bookId, user, 'editor');
    const file = await this.repo.findBookFile(bookId);
    if (!file) throw new NotFoundException('Book has no file');
    return file;
  }

  private exists(path: string): Promise<boolean> {
    return stat(path).then(
      () => true,
      () => false,
    );
  }

  private errorMessage(error: unknown): string {
    if (error && typeof error === 'object' && 'getResponse' in error && typeof error.getResponse === 'function') {
      const response = error.getResponse() as { message?: string } | string;
      if (typeof response === 'string') return response;
      if (response?.message) return response.message;
    }
    if (error instanceof Error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
        return `BookOrbit can't write in the book's folder (${code}). If the library is mounted read-only (:ro), remove that.`;
      }
      return error.message;
    }
    return String(error);
  }

  private pruneJobs(): void {
    const cutoff = Date.now() - FINISHED_JOB_TTL_MS;
    for (const [id, job] of this.jobs) {
      if (job.finishedAt && Date.parse(job.finishedAt) < cutoff) {
        if (job.downloadPath) void rm(job.downloadPath, { force: true }).catch(() => undefined);
        this.jobs.delete(id);
      }
    }
  }

  private toDeviceDto(job: JobRecord): KccDeviceJob {
    return {
      id: job.id,
      bookId: job.bookId,
      title: job.title,
      state: job.state,
      error: job.error,
      fileName: job.state === 'done' ? job.outputName : null,
      sizeBytes: job.sizeBytes ?? null,
      ready: job.state === 'done' && Boolean(job.downloadPath),
    };
  }

  private toDto(job: JobRecord): KccConvertJob {
    return {
      id: job.id,
      bookId: job.bookId,
      title: job.title,
      mode: job.mode === 'download' ? 'keep' : job.mode,
      state: job.state,
      error: job.error,
      outputName: job.outputName,
      warning: job.warning,
      ignoredOptions: job.ignoredOptions,
      removedPages: job.removedPages,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt,
      updatedAt: job.updatedAt,
      ...(job.mode === 'download' ? { forDevice: true, sentToDevice: job.state === 'done' && !job.downloadPath } : {}),
    };
  }
}
