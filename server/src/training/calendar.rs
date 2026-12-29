//! Days, weeks and months as the person's own clock has them.
use crate::shared::{fail::Fail, time::now};
use jiff::{Timestamp, ToSpan, Zoned, civil::Date, tz::TimeZone};

pub const WEEK: i64 = 7 * crate::shared::time::DAY;

#[derive(Clone)]
pub struct Zone(TimeZone);
impl Zone {
    pub fn utc() -> Self {
        Zone(TimeZone::UTC)
    }
    /// By its usual name, such as `Europe/Prague`.
    pub fn named(name: &str) -> Option<Self> {
        if name.len() > 64 {
            return None;
        }
        TimeZone::get(name).ok().map(Zone)
    }
    pub fn asked(name: &str) -> Result<Self, Fail> {
        Self::named(name)
            .ok_or_else(|| Fail::invalid("There is no such time zone. It has to be a name like Europe/Prague or America/New_York"))
    }
    pub fn name(&self) -> &str {
        self.0.iana_name().unwrap_or("UTC")
    }
    fn local(&self, at: i64) -> Zoned {
        // Nobody trains outside the years that a calendar can hold, but a damaged record can say so
        let at = Timestamp::from_millisecond(at.clamp(-62_000_000_000_000, 250_000_000_000_000)).unwrap_or(Timestamp::UNIX_EPOCH);
        at.to_zoned(self.0.clone())
    }
    fn start_of(&self, day: Date) -> i64 {
        day.to_zoned(self.0.clone()).map_or(0, |z| z.timestamp().as_millisecond())
    }
    /// `2026-12-24 01:29`
    pub fn minute(&self, at: i64) -> String {
        self.local(at).strftime("%Y-%m-%d %H:%M").to_string()
    }
    /// `2026-12-24`
    pub fn day(&self, at: i64) -> String {
        self.local(at).strftime("%Y-%m-%d").to_string()
    }
    /// The first moment of a day written like that.
    pub fn first_moment(&self, day: &str) -> Option<i64> {
        day.parse::<Date>().ok().filter(|d| (1970..=2200).contains(&d.year())).map(|d| self.start_of(d))
    }
    /// The end of the day that a moment is in.
    pub fn midnight(&self, at: i64) -> i64 {
        self.start_of(self.local(at).date().saturating_add(1.day()))
    }
    /// The first moment of the month that is this many months after the one of a day.
    pub fn month(&self, at: i64, more: i32) -> i64 {
        self.start_of(self.local(at).date().first_of_month().saturating_add(more.months()))
    }
    /// The first moment of the Monday before.
    pub fn monday(&self, at: i64) -> i64 {
        let day = self.local(at).date();
        self.start_of(day.saturating_sub(i64::from(day.weekday().to_monday_zero_offset()).days()))
    }
}

/// The last weeks as the app counts them: blocks of 7 days, back from the end of today.
#[derive(Clone, Copy)]
pub struct Blocks {
    pub end: i64,
    pub weeks: usize,
}
impl Blocks {
    pub fn last(zone: &Zone, weeks: usize) -> Self {
        Blocks { end: zone.midnight(now()), weeks }
    }
    pub fn start(&self) -> i64 {
        self.end - self.weeks as i64 * WEEK
    }
    /// 0 is the latest one.
    pub fn of(&self, at: i64) -> Option<usize> {
        usize::try_from((self.end - at).div_euclid(WEEK)).ok().filter(|k| *k < self.weeks)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_day_begins_where_the_person_is() {
        let prague = Zone::asked("europe/prague").unwrap();
        assert_eq!(prague.name(), "Europe/Prague");
        assert_eq!(prague.minute(1_798_072_187_000), "2026-12-24 01:29");
        assert_eq!(Zone::utc().minute(1_798_072_187_000), "2026-12-24 00:29");
        let at = prague.first_moment("2026-10-25").unwrap();
        assert_eq!(prague.midnight(at) - at, 25 * 3_600_000, "the day with an hour more");
        assert_eq!((prague.day(prague.month(at, -1)), prague.day(prague.month(at, 3))), ("2026-09-01".into(), "2027-01-01".into()));
        assert_eq!(
            (prague.day(prague.monday(at)), prague.day(prague.monday(at + 86_400_000 * 2))),
            ("2026-10-19".into(), "2026-10-26".into())
        );
        for wrong in ["", "Mars/Base", "../../etc/passwd", "2026", &"a".repeat(9000)] {
            assert!(Zone::asked(wrong).is_err(), "{wrong}");
        }
        for wrong in ["", "2026-13-01", "yesterday", "9999-01-01"] {
            assert!(prague.first_moment(wrong).is_none(), "{wrong}");
        }
        for at in [i64::MIN, i64::MAX, 0] {
            prague.minute(at);
            prague.midnight(at);
        }
    }
}
