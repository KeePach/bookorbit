import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

import {
  SERIES_RELEASE_COVER_CHECK_DAYS_MAX,
  SERIES_RELEASE_COVER_MAX_LENGTH,
  SERIES_RELEASE_NOTE_MAX_LENGTH,
  SERIES_RELEASE_VOLUME_MAX_LENGTH,
  type SeriesReleaseInput,
} from '@bookorbit/types';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class CreateSeriesReleaseDto implements SeriesReleaseInput {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SERIES_RELEASE_VOLUME_MAX_LENGTH)
  volume!: string;

  /** Checked as a real calendar day by the service. */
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

  /** Null turns the cover reminder off. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(SERIES_RELEASE_COVER_CHECK_DAYS_MAX)
  coverCheckDays?: number | null;
}
