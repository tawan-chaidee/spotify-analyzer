# Playlist Sequencing Archetypes

Use these human-tested sequencing patterns when turning an `AnalysisPack` into a `ReorderPlan`:

## 1. Multi-Act Emotional & Intensity Arc (60–120 tracks)
1. **Warm-Up Opener (`soft` -> `mid`):** Inviting, recognizable groove or indie-pop; avoid jarring loudness spikes on track 1.
2. **Rhythmic / High-Bounce Lift (`mid` -> `loud`):** Upbeat pop, funk, or hip-hop bridge before heavy guitars.
3. **Anthemic Build (`soft`/`mid` -> `loud`):** Driving, hopeful sing-along tracks using 1–2 song artist waves.
4. **High-Intensity Peak (`loud`):** Heaviest instrumentation, sharpest defiance or tension (`lyricArc` & `motifs`).
5. **Stepped Cooldown (`loud` ballads -> `mid` -> `soft`):** Step intensity down gradually so heavy rock doesn't drop abruptly into whisper-quiet acoustic tracks.
6. **Memory & Resolution (`soft`/`mid` -> signature closer):** Connect closing tracks through shared `motifs` (e.g., night, sky, rain, memory, farewell) and `lyricArc.closing` acceptance.

## 2. Two-Song Artist Waves (Motif Pacing)
- Avoid dumping 5–7 contiguous tracks by the same artist unless the user explicitly asks for artist blocks.
- Pair 1–2 tracks from a recurring artist that share an era or intensity, then return to that artist in a later act with a different emotional role (e.g., hopeful anthem in Act 3, aching ballad in Act 5, bittersweet closer in Act 6).
- Use single-track ("one-off") artists as natural bridges between recurring artist waves.

## 3. Reading `AnalysisPack` Signals Safely
- **`tags` (`{ patch, track, album, artist }`):** Trust `patch` first, then `track` + `artist` consensus. Treat isolated `album` storefront tags skeptically if they contradict `album.label` or lyrics.
- **`audio.intensity` (`soft` / `mid` / `loud`):** Playlist-relative loudness thirds—use to smooth transitions between adjacent tracks and across act seams.
- **`lyricArc` (`opening`, `chorus`, `closing`) & `motifs`:** Use `chorus` for core emotional theme, `closing` for how the track resolves, and `motifs` to link neighbouring songs by concrete imagery.
