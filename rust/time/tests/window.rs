//! Zeitfenster (Mitternacht, Wochentage, Sommerzeit, Sonne, Polartag/-nacht), Prüfungen und JSON-Schnittstelle.
//! Erwartete Zeiten stehen mit festem UTC-Versatz da, damit sie nicht von der geprüften Umrechnung abhängen.

use jiff::civil::date;
use msp_time::SunEvent::{Dawn, Dusk, Sunrise, Sunset};
use msp_time::{
    Env, Interval, SunEvent, TimePoint, TimeWindow, all_weekdays, api, sun_event, validate_env,
    validate_window, window_is_on, window_next_change, window_preview,
};

const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;
const WORKDAYS: &[u8] = &[0, 1, 2, 3, 4];

fn ms(s: &str) -> i64 {
    s.parse::<jiff::Timestamp>().unwrap().as_millisecond()
}

fn iv(on: &str, off: &str) -> Interval {
    Interval {
        on: ms(on),
        off: ms(off),
    }
}

/// Erfundener Ort in Süddeutschland, 500 m hoch.
fn env() -> Env {
    Env {
        time_zone: "Europe/Berlin".into(),
        latitude: 48.1,
        longitude: 11.6,
        elevation: 500.0,
    }
}

fn svalbard() -> Env {
    Env {
        time_zone: "Arctic/Longyearbyen".into(),
        latitude: 78.2,
        longitude: 15.6,
        elevation: 0.0,
    }
}

fn time(s: &str) -> TimePoint {
    TimePoint::Time { time: s.into() }
}

fn sun(event: SunEvent, offset_min: i32) -> TimePoint {
    TimePoint::Sun { event, offset_min }
}

fn win(start: TimePoint, end: TimePoint, weekdays: &[u8]) -> TimeWindow {
    TimeWindow {
        start,
        end,
        weekdays: weekdays.to_vec(),
    }
}

fn every_day(start: TimePoint, end: TimePoint) -> TimeWindow {
    win(start, end, &all_weekdays())
}

// 2026-12-14 ist ein Montag, 2026-12-18 ein Freitag.

#[test]
fn over_midnight_on_workdays_belongs_to_start_day() {
    let (w, e) = (win(time("22:00"), time("06:00"), WORKDAYS), env());
    let on = |s: &str| window_is_on(&w, &e, ms(s));
    assert!(on("2026-12-17T03:00:00+01:00"), "Do früh: Fenster vom Mi");
    assert!(!on("2026-12-18T21:59:59+01:00"));
    assert!(on("2026-12-18T22:00:00+01:00"), "Fr 22:00 startet");
    assert!(on("2026-12-19T05:59:59+01:00"), "Sa früh gehört zum Fr");
    assert!(!on("2026-12-19T06:00:00+01:00"));
    assert!(!on("2026-12-19T22:00:00+01:00"), "Sa startet nicht");
    assert!(!on("2026-12-20T23:00:00+01:00"), "So startet nicht");
    assert!(
        !on("2026-12-21T05:00:00+01:00"),
        "Mo früh: kein Fenster vom So"
    );
    assert!(on("2026-12-21T22:30:00+01:00"));
}

#[test]
fn next_change_over_midnight_and_weekend() {
    let (w, e) = (win(time("22:00"), time("06:00"), WORKDAYS), env());
    let next = |s: &str| window_next_change(&w, &e, ms(s));
    assert_eq!(
        next("2026-12-18T21:00:00+01:00"),
        Some(ms("2026-12-18T22:00:00+01:00"))
    );
    assert_eq!(
        next("2026-12-18T22:00:00+01:00"),
        Some(ms("2026-12-19T06:00:00+01:00")),
        "echt nach t"
    );
    assert_eq!(
        next("2026-12-18T23:00:00+01:00"),
        Some(ms("2026-12-19T06:00:00+01:00"))
    );
    assert_eq!(
        next("2026-12-19T06:00:00+01:00"),
        Some(ms("2026-12-21T22:00:00+01:00")),
        "über das Wochenende"
    );
}

