//! Migrated from boost.rs `projects/media/media.audio/src/analysis.rs` at `fc1619cb3a04`.
//! Owner: OpenMV. Upstream keeps production code and public contracts only.
//! This file is the authoritative detailed regression for that unit.

use media_audio::*;


    use media_codec::{parse_wav_f32, parse_wav_pcm16, parse_wav_pcm24};
    use media_types::Error;
    use serde::{Deserialize, Serialize};

    /// The locked meter; the public profile reports the same `beats_per_bar`.
    const BEATS_PER_BAR: u32 = 4;
    /// A deterministic click track: a short decaying burst every `beat_seconds`.
    fn click_track(sample_rate: u32, seconds: f64, bpm: f64, accents: &[usize]) -> Vec<f32> {
        let total = (f64::from(sample_rate) * seconds) as usize;
        let mut samples = vec![0.0f32; total];
        let beat_samples = (60.0 / bpm * f64::from(sample_rate)) as usize;
        let mut beat = 0usize;
        while beat * beat_samples < total {
            let loud = accents.is_empty() || accents.contains(&(beat % BEATS_PER_BAR as usize));
            let amplitude = if loud { 0.9 } else { 0.35 };
            let start = beat * beat_samples;
            for offset in 0..(sample_rate as usize / 40) {
                if start + offset >= total {
                    break;
                }
                let decay = 1.0 - offset as f32 / (sample_rate as f32 / 40.0);
                let phase = (offset as f32 * 0.35).sin();
                samples[start + offset] = amplitude * decay * phase;
            }
            beat += 1;
        }
        samples
    }

    #[test]
    fn click_track_tempo_and_sections_are_detected() {
        let samples = click_track(44_100, 8.0, 120.0, &[]);
        let profile = analyze_mono(&samples, 44_100).expect("analysis succeeds");
        assert!((profile.bpm - 120.0).abs() <= 1.0, "bpm {}", profile.bpm);
        assert_eq!(profile.beats_per_bar, 4);
        assert_eq!(profile.sample_rate, 44_100);
        assert!((profile.duration_seconds - 8.0).abs() < 1e-9);
        assert!(!profile.sections.is_empty(), "sections must not be empty");
        let covered: f64 = profile.sections.iter().map(|section| section.end - section.start).sum();
        assert!(covered > 0.0 && covered <= 8.0 + 1e-6, "sections must stay inside the audio");
        for section in &profile.sections {
            assert!(section.start < section.end, "{section:?}");
            assert!((0.0..=1.0).contains(&section.energy), "{section:?}");
            assert!(section.bars >= 1, "{section:?}");
        }
    }

    #[test]
    fn phased_clicks_keep_real_tempo_pickups_and_final_partial_bar() {
        for rate in [8000, 44100, 48000] {
            for bpm in [72.0, 80.0, 120.0, 137.0, 160.0] {
                let mut signal = vec![0.0; (0.173 * rate as f64).round() as usize];
                signal.extend(click_track(rate, 16.25, bpm, &[]));
                let p = analyze_mono(&signal, rate).unwrap();
                assert!((p.bpm - bpm).abs() < 0.4, "{rate} Hz, {bpm} BPM: {p:?}");
                assert!((p.beat_offset_seconds - 0.173).abs() < 0.020, "{rate} Hz, {bpm} BPM: {p:?}");
                assert_eq!(p.sections[0].start, 0.0);
                assert_eq!(p.sections.last().unwrap().end, p.duration_seconds);
                assert!(p.sections.windows(2).all(|pair| pair[0].end == pair[1].start));
            }
        }
        assert!(analyze_mono(&vec![0.0; 8000], 8000).is_err());
    }

    #[test]
    fn short_audio_is_rejected() {
        let error = analyze_mono(&vec![0.0; 4_000], 8_000).expect_err("under one second");
        assert_eq!(error.code(), "invalid_input");
        assert!(error.message.contains("at least 1 second"), "{error}");
    }

    #[test]
    fn zero_sample_rate_is_rejected() {
        let error = analyze_mono(&vec![0.0; 8_000], 0).expect_err("no rate");
        assert_eq!(error.code(), "invalid_input");
    }

    #[test]
    fn non_wav_bytes_are_rejected() {
        let path = std::env::temp_dir().join("media-audio-analysis-not-a-wav.bin");
        std::fs::write(&path, b"not a riff file").expect("write fixture");
        let error = analyze_wav(&path.to_string_lossy()).expect_err("not a wav");
        assert_eq!(error.code(), "invalid_input");
        assert!(error.message.contains("RIFF/WAVE"), "{error}");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn pcm16_file_round_trips_through_the_wav_reader() {
        let samples = click_track(44_100, 4.0, 120.0, &[]);
        // `write_wav` takes interleaved stereo, so duplicate the mono envelope.
        let pcm: Vec<i16> = samples
            .iter()
            .flat_map(|sample| {
                let value = (sample.clamp(-1.0, 1.0) * 32767.0) as i16;
                [value, value]
            })
            .collect();
        let path = std::env::temp_dir().join("media-audio-analysis-click.pcm16.wav");
        media_codec::write_wav(&path.to_string_lossy(), &pcm, 44_100).expect("write wav");
        let profile = analyze_wav(&path.to_string_lossy()).expect("analysis succeeds");
        assert_eq!(profile.sample_rate, 44_100);
        assert!((profile.duration_seconds - 4.0).abs() < 0.01, "{}", profile.duration_seconds);
        assert!((profile.bpm - 120.0).abs() <= 1.0, "bpm {}", profile.bpm);
        let _ = std::fs::remove_file(&path);
    }
