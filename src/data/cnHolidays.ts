/**
 * China public holiday arrangements, sourced from the State Council notices
 * and cross-checked against chinese-days v2.0.0.
 *
 * 2026: https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm
 * 2027: https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm
 *
 * Regenerate/extend this file each year when the next arrangement is published
 * (usually November). `workdays` are 调休 weekend days that become working days.
 */

export interface CnHolidayRange {
  name: string;
  nameEn: string;
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD inclusive
}

export interface CnMakeupWorkday {
  date: string; // YYYY-MM-DD
  note: string;
}

export const CN_HOLIDAY_YEARS = [2026, 2027] as const;

export const CN_HOLIDAYS: readonly CnHolidayRange[] = [
  // 2026
  { name: '元旦', nameEn: 'New Year', start: '2026-01-01', end: '2026-01-03' },
  { name: '春节', nameEn: 'Spring Festival', start: '2026-02-15', end: '2026-02-23' },
  { name: '清明节', nameEn: 'Qingming Festival', start: '2026-04-04', end: '2026-04-06' },
  { name: '劳动节', nameEn: 'Labour Day', start: '2026-05-01', end: '2026-05-05' },
  { name: '端午节', nameEn: 'Dragon Boat Festival', start: '2026-06-19', end: '2026-06-21' },
  { name: '中秋节', nameEn: 'Mid-Autumn Festival', start: '2026-09-25', end: '2026-09-27' },
  { name: '国庆节', nameEn: 'National Day', start: '2026-10-01', end: '2026-10-07' },
  // 2027
  { name: '元旦', nameEn: 'New Year', start: '2027-01-01', end: '2027-01-03' },
  { name: '春节', nameEn: 'Spring Festival', start: '2027-02-05', end: '2027-02-13' },
  { name: '清明节', nameEn: 'Qingming Festival', start: '2027-04-03', end: '2027-04-05' },
  { name: '劳动节', nameEn: 'Labour Day', start: '2027-05-01', end: '2027-05-05' },
  { name: '端午节', nameEn: 'Dragon Boat Festival', start: '2027-06-09', end: '2027-06-09' },
  { name: '中秋节', nameEn: 'Mid-Autumn Festival', start: '2027-09-15', end: '2027-09-15' },
  { name: '国庆节', nameEn: 'National Day', start: '2027-10-01', end: '2027-10-07' },
];

export const CN_MAKEUP_WORKDAYS: readonly CnMakeupWorkday[] = [
  // 2026
  { date: '2026-01-04', note: '元旦调休' },
  { date: '2026-02-14', note: '春节调休' },
  { date: '2026-02-28', note: '春节调休' },
  { date: '2026-05-09', note: '劳动节调休' },
  { date: '2026-09-20', note: '国庆节调休' },
  { date: '2026-10-10', note: '国庆节调休' },
  // 2027
  { date: '2027-01-31', note: '春节调休' },
  { date: '2027-02-14', note: '春节调休' },
  { date: '2027-05-08', note: '劳动节调休' },
  { date: '2027-09-26', note: '国庆节调休' },
  { date: '2027-10-09', note: '国庆节调休' },
];
