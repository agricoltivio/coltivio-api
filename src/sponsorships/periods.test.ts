import { describe, expect, test } from "@jest/globals";
import { isPeriodStart, paidAmountForPeriod, periodContaining, shiftPeriodStart } from "./periods";

function d(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00Z`);
}

describe("periodContaining", () => {
  const juneStart = { startDate: d("2026-06-01"), endDate: null };

  test("start on June 1 gives June-to-May periods", () => {
    expect(periodContaining(juneStart, d("2026-06-01"))).toEqual({ start: d("2026-06-01"), end: d("2027-05-31") });
    expect(periodContaining(juneStart, d("2027-05-31"))).toEqual({ start: d("2026-06-01"), end: d("2027-05-31") });
    expect(periodContaining(juneStart, d("2027-06-01"))).toEqual({ start: d("2027-06-01"), end: d("2028-05-31") });
  });

  test("a year change inside the period stays in the same period", () => {
    expect(periodContaining(juneStart, d("2026-12-31"))).toEqual({ start: d("2026-06-01"), end: d("2027-05-31") });
    expect(periodContaining(juneStart, d("2027-01-01"))).toEqual({ start: d("2026-06-01"), end: d("2027-05-31") });
  });

  test("returns null before the start and after the end", () => {
    expect(periodContaining(juneStart, d("2026-05-31"))).toBeNull();
    const ended = { startDate: d("2026-06-01"), endDate: d("2027-09-15") };
    expect(periodContaining(ended, d("2027-09-16"))).toBeNull();
  });

  test("an end date in the middle of a period cuts the last period", () => {
    const ended = { startDate: d("2026-06-01"), endDate: d("2027-09-15") };
    expect(periodContaining(ended, d("2027-08-01"))).toEqual({ start: d("2027-06-01"), end: d("2027-09-15") });
    expect(periodContaining(ended, d("2027-09-15"))).toEqual({ start: d("2027-06-01"), end: d("2027-09-15") });
  });

  test("a start on Feb 29 falls on Feb 28 in non-leap years", () => {
    const leapStart = { startDate: d("2024-02-29"), endDate: null };
    expect(periodContaining(leapStart, d("2025-02-27"))).toEqual({ start: d("2024-02-29"), end: d("2025-02-27") });
    expect(periodContaining(leapStart, d("2025-02-28"))).toEqual({ start: d("2025-02-28"), end: d("2026-02-27") });
    expect(periodContaining(leapStart, d("2028-02-29"))).toEqual({ start: d("2028-02-29"), end: d("2029-02-27") });
    expect(periodContaining(leapStart, d("2028-02-28"))).toEqual({ start: d("2027-02-28"), end: d("2028-02-28") });
  });
});

describe("isPeriodStart", () => {
  const sponsorship = { startDate: d("2026-06-01"), endDate: d("2028-03-01") };

  test("accepts period starts within the sponsorship", () => {
    expect(isPeriodStart(sponsorship, d("2026-06-01"))).toBe(true);
    expect(isPeriodStart(sponsorship, d("2027-06-01"))).toBe(true);
  });

  test("rejects other dates and starts outside the sponsorship", () => {
    expect(isPeriodStart(sponsorship, d("2027-01-01"))).toBe(false);
    expect(isPeriodStart(sponsorship, d("2025-06-01"))).toBe(false);
    expect(isPeriodStart(sponsorship, d("2028-06-01"))).toBe(false);
  });

  test("accepts Feb 28 for a Feb 29 start in non-leap years", () => {
    const leapStart = { startDate: d("2024-02-29"), endDate: null };
    expect(isPeriodStart(leapStart, d("2025-02-28"))).toBe(true);
    expect(isPeriodStart(leapStart, d("2028-02-28"))).toBe(false);
  });
});

describe("paidAmountForPeriod", () => {
  const period = { start: d("2026-06-01"), end: d("2027-05-31") };

  test("counts payments by periodStart, or by date when periodStart is missing", () => {
    const payments = [
      { date: d("2025-12-15"), amount: 100, periodStart: d("2026-06-01") },
      { date: d("2026-08-01"), amount: 50, periodStart: null },
      { date: d("2026-09-01"), amount: 70, periodStart: d("2027-06-01") },
      { date: d("2026-05-31"), amount: 30, periodStart: null },
    ];
    expect(paidAmountForPeriod(payments, period)).toBe(150);
  });
});

describe("shiftPeriodStart", () => {
  const oldSponsorship = { startDate: d("2026-06-01"), endDate: null };

  test("keeps the period number when the start date moves", () => {
    const newSponsorship = { startDate: d("2026-09-01"), endDate: null };
    expect(shiftPeriodStart(oldSponsorship, newSponsorship, d("2026-06-01"))).toEqual(d("2026-09-01"));
    expect(shiftPeriodStart(oldSponsorship, newSponsorship, d("2027-06-01"))).toEqual(d("2027-09-01"));
    const earlier = { startDate: d("2026-01-15"), endDate: null };
    expect(shiftPeriodStart(oldSponsorship, earlier, d("2027-06-01"))).toEqual(d("2027-01-15"));
  });

  test("returns null when the period no longer exists after the end date", () => {
    const shortened = { startDate: d("2026-06-01"), endDate: d("2027-03-01") };
    expect(shiftPeriodStart(oldSponsorship, shortened, d("2026-06-01"))).toEqual(d("2026-06-01"));
    expect(shiftPeriodStart(oldSponsorship, shortened, d("2027-06-01"))).toBeNull();
  });

  test("handles a Feb 29 start", () => {
    const leapStart = { startDate: d("2024-02-29"), endDate: null };
    const marchStart = { startDate: d("2024-03-01"), endDate: null };
    expect(shiftPeriodStart(leapStart, marchStart, d("2025-02-28"))).toEqual(d("2025-03-01"));
    expect(shiftPeriodStart(marchStart, leapStart, d("2025-03-01"))).toEqual(d("2025-02-28"));
  });

  test("returns null for a stored date that is no period start", () => {
    expect(shiftPeriodStart(oldSponsorship, oldSponsorship, d("2026-07-01"))).toBeNull();
  });
});