#[test]
fn end_equal_start_lasts_a_full_day() {
    let e = env();
    let monday = win(time("08:00"), time("08:00"), &[0]);
    let on = |s: &str| window_is_on(&monday, &e, ms(s));
    assert!(!on("2026-12-21T07:59:59+01:00"));
    assert!(on("2026-12-21T08:00:00+01:00"));
    assert!(on("2026-12-22T07:59:59+01:00"));
    assert!(!on("2026-12-22T08:00:00+01:00"));
    assert_eq!(
        window_next_change(&monday, &e, ms("2026-12-22T08:00:00+01:00")),
        Some(ms("2026-12-28T08:00:00+01:00"))
    );

    // Jeden Tag 08:00–08:00: immer an, die Fenster stoßen aneinander, es gibt keinen Wechsel.
    let daily = every_day(time("08:00"), time("08:00"));
    let from = ms("2026-12-21T00:00:00+01:00");
    assert!(window_is_on(&daily, &e, from));
    assert_eq!(window_next_change(&daily, &e, from), None);
    let p = window_preview(&daily, &e, from, 7);
    assert_eq!(p.len(), 8);
    assert!(p.windows(2).all(|x| x[0].off == x[1].on));
}

#[test]
fn spring_forward_moves_missing_times_forward() {
    // 2026-03-29: 02:00 → 03:00 Sommerzeit, 02:30 gibt es nicht.
    let e = env();
    let w = every_day(time("02:30"), time("04:00"));
    assert_eq!(
        window_preview(&w, &e, ms("2026-03-28T00:00:00+01:00"), 2),
        vec![
            iv("2026-03-28T02:30:00+01:00", "2026-03-28T04:00:00+01:00"),
            iv("2026-03-29T03:30:00+02:00", "2026-03-29T04:00:00+02:00"),
        ]
    );
    assert!(!window_is_on(&w, &e, ms("2026-03-29T03:15:00+02:00")));

    // Ganz in der Lücke: an dem Tag kein Fenster.
    let gap = every_day(time("02:30"), time("03:00"));
    assert!(window_preview(&gap, &e, ms("2026-03-29T00:00:00+01:00"), 1).is_empty());

    // Ende in der Lücke: Nacht endet um 03:30 Sommerzeit.
    let night = every_day(time("22:00"), time("02:30"));
    assert!(window_is_on(&night, &e, ms("2026-03-29T03:29:00+02:00")));
    assert_eq!(
        window_next_change(&night, &e, ms("2026-03-29T01:00:00+01:00")),
        Some(ms("2026-03-29T03:30:00+02:00"))
    );
}

#[test]
fn fall_back_takes_first_occurrence() {
    // 2026-10-25: 03:00 → 02:00 Normalzeit, 02:30 gibt es zweimal.
    let e = env();
    let w = every_day(time("02:30"), time("05:00"));
    assert_eq!(
        window_preview(&w, &e, ms("2026-10-25T00:00:00+02:00"), 1),
        vec![iv("2026-10-25T02:30:00+02:00", "2026-10-25T05:00:00+01:00")]
    );
    assert!(
        window_is_on(&w, &e, ms("2026-10-25T02:15:00+01:00")),
        "zweites 02:15 liegt nach dem ersten 02:30"
    );

    let early = every_day(time("01:00"), time("02:30"));
    assert!(window_is_on(&early, &e, ms("2026-10-25T02:29:00+02:00")));
    assert!(
        !window_is_on(&early, &e, ms("2026-10-25T02:00:00+01:00")),
        "Ende war das erste 02:30"
    );
    assert_eq!(
        window_next_change(&early, &e, ms("2026-10-25T01:30:00+02:00")),
        Some(ms("2026-10-25T02:30:00+02:00"))
    );
}

