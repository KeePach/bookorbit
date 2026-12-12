import { ArrayMaxSize, IsArray, IsInt, IsOptional, Max, Min } from 'class-validator';

import { SERIES_RELEASE_CHECK_EVERY_DAYS_MAX, SERIES_RELEASE_CHECK_EVERY_DAYS_MIN, type SeriesLicensingSettingsUpdate } from '@bookorbit/types';

/** Either setting may be sent alone; one left out keeps its saved value. */
export class UpdateSeriesLicensingSettingsDto implements SeriesLicensingSettingsUpdate {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  libraryIds?: number[];

  @IsOptional()
  @IsInt()
  @Min(SERIES_RELEASE_CHECK_EVERY_DAYS_MIN)
  @Max(SERIES_RELEASE_CHECK_EVERY_DAYS_MAX)
  checkEveryDays?: number;
}
