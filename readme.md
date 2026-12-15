# OpenMV

**AI MV 生产管线** — song-first workflow。渲染引擎就是 OpenCut，只加 MV 需要的分析/脚本/预设层。

## 🎬 工作流：和短片反过来

```
AI 短片:  script → code → music         (从脚本生成视频)
AI MV:    song → 分析 → 脚本 → 画面       (从音乐生成视频)
```

先分析 song.wav 拿 BPM / 段落 / beat offset / energy 曲线，产出可 review 的 storyboard script，再 compile + render。改段落不用重写 picture code。

```mermaid
flowchart LR
    A[song.wav] --> B[analyze<br>STFT energy → onset<br>autocorrelation tempo<br>→ beat phase → bar segments]
    B --> C[SongProfile<br>BPM / sections / energy]
    C --> D[planSongMv<br>storyboard script<br>纯 JSON 数据]
    D --> E[compileSongMv<br>→ OpenCut Film]
    E --> F[OpenCut render]
    F --> G[MP4]
```

## 🎯 核心能力

- **歌曲分析** — PCM WAV 输入，全确定性，无模型
- **Storyboard script** — plan 是纯 JSON，可打印可手改，compile 后变 Film
- **预设目录** — 6 palette / 6 camera move / 5 lyric style / beat grid / lyricMv
- **歌声音轨** — 5 元音 × onset class × pitch × beats，确定性合成（与 OpenCut / OpenVoice 同一核心）

## 🚀 快速上手

```bash
# 一键跑完（没有 film module）
open-mv render --song song.wav --lines lyrics.txt -o mv.mp4

# 分步：先分析 + plan（storyboard script）
open-mv plan song.wav --lines lyrics.txt --out plan.json

# 手改 plan.json 后再渲染
open-mv render --plan plan.json -o mv.mp4

# 只出歌词 MV（跳过歌曲分析）
open-mv lyricmv --lines lyrics.txt --tempo 120 -o lyric-mv.mp4
```

库调用:

```ts
import { analyzeWav, planSongMv, compileSongMv } from '@wae/open-mv';

const song = analyzeWav('song.wav');
const plan = planSongMv({ song, palette: 'dusk-film', lines: ['...'] });
console.log(JSON.stringify(plan, null, 2)); // reviewable
export default compileSongMv(plan);          // → OpenCut Film
```

## 📦 前置依赖

本地开发需要 OpenCut checkout 相邻。`pnpm install` 时会 link `@wae/open-cut`，发布时替换成版本号。

## ❌ 暂不支持

- 场景间转场
- 真实歌声（只有 5 元音 formant，想真人声就导入 audio clip）
- 调性/和弦/音色分析
- 素材库（图片/视频路径自己提供）
