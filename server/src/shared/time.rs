//! Times are milliseconds since 1970, as in the app.
use std::time::{SystemTime, UNIX_EPOCH};

pub const SECOND: i64 = 1000;
pub const MINUTE: i64 = 60 * SECOND;
pub const HOUR: i64 = 60 * MINUTE;
pub const DAY: i64 = 24 * HOUR;

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// `2026-12-24 00:30` in UTC. Calendar method by Howard Hinnant, "chrono-compatible low-level date algorithms".
pub fn utc(at: i64) -> String {
    let (days, minutes) = (at.div_euclid(DAY), at.rem_euclid(DAY) / MINUTE);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02} {:02}:{:02}", minutes / 60, minutes % 60)
}

#[cfg(test)]
mod tests {
    #[test]
    fn dates() {
        assert_eq!(super::utc(0), "1970-01-01 00:00");
        assert_eq!(super::utc(951_782_400_000), "2000-02-29 00:00");
        assert_eq!(super::utc(1_798_072_187_000), "2026-12-24 00:29");
        // ends of years and of February, in a century without a leap day, and before 1970
        assert_eq!(super::utc(4_102_444_799_000), "2099-12-31 23:59");
        assert_eq!(super::utc(4_107_542_400_000), "2100-03-01 00:00");
        assert_eq!(super::utc(978_220_800_000), "2000-12-31 00:00");
        assert_eq!(super::utc(1_772_236_800_000), "2026-02-28 00:00");
        assert_eq!(super::utc(1_772_323_200_000), "2026-03-01 00:00");
        assert_eq!(super::utc(1_793_404_800_000), "2026-10-31 00:00");
        assert_eq!(super::utc(1_767_225_600_000), "2026-01-01 00:00");
        assert_eq!(super::utc(-1), "1969-12-31 23:59");
        assert_eq!(super::utc(-2_203_891_200_000), "1900-03-01 00:00");
    }
}
