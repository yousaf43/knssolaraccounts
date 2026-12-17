import { describe, expect, it } from "vitest";
import { buildAttendanceRows } from "../../supabase/functions/zkteco-attendance/sheet";

describe("daily attendance sheet rows", () => {
  it("shows newest day first with AM/PM times and worked hours", () => {
    const rows = buildAttendanceRows([
      { employee_name: "B", date: "2026-12-08", check_in: "09:00", check_out: "17:30", status: "present" },
      { employee_name: "A", date: "2026-12-09", check_in: "08:56", check_out: "", status: "present" },
    ]);
    expect(rows[0]).toEqual(["09-12-2026", "A", "08:56 AM", "", 0, 0, "Present"]);
    expect(rows[1]).toEqual(["08-12-2026", "B", "09:00 AM", "05:30 PM", 8.5, 0, "Present"]);
  });

  it("counts work after 6 PM as overtime and a lone afternoon punch as check-out", () => {
    const [late, lone] = buildAttendanceRows([
      { employee_name: "A", date: "2026-12-09", check_in: "09:00", check_out: "19:30", status: "present" },
      { employee_name: "B", date: "2026-12-09", check_in: "17:44", check_out: "", status: "present" },
    ]);
    expect(late.slice(2)).toEqual(["09:00 AM", "07:30 PM", 10.5, 1.5, "Present"]);
    expect(lone.slice(2)).toEqual(["", "05:44 PM", 0, 0, "Present"]);
  });
});