#[test]
fn sunset_with_offset_until_fixed_time() {
    let e = env();
    let w = every_day(sun(Sunset, 10), time("23:00"));
    let sunset = sun_event(&e, date(2026, 12, 21), Sunset).unwrap();
    assert!((sunset - 1_797_866_754_786).abs() <= 60_000, "astral");
    let noon = ms("2026-12-21T12:00:00+01:00");
    assert_eq!(
        window_preview(&w, &e, noon, 1),
        vec![Interval {
            on: sunset + 600_000,
            off: ms("2026-12-21T23:00:00+01:00")
        }]
    );
    assert_eq!(window_next_change(&w, &e, noon), Some(sunset + 600_000));
}

#[test]
fn sun_overtaking_a_fixed_end_gives_no_window() {
    // Typ „gleicher Tag“ (am 20. März Untergang 18:2x vor 21:00). Im Juni geht die Sonne um 21:21 unter:
    // kein Fenster an dem Tag, nicht fast 24 h (Außenlicht den ganzen Tag an).
    let e = env();
    let w = every_day(sun(Sunset, 0), time("21:00"));
    let june = ms("2026-06-21T00:00:00+02:00");
    assert!(sun_event(&e, date(2026, 6, 21), Sunset).unwrap() > ms("2026-06-21T21:00:00+02:00"));
    assert!(window_preview(&w, &e, june, 7).is_empty());
    assert!(!window_is_on(&w, &e, ms("2026-06-21T21:30:00+02:00")));
    assert!(!window_is_on(&w, &e, ms("2026-06-22T12:00:00+02:00")));
    assert_eq!(window_next_change(&w, &e, june), None);
    // Im Dezember (Untergang 16:45) bis 21:00 am selben Tag.
    let sunset = sun_event(&e, date(2026, 12, 21), Sunset).unwrap();
    assert_eq!(
        window_preview(&w, &e, ms("2026-12-21T12:00:00+01:00"), 1),
        vec![Interval {
            on: sunset,
            off: ms("2026-12-21T21:00:00+01:00")
        }]
    );
}

#[test]
fn sunrise_until_fixed_time_only_when_the_sun_is_earlier() {
    // Erfundener Ort weiter im Norden: Sonnenaufgang am 15. Januar 08:10, im Mai gegen 05:00.
    let north = Env {
        time_zone: "Europe/Berlin".into(),
        latitude: 52.5,
        longitude: 13.4,
        elevation: 0.0,
    };
    let w = every_day(sun(Sunrise, 0), time("08:00"));
    let jan = sun_event(&north, date(2026, 1, 15), Sunrise).unwrap();
    assert!(jan > ms("2026-01-15T08:00:00+01:00"));
    assert!(window_preview(&w, &north, ms("2026-01-15T00:00:00+01:00"), 1).is_empty());
    assert!(!window_is_on(&w, &north, ms("2026-01-15T09:00:00+01:00")));
    let may = sun_event(&north, date(2026, 5, 15), Sunrise).unwrap();
    assert_eq!(
        window_preview(&w, &north, ms("2026-05-15T00:00:00+02:00"), 1),
        vec![Interval {
            on: may,
            off: ms("2026-05-15T08:00:00+02:00")
        }]
    );
}

#[test]
fn sunset_to_sunrise_runs_over_midnight_all_year() {
    let e = env();
    let w = every_day(sun(Sunset, 0), sun(Sunrise, 0));
    let p = window_preview(&w, &e, ms("2026-01-01T00:00:00+01:00"), 365);
    assert_eq!(
        p.len(),
        366,
        "auch das Fenster vom 31.12.2025 reicht hinein"
    );
    for (k, i) in p.iter().enumerate() {
        let d = date(2025, 12, 31)
            .checked_add(jiff::Span::new().days(k as i64))
            .unwrap();
        assert_eq!(i.on, sun_event(&e, d, Sunset).unwrap(), "{d}");
        assert_eq!(
            i.off,
            sun_event(&e, d.tomorrow().unwrap(), Sunrise).unwrap(),
            "{d}"
        );
    }
}

