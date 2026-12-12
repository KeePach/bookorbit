import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import {
  SERIES_RELEASE_COVER_CHECK_DAYS_MAX,
  SERIES_RELEASE_COVER_MAX_LENGTH,
  SERIES_RELEASE_NOTE_MAX_LENGTH,
  SERIES_RELEASE_STATUSES,
  SERIES_RELEASE_VOLUME_MAX_LENGTH,
  type SeriesReleaseStatus,
  type SeriesReleaseUpdate,
} from '@bookorbit/types';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

/** Every field is optional; `null` clears a date, note or cover. */
export class UpdateSeriesReleaseDto implements SeriesReleaseUpdate {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SERIES_RELEASE_VOLUME_MAX_LENGTH)
  volume?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  releaseDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(SERIES_RELEASE_NOTE_MAX_LENGTH)
  note?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(SERIES_RELEASE_COVER_MAX_LENGTH)
  cover?: string | null;

  @IsOptional()
  @IsIn(SERIES_RELEASE_STATUSES)
  status?: SeriesReleaseStatus;

  /** Null turns the cover reminder off. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(SERIES_RELEASE_COVER_CHECK_DAYS_MAX)
  coverCheckDays?: number | null;

  @IsOptional()
  @IsBoolean()
  coverCheckedToday?: boolean;
}
