import { addUtcDays, addUtcMonths } from "../date-utils";

// Sponsorship year k = [startDate + k years, startDate + (k+1) years - 1 day], cut off at endDate.
// A start on Feb 29 falls on Feb 28 in non-leap years.

export type SponsorshipDates = {
  startDate: Date;
  endDate: Date | null;
};

export type SponsorshipPeriod = {
  start: Date;
  end: Date;
};

export function utcToday(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function periodContaining(sponsorship: SponsorshipDates, date: Date): SponsorshipPeriod | null {
  const { startDate, endDate } = sponsorship;
  if (date.getTime() < startDate.getTime()) return null;
  if (endDate && date.getTime() > endDate.getTime()) return null;

  const startDay = startDate.getUTCDate();
  let yearsSinceStart = date.getUTCFullYear() - startDate.getUTCFullYear();
  let periodStart = addUtcMonths(startDate, 12 * yearsSinceStart, startDay);
  if (periodStart.getTime() > date.getTime()) {
    yearsSinceStart -= 1;
    periodStart = addUtcMonths(startDate, 12 * yearsSinceStart, startDay);
  }
  const nextPeriodStart = addUtcMonths(startDate, 12 * (yearsSinceStart + 1), startDay);
  let periodEnd = addUtcDays(nextPeriodStart, -1);
  if (endDate && endDate.getTime() < periodEnd.getTime()) periodEnd = endDate;

  return { start: periodStart, end: periodEnd };
}

export function isPeriodStart(sponsorship: SponsorshipDates, date: Date): boolean {
  const period = periodContaining(sponsorship, date);
  return period !== null && period.start.getTime() === date.getTime();
}

export type PeriodPayment = {
  date: Date;
  amount: number;
  periodStart: Date | null;
};

// Payments with periodStart count for the period starting there; older payments without it count by payment date.
export function paidAmountForPeriod(payments: PeriodPayment[], period: SponsorshipPeriod): number {
  return payments
    .filter((payment) => {
      if (payment.periodStart) return payment.periodStart.getTime() === period.start.getTime();
      return payment.date.getTime() >= period.start.getTime() && payment.date.getTime() <= period.end.getTime();
    })
    .reduce((sum, payment) => sum + payment.amount, 0);
}

// When the sponsorship dates change, a stored periodStart keeps its period number (1st, 2nd, … sponsorship year).
// Returns null when the period no longer exists, or the stored date was no period start to begin with.
export function shiftPeriodStart(
  oldSponsorship: SponsorshipDates,
  newSponsorship: SponsorshipDates,
  periodStart: Date
): Date | null {
  if (!isPeriodStart(oldSponsorship, periodStart)) return null;
  const oldStart = oldSponsorship.startDate;
  let periodNumber = periodStart.getUTCFullYear() - oldStart.getUTCFullYear();
  if (addUtcMonths(oldStart, 12 * periodNumber, oldStart.getUTCDate()).getTime() !== periodStart.getTime()) {
    periodNumber -= 1;
  }
  const newStart = newSponsorship.startDate;
  const shiftedPeriodStart = addUtcMonths(newStart, 12 * periodNumber, newStart.getUTCDate());
  return isPeriodStart(newSponsorship, shiftedPeriodStart) ? shiftedPeriodStart : null;
}