#[test]
fn sunset_with_offset_until_after_midnight() {
    // Sonnenuntergang + 30 min bis 01:00: über Mitternacht, im Juni wie im Dezember.
    let e = env();
    let w = every_day(sun(Sunset, 30), time("01:00"));
    for (d, next_day_one) in [
        (date(2026, 6, 21), "2026-06-22T01:00:00+02:00"),
        (date(2026, 12, 21), "2026-12-22T01:00:00+01:00"),
    ] {
        let on = sun_event(&e, d, Sunset).unwrap() + 30 * 60_000;
        assert_eq!(
            window_preview(&w, &e, on, 1)[0],
            Interval {
                on,
                off: ms(next_day_one)
            }
        );
    }
}

#[test]
fn sun_offset_over_midnight_keeps_the_weekday_of_the_sun_event() {
    // Nur freitags, Sonnenuntergang + 8 h: startet Sa ~00:43 und gehört zum Freitag.
    let e = env();
    let w = win(sun(Sunset, 480), time("06:00"), &[4]);
    let sunset = sun_event(&e, date(2026, 12, 18), Sunset).unwrap();
    assert_eq!(
        window_preview(&w, &e, ms("2026-12-14T00:00:00+01:00"), 7),
        vec![Interval {
            on: sunset + 8 * HOUR,
            off: ms("2026-12-19T06:00:00+01:00")
        }]
    );
    assert!(window_is_on(&w, &e, ms("2026-12-19T03:00:00+01:00")));
    assert!(!window_is_on(&w, &e, ms("2026-12-18T03:00:00+01:00")));
    assert!(!window_is_on(&w, &e, ms("2026-12-20T03:00:00+01:00")));
}

#[test]
fn week_preview() {
    let e = env();
    let w = win(time("22:00"), time("06:00"), WORKDAYS);
    let expected: Vec<Interval> = (14..=18)
        .map(|d| {
            iv(
                &format!("2026-12-{d}T22:00:00+01:00"),
                &format!("2026-12-{}T06:00:00+01:00", d + 1),
            )
        })
        .collect();
    assert_eq!(
        window_preview(&w, &e, ms("2026-12-14T00:00:00+01:00"), 7),
        expected
    );
    // Ein Fenster, das vorher beginnt und hineinreicht, gehört dazu.
    assert_eq!(
        window_preview(&w, &e, ms("2026-12-15T03:00:00+01:00"), 1)[0],
        expected[0]
    );

    // Woche mit Zeitumstellung: die Nacht Sa→So ist eine Stunde kürzer.
    let daily = every_day(time("22:00"), time("06:00"));
    let p = window_preview(&daily, &e, ms("2026-03-23T12:00:00+01:00"), 7);
    assert_eq!(p.len(), 7);
    assert_eq!(
        p[5],
        iv("2026-03-28T22:00:00+01:00", "2026-03-29T06:00:00+02:00")
    );
    assert_eq!(p[5].off - p[5].on, 7 * HOUR);
}

