import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

import { SERIES_RELEASE_URL_MAX_LENGTH, type SeriesReleaseTrackingUpdate } from '@bookorbit/types';

export class UpdateSeriesReleaseTrackingDto implements SeriesReleaseTrackingUpdate {
  @IsOptional()
  @IsBoolean()
  tracking?: boolean;

  @IsOptional()
  @IsBoolean()
  finished?: boolean;

  @IsOptional()
  @IsBoolean()
  checkedToday?: boolean;

  /** Checked as an http or https link by the service. */
  @IsOptional()
  @IsString()
  @MaxLength(SERIES_RELEASE_URL_MAX_LENGTH)
  storeUrl?: string | null;
}