#[test]
fn polar_day_and_night() {
    let s = svalbard();
    let june = ms("2026-06-20T00:00:00+02:00");
    // Kein Sonnenuntergang → kein Start → kein Fenster.
    let w = every_day(sun(Sunset, 0), time("23:00"));
    assert!(window_preview(&w, &s, june, 3).is_empty());
    assert_eq!(window_next_change(&w, &s, june), None);
    // Über Mitternacht (am 20. März Aufgang vor 20:00), kein Sonnenaufgang → Ende um 24:00 des Starttags.
    let w = every_day(time("20:00"), sun(Sunrise, 0));
    assert_eq!(
        window_preview(&w, &s, june, 1),
        vec![iv("2026-06-20T20:00:00+02:00", "2026-06-21T00:00:00+02:00")]
    );
    // Gleicher Tag (am 20. März Untergang nach 10:00), kein Sonnenuntergang → kein Fenster.
    let w = every_day(time("10:00"), sun(Sunset, 0));
    assert!(window_preview(&w, &s, june, 3).is_empty());
    assert!(!window_is_on(&w, &s, ms("2026-06-21T12:00:00+02:00")));
    // Sonnenuntergang bis -aufgang: weder im Polartag noch in der Polarnacht ein Start.
    let w = every_day(sun(Sunset, 0), sun(Sunrise, 0));
    let december = ms("2026-12-20T00:00:00+01:00");
    for from in [june, december] {
        assert!(window_preview(&w, &s, from, 3).is_empty());
        assert_eq!(window_next_change(&w, &s, from), None);
    }
    // Polarnacht: keine bürgerliche Dämmerung → kein Start.
    let w = every_day(sun(Dusk, 0), time("23:00"));
    assert!(window_preview(&w, &s, december, 3).is_empty());
    // Kurz vor dem Polartag geht die Sonne nach 23:00 unter → an diesen Tagen kein Fenster.
    let w = every_day(sun(Sunset, 0), time("23:00"));
    let sunset = sun_event(&s, date(2026, 4, 15), Sunset).unwrap();
    assert!(sunset > ms("2026-04-15T23:00:00+02:00"), "{sunset}");
    assert!(window_preview(&w, &s, ms("2026-04-15T00:00:00+02:00"), 1).is_empty());
}

/// `window_is_on` und `window_next_change` stimmen an vielen Zeitpunkten mit `window_preview` überein.
fn assert_agree(w: &TimeWindow, e: &Env, from: i64) {
    let p = window_preview(w, e, from, 18);
    let on_in_preview = |t: i64| p.iter().any(|i| i.on <= t && t < i.off);
    let mut t = from;
    while t < from + 9 * DAY {
        let on = window_is_on(w, e, t);
        assert_eq!(on, on_in_preview(t), "{w:?} {t}");
        let expected = p
            .iter()
            .flat_map(|i| [i.on, i.off])
            .filter(|b| t < *b && *b <= t + 8 * DAY)
            .find(|b| on_in_preview(*b) != on);
        let c = window_next_change(w, e, t);
        assert_eq!(c, expected, "{w:?} {t}");
        if let Some(c) = c {
            assert_ne!(window_is_on(w, e, c), on, "{w:?} {t} → {c}");
            assert_eq!(window_is_on(w, e, c - 1), on, "{w:?} {t} → {c}");
        }
        t += 37 * 60_000;
    }
}

#[test]
fn is_on_next_change_and_preview_agree() {
    let e = env();
    let windows = [
        win(time("22:00"), time("06:00"), WORKDAYS),
        every_day(time("02:30"), time("03:15")),
        every_day(sun(Dusk, 10), time("23:00")),
        win(sun(Sunrise, -30), sun(Sunset, 30), &[5, 6]),
        every_day(time("23:00"), sun(Sunrise, 0)),
        every_day(sun(Sunset, 0), time("21:00")),
        every_day(sun(Sunset, 0), sun(Sunrise, 0)),
        every_day(sun(Sunset, 30), time("01:00")),
    ];
    for from in [
        ms("2026-03-25T00:00:00+01:00"),
        ms("2026-05-10T00:00:00+02:00"),
        ms("2026-10-21T00:00:00+02:00"),
    ] {
        for w in &windows {
            assert_agree(w, &e, from);
        }
    }
}

#[test]
fn is_on_next_change_and_preview_agree_at_polar_day_and_night() {
    let s = svalbard();
    let windows = [
        every_day(sun(Sunset, 0), time("23:00")),
        every_day(time("20:00"), sun(Sunrise, 0)),
        every_day(time("10:00"), sun(Sunset, 0)),
        every_day(sun(Sunset, 0), sun(Sunrise, 0)),
        every_day(sun(Dusk, 0), sun(Dawn, 0)),
    ];
    for from in [
        ms("2026-04-12T00:00:00+02:00"), // Übergang in den Polartag
        ms("2026-06-20T00:00:00+02:00"),
        ms("2026-11-08T00:00:00+01:00"), // Übergang in die Polarnacht
        ms("2026-12-20T00:00:00+01:00"),
    ] {
        for w in &windows {
            assert_agree(w, &s, from);
        }
    }
}

#[test]
fn validate_env_checks_zone_and_coordinates() {
    assert_eq!(validate_env(&env()), Ok(()));
    let bad = |change: fn(&mut Env)| {
        let mut e = env();
        change(&mut e);
        validate_env(&e).unwrap_err()
    };
    assert!(bad(|e| e.time_zone = "Europe/Atlantis".into()).contains("Zeitzone"));
    assert!(bad(|e| e.latitude = 90.5).contains("Breitengrad"));
    assert!(bad(|e| e.longitude = -180.5).contains("Längengrad"));
}

#[test]
fn validate_window_rules() {
    assert_eq!(
        validate_window(&every_day(time("00:00"), time("23:59"))),
        Ok(())
    );
    assert_eq!(
        validate_window(&every_day(sun(Dusk, -720), sun(Sunrise, 720))),
        Ok(())
    );
    for bad in ["7:00", "24:00", "12:60", "+1:30", "12:3", "1200", ""] {
        assert!(
            validate_window(&every_day(time(bad), time("06:00")))
                .unwrap_err()
                .contains("HH:MM"),
            "{bad}"
        );
    }
    assert!(
        validate_window(&every_day(time("06:00"), sun(Sunset, 721)))
            .unwrap_err()
            .starts_with("Ende")
    );
    assert!(
        validate_window(&every_day(sun(Sunset, -721), time("06:00")))
            .unwrap_err()
            .starts_with("Start")
    );
    assert!(validate_window(&win(time("06:00"), time("07:00"), &[])).is_err());
    assert!(
        validate_window(&win(time("06:00"), time("07:00"), &[0, 7]))
            .unwrap_err()
            .contains('7')
    );
}

#[test]
fn json_defaults() {
    let w: TimeWindow = serde_json::from_str(
        r#"{"start":{"kind":"sun","event":"dusk"},"end":{"kind":"time","time":"23:00"}}"#,
    )
    .unwrap();
    assert_eq!(w, every_day(sun(Dusk, 0), time("23:00")));
}

#[test]
fn api_time_window_preview() {
    let config = r#"{"start":{"kind":"time","time":"22:00"},"end":{"kind":"time","time":"06:00"},"weekdays":[4]}"#;
    let env = r#"{"time_zone":"Europe/Berlin","latitude":48.1,"longitude":11.6,"elevation":500}"#;
    let from = ms("2026-12-14T00:00:00+01:00");
    assert_eq!(
        api::time_window_preview(config, env, from, 7).unwrap(),
        format!(
            r#"[{{"on":{},"off":{}}}]"#,
            ms("2026-12-18T22:00:00+01:00"),
            ms("2026-12-19T06:00:00+01:00")
        )
    );
    let code = |config: &str, env: &str, days: u32| {
        api::time_window_preview(config, env, from, days)
            .unwrap_err()
            .code
    };
    assert_eq!(code("{", env, 7), "bad_json");
    assert_eq!(
        code(&config.replace("22:00", "25:00"), env, 7),
        "invalid_window"
    );
    assert_eq!(
        code(config, &env.replace("Berlin", "Atlantis"), 7),
        "invalid_env"
    );
    assert_eq!(code(config, env, 367), "invalid_days");
    // Zeiten außerhalb des Kalenders: leer statt Überlauf
    for from in [i64::MIN, i64::MAX] {
        assert_eq!(
            api::time_window_preview(config, env, from, 366).unwrap(),
            "[]"
        );
    }
}
